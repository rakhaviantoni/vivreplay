import type { D1Database } from '@cloudflare/workers-types';
import {
  createXenithPayout,
  getXenithMerchantBalance,
  getXenithMode,
  hasXenithPaymentConfig,
  XenithApiError,
} from '@/lib/server/xenith';

export class AutoPayoutValidationError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'AutoPayoutValidationError';
  }
}

export interface AutoPayoutBankDetails {
  bankCode?: string | null;
  payoutMethod?: 'BANK_TRANSFER' | 'EWALLET' | null;
  accountNumber: string;
  accountHolder: string;
  verified?: boolean;
}

export interface AutoPayoutDeps {
  hasConfig?: () => boolean;
  getBalance?: () => Promise<{ merchantBalance: number }>;
  createPayout?: typeof createXenithPayout;
  getMode?: typeof getXenithMode;
}

export interface AutoPayoutResult {
  autoDispatched: boolean;
  status: 'REQUESTED' | 'PROCESSING' | 'PAID';
  transactionReference?: string;
}

/**
 * Attempts to auto-dispatch a newly created REQUESTED payout via Xenithpay.
 * Falls back to REQUESTED for admin handling when the account is unverified,
 * merchant balance is insufficient, or a transient provider error occurs.
 */
export async function attemptAutoPayoutDispatch(
  d: D1Database,
  input: {
    payoutRequestId: string;
    sellerId: string;
    amount: number;
    bank: AutoPayoutBankDetails | null;
    requestUrl: string;
  },
  deps: AutoPayoutDeps = {},
): Promise<AutoPayoutResult> {
  const checkConfig = deps.hasConfig ?? hasXenithPaymentConfig;
  const fetchBalance = deps.getBalance ?? getXenithMerchantBalance;
  const dispatchPayout = deps.createPayout ?? createXenithPayout;
  const resolveMode = deps.getMode ?? getXenithMode;

  const hasChannel = Boolean(
    input.bank?.verified &&
      input.bank.bankCode &&
      input.bank.bankCode !== 'OTHER' &&
      checkConfig(),
  );
  if (!hasChannel || !input.bank) {
    return { autoDispatched: false, status: 'REQUESTED' };
  }

  let merchantHasBalance = false;
  try {
    const bal = await fetchBalance();
    merchantHasBalance = bal.merchantBalance >= input.amount;
  } catch (error) {
    console.error('auto_payout_balance_check_failed', {
      requestId: input.payoutRequestId,
      error: error instanceof Error ? error.message : 'unknown error',
    });
  }

  if (!merchantHasBalance) {
    return { autoDispatched: false, status: 'REQUESTED' };
  }

  const claimed = await d
    .prepare(
      "UPDATE seller_payout_requests SET status='PROCESSING',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='REQUESTED'",
    )
    .bind(input.payoutRequestId)
    .run();

  if (!claimed.meta.changes) {
    return { autoDispatched: false, status: 'REQUESTED' };
  }

  const baseUrl =
    process.env.VIVREPLAY_PUBLIC_URL?.trim().replace(/\/$/, '') || 'https://vivreplay.com';
  const origin = resolveMode() === 'sandbox' ? new URL(input.requestUrl).origin : baseUrl;
  const callbackUrl =
    process.env.XENITH_CALLBACK_URL?.trim() || `${origin}/api/checkout/xenith/callback`;

  try {
    const payout = await dispatchPayout({
      referenceCode: input.payoutRequestId,
      customerReference: input.sellerId,
      amount: input.amount,
      payoutMethod: input.bank.payoutMethod ?? 'BANK_TRANSFER',
      channel: input.bank.bankCode!,
      accountNumber: input.bank.accountNumber,
      accountHolderName: input.bank.accountHolder,
      description: `VivrePlay Seller Payout ${input.payoutRequestId.slice(0, 8)}`,
      callbackUrl,
    });
    const payoutId = String(payout.id ?? '').trim() || input.payoutRequestId;
    const rawStatus = String(payout.status ?? '').trim().toUpperCase();
    const nextStatus = ['SUCCESS', 'SUCCEEDED', 'COMPLETED'].includes(rawStatus)
      ? 'PAID'
      : rawStatus === 'FAILED'
        ? 'FAILED'
        : 'PROCESSING';
    const failureReason =
      nextStatus === 'FAILED'
        ? String(payout.failedReason ?? payout.failureReason ?? 'Xenithpay payout failed.').slice(
            0,
            500,
          )
        : null;

    await d
      .prepare(
        "UPDATE seller_payout_requests SET status=?,transaction_reference=?,failure_reason=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PROCESSING'",
      )
      .bind(nextStatus, payoutId, failureReason, input.payoutRequestId)
      .run();

    if (nextStatus === 'FAILED') {
      throw new AutoPayoutValidationError(
        400,
        failureReason ?? 'Payout could not be completed. Check your payout account details.',
      );
    }
    return {
      autoDispatched: true,
      status: nextStatus,
      transactionReference: payoutId,
    };
  } catch (err) {
    if (err instanceof AutoPayoutValidationError) throw err;
    if (err instanceof XenithApiError && err.status >= 400 && err.status < 500) {
      await d
        .prepare(
          "UPDATE seller_payout_requests SET status='FAILED',failure_reason=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PROCESSING'",
        )
        .bind(err.message.slice(0, 500), input.payoutRequestId)
        .run();
      throw new AutoPayoutValidationError(400, err.message);
    }
    console.error('auto_payout_dispatch_fallback', {
      requestId: input.payoutRequestId,
      error: err instanceof Error ? err.message : 'unknown error',
    });
    await d
      .prepare(
        "UPDATE seller_payout_requests SET status='REQUESTED',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PROCESSING'",
      )
      .bind(input.payoutRequestId)
      .run();
    return { autoDispatched: false, status: 'REQUESTED' };
  }
}
