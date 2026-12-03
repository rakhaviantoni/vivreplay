import test from 'node:test';
import assert from 'node:assert/strict';
import type { D1Database } from '@cloudflare/workers-types';
import { splitSellerEarnings } from '../lib/market/payout-settlement';
import { attemptAutoPayoutDispatch } from '../lib/server/payout-auto-dispatch';
import { XenithApiError } from '../lib/server/xenith';

function createMockPayoutDb(initialStatus: string) {
  const row = {
    status: initialStatus,
    transactionReference: null as string | null,
    failureReason: null as string | null,
  };
  const db = {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            async run() {
              if (sql.includes("SET status='PROCESSING'") && sql.includes("status='REQUESTED'")) {
                if (row.status !== 'REQUESTED') return { meta: { changes: 0 } };
                row.status = 'PROCESSING';
                return { meta: { changes: 1 } };
              }
              if (sql.includes('SET status=?,transaction_reference=?,failure_reason=?')) {
                if (row.status !== 'PROCESSING') return { meta: { changes: 0 } };
                row.status = String(args[0]);
                row.transactionReference = args[1] ? String(args[1]) : null;
                row.failureReason = args[2] ? String(args[2]) : null;
                return { meta: { changes: 1 } };
              }
              if (sql.includes("SET status='FAILED',failure_reason=?")) {
                if (row.status !== 'PROCESSING') return { meta: { changes: 0 } };
                row.status = 'FAILED';
                row.failureReason = String(args[0]);
                return { meta: { changes: 1 } };
              }
              if (sql.includes("SET status='REQUESTED'") && sql.includes("status='PROCESSING'")) {
                if (row.status !== 'PROCESSING') return { meta: { changes: 0 } };
                row.status = 'REQUESTED';
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 0 } };
            },
          };
        },
      };
    },
  } as unknown as D1Database;
  return { db, row };
}

test('seller settlement splits settled vs pending orders without service or courier fees', () => {
  const now = new Date('2026-12-03T07:00:00Z');
  const result = splitSellerEarnings(
    [
      // Settled QRIS order (4 days ago -> >2 business days): seller_net_amount Rp 475.000
      {
        amount: 475_000,
        paidAt: '2026-11-27 04:00:00',
        createdAt: '2026-11-27 04:00:00',
        details: JSON.stringify({ ipaymuPaymentMethod: 'qris', ipaymuPaymentChannel: 'mpm' }),
      },
      // Unsettled BCA VA order (yesterday -> <4 business days): Rp 200.000
      {
        amount: 200_000,
        paidAt: '2026-12-02 04:00:00',
        createdAt: '2026-12-02 04:00:00',
        details: JSON.stringify({ ipaymuPaymentMethod: 'va', ipaymuPaymentChannel: 'bca' }),
      },
    ],
    now,
  );
  assert.equal(result.earned, 675_000);
  assert.equal(result.availableBeforeRequests, 475_000);
  assert.equal(result.pendingSettlement, 200_000);
  assert.ok(result.nextSettlementAt);
});

test('auto-dispatch succeeds for verified bank with sufficient Xenithpay balance', async () => {
  const { db, row } = createMockPayoutDb('REQUESTED');
  let called = 0;
  const res = await attemptAutoPayoutDispatch(
    db,
    {
      payoutRequestId: 'req-001',
      sellerId: 'seller-1',
      amount: 475_000,
      bank: {
        bankCode: 'CENAIDJA',
        payoutMethod: 'BANK_TRANSFER',
        accountNumber: '6840331421',
        accountHolder: 'RAKHA VIANTONI',
        verified: true,
      },
      requestUrl: 'https://vivreplay.com/api/profile/payouts',
    },
    {
      hasConfig: () => true,
      getBalance: async () => ({ merchantBalance: 1_000_000 }),
      getMode: () => 'sandbox',
      createPayout: async (payload) => {
        called++;
        assert.equal(payload.amount, 475_000);
        assert.equal(payload.channel, 'CENAIDJA');
        return { id: 'xen-payout-123', status: 'PROCESSING' };
      },
    },
  );
  assert.equal(called, 1);
  assert.equal(res.autoDispatched, true);
  assert.equal(res.status, 'PROCESSING');
  assert.equal(res.transactionReference, 'xen-payout-123');
  assert.equal(row.status, 'PROCESSING');
  assert.equal(row.transactionReference, 'xen-payout-123');
});

test('auto-dispatch stays REQUESTED for unverified bank or insufficient Xenithpay balance', async () => {
  const mock1 = createMockPayoutDb('REQUESTED');
  let called = 0;
  const unverified = await attemptAutoPayoutDispatch(
    mock1.db,
    {
      payoutRequestId: 'req-002',
      sellerId: 'seller-1',
      amount: 475_000,
      bank: {
        bankCode: 'CENAIDJA',
        payoutMethod: 'BANK_TRANSFER',
        accountNumber: '6840331421',
        accountHolder: 'RAKHA VIANTONI',
        verified: false,
      },
      requestUrl: 'https://vivreplay.com/api/profile/payouts',
    },
    {
      hasConfig: () => true,
      getBalance: async () => ({ merchantBalance: 1_000_000 }),
      createPayout: async () => {
        called++;
        return {};
      },
    },
  );
  assert.equal(called, 0);
  assert.equal(unverified.autoDispatched, false);
  assert.equal(mock1.row.status, 'REQUESTED');

  const mock2 = createMockPayoutDb('REQUESTED');
  const lowBalance = await attemptAutoPayoutDispatch(
    mock2.db,
    {
      payoutRequestId: 'req-003',
      sellerId: 'seller-1',
      amount: 475_000,
      bank: {
        bankCode: 'CENAIDJA',
        payoutMethod: 'BANK_TRANSFER',
        accountNumber: '6840331421',
        accountHolder: 'RAKHA VIANTONI',
        verified: true,
      },
      requestUrl: 'https://vivreplay.com/api/profile/payouts',
    },
    {
      hasConfig: () => true,
      getBalance: async () => ({ merchantBalance: 200_000 }),
      createPayout: async () => {
        called++;
        return {};
      },
    },
  );
  assert.equal(called, 0);
  assert.equal(lowBalance.autoDispatched, false);
  assert.equal(mock2.row.status, 'REQUESTED');
});

test('auto-dispatch marks FAILED on 4xx error and reverts to REQUESTED on 5xx error', async () => {
  const mock4xx = createMockPayoutDb('REQUESTED');
  await assert.rejects(
    attemptAutoPayoutDispatch(
      mock4xx.db,
      {
        payoutRequestId: 'req-004',
        sellerId: 'seller-1',
        amount: 475_000,
        bank: {
          bankCode: 'CENAIDJA',
          payoutMethod: 'BANK_TRANSFER',
          accountNumber: '000000',
          accountHolder: 'INVALID',
          verified: true,
        },
        requestUrl: 'https://vivreplay.com/api/profile/payouts',
      },
      {
        hasConfig: () => true,
        getBalance: async () => ({ merchantBalance: 1_000_000 }),
        getMode: () => 'sandbox',
        createPayout: async () => {
          throw new XenithApiError('Invalid destination account', 400, 'INVALID_ACCOUNT');
        },
      },
    ),
    (err: unknown) => (err as { status?: number }).status === 400,
  );
  assert.equal(mock4xx.row.status, 'FAILED');
  assert.equal(mock4xx.row.failureReason, 'Invalid destination account');

  const mock5xx = createMockPayoutDb('REQUESTED');
  const res5xx = await attemptAutoPayoutDispatch(
    mock5xx.db,
    {
      payoutRequestId: 'req-005',
      sellerId: 'seller-1',
      amount: 475_000,
      bank: {
        bankCode: 'CENAIDJA',
        payoutMethod: 'BANK_TRANSFER',
        accountNumber: '6840331421',
        accountHolder: 'RAKHA VIANTONI',
        verified: true,
      },
      requestUrl: 'https://vivreplay.com/api/profile/payouts',
    },
    {
      hasConfig: () => true,
      getBalance: async () => ({ merchantBalance: 1_000_000 }),
      getMode: () => 'sandbox',
        createPayout: async () => {
          throw new XenithApiError('Upstream timeout', 504, 'TIMEOUT');
        },
    },
  );
  assert.equal(res5xx.autoDispatched, false);
  assert.equal(mock5xx.row.status, 'REQUESTED');
});
