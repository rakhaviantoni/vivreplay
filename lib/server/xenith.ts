import type { D1Database } from '@cloudflare/workers-types';
import type { XenithFeeEstimateInput } from '@/lib/market/xenith-fees';

export type XenithMode = 'sandbox' | 'production';
export type XenithUiMethod = 'va' | 'cstore' | 'qris' | 'cc' | 'paylater' | 'ewallet';

export type XenithPaymentOption = {
  method: XenithUiMethod;
  channel: string;
  name: string;
  logo: string;
  fee: number;
  feeType: 'FLAT' | 'PERCENT';
  additionalFee: number;
  available?: boolean;
  unavailableReason?: 'temporarily_unavailable';
};

export type XenithPaymentChannelSettings = {
  disabledChannels: string[];
};

export type XenithCallbackPayload = {
  schemaVersion?: string;
  timestamp?: string;
  data: {
    id?: string;
    initiatedAmount?: string | number;
    paymentAmount?: string | number;
    feeAmount?: string | number;
    currency?: string;
    paymentMethod?: string;
    paymentChannel?: string;
    paymentCode?: string;
    paymentCodeType?: string;
    referenceCode?: string;
    customerReference?: string;
    customerName?: string;
    status?: string;
    createdTime?: string;
    updatedTime?: string;
    expirationTime?: string;
    description?: string;
    payerAccountName?: string;
    payerAccountNumber?: string;
    payerPaymentChannel?: string;
    metadata?: Record<string, unknown>;
    errorCode?: string;
    errorMessage?: string;
  };
};

type KeyPair = { accessKey: string; secretKey: string };

const PAYMENT_CHANNEL_SETTINGS_KEY = 'xenith_payment_channels';
const LEGACY_CHANNEL_SETTINGS_KEY = 'ipaymu_payment_channels';
const MAX_TIMED_OUT_ATTEMPT_WAIT_MS = 24 * 60 * 60 * 1000;

let paymentChannelsCache: { mode: XenithMode; expiresAt: number; options: XenithPaymentOption[] } | null = null;

function envVar(name: string): string | undefined {
  const getter = (globalThis as Record<string, unknown>).__vivreplayGetCfEnv as (() => Record<string, unknown>) | undefined;
  const cfEnv = typeof getter === 'function' ? getter() : undefined;
  const cfVal = cfEnv?.[name];
  if (typeof cfVal === 'string') return cfVal;
  return process.env[name];
}

function readKeyPair(accessEnv: string | undefined, secretEnv: string | undefined): KeyPair | null {
  const accessKey = (accessEnv ?? '').trim();
  const secretKey = (secretEnv ?? '').trim();
  return accessKey && secretKey ? { accessKey, secretKey } : null;
}

function resolveCredentials(kind: 'read' | 'write'): { primary: KeyPair; fallback: KeyPair | null } {
  const readPair =
    readKeyPair(envVar('XENITH_READ_ACCESS_KEY'), envVar('XENITH_READ_SECRET_KEY')) ??
    readKeyPair(envVar('XENITH_ACCESS_KEY'), envVar('XENITH_SECRET_KEY'));
  const writePair =
    readKeyPair(envVar('XENITH_WRITE_ACCESS_KEY'), envVar('XENITH_WRITE_SECRET_KEY')) ??
    readKeyPair(envVar('XENITH_ACCESS_KEY'), envVar('XENITH_SECRET_KEY'));

  const primary = kind === 'read' ? (readPair ?? writePair) : (writePair ?? readPair);
  if (!primary) {
    throw new Error('Xenithpay checkout is not configured.');
  }
  const candidateFallback = kind === 'read' ? writePair : readPair;
  const fallback =
    candidateFallback &&
    (candidateFallback.accessKey !== primary.accessKey || candidateFallback.secretKey !== primary.secretKey)
      ? candidateFallback
      : null;

  return { primary, fallback };
}

export function getXenithMode(): XenithMode {
  if (envVar('VIVREPLAY_DEPLOY_ENV') === 'staging') return 'sandbox';
  const raw = (envVar('XENITH_MODE') ?? '').trim().toLowerCase();
  if (raw === 'sandbox') return 'sandbox';
  if (raw === 'production') return 'production';
  return 'production';
}

function getXenithBaseUrl(mode: XenithMode = getXenithMode()): string {
  return mode === 'sandbox' ? 'https://openapi.sandbox.xenithpay.com' : 'https://openapi.xenithpay.com';
}

export function hasXenithPaymentConfig(): boolean {
  try {
    resolveCredentials('read');
    resolveCredentials('write');
    return true;
  } catch {
    return false;
  }
}

export function hasMarketXenithPaymentConfig(): boolean {
  return hasXenithPaymentConfig();
}

export function isXenithProductionReady(): boolean {
  return getXenithMode() === 'production' && hasXenithPaymentConfig();
}

async function hmacSha256Base64(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  const bytes = new Uint8Array(sig);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

async function xenithFetchRaw(
  pathWithQuery: string,
  options: {
    method: 'GET' | 'POST';
    bodyText?: string;
    credentials: KeyPair;
    extraHeaders?: Record<string, string>;
    timeoutMs?: number;
  },
): Promise<Response> {
  const mode = getXenithMode();
  const baseUrl = getXenithBaseUrl(mode);
  const targetUrl = `${baseUrl}${pathWithQuery}`;
  const timestamp = new Date().toISOString();
  const bodyText = options.bodyText ?? '';
  const signaturePayload = `${options.method}\n${pathWithQuery}\n${timestamp}\n${bodyText}`;
  const signature = await hmacSha256Base64(options.credentials.secretKey, signaturePayload);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Xenith-Api-Key': options.credentials.accessKey,
    'Xenith-Request-Timestamp': timestamp,
    'Xenith-Request-Signature': signature,
    ...(options.extraHeaders ?? {}),
  };

  const proxyUrl = (envVar('XENITH_EGRESS_PROXY_URL') ?? '').trim();
  const proxySecret = (envVar('XENITH_EGRESS_PROXY_SECRET') ?? envVar('IPAYMU_EGRESS_PROXY_SECRET') ?? '').trim();
  if (proxyUrl && proxySecret) {
    const nonceBytes = new Uint8Array(16);
    crypto.getRandomValues(nonceBytes);
    const nonce = [...nonceBytes].map((b) => b.toString(16).padStart(2, '0')).join('');
    const proxyTs = String(Math.floor(Date.now() / 1000));
    const bodyHash = await (async () => {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(bodyText));
      return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    })();
    const proxySig = await hmacSha256Hex(
      proxySecret,
      [options.method, pathWithQuery, mode, proxyTs, nonce, bodyHash].join('\n'),
    );
    return fetch(proxyUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Vivreplay-Timestamp': proxyTs,
        'X-Vivreplay-Nonce': nonce,
        'X-Vivreplay-Signature': proxySig,
        'X-Xenith-Method': options.method,
        'X-Xenith-Path': pathWithQuery,
        'X-Xenith-Mode': mode,
        'Xenith-Api-Key': options.credentials.accessKey,
        'Xenith-Request-Timestamp': timestamp,
        'Xenith-Request-Signature': signature,
        ...(options.extraHeaders ?? {}),
      },
      body: options.method === 'POST' ? bodyText : undefined,
      cache: 'no-store',
      signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
    });
  }

  return fetch(targetUrl, {
    method: options.method,
    headers,
    body: options.method === 'POST' ? bodyText : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
  });
}

async function xenithRequest<T>(
  pathWithQuery: string,
  options: {
    method: 'GET' | 'POST';
    kind: 'read' | 'write';
    body?: Record<string, unknown>;
    extraHeaders?: Record<string, string>;
    timeoutMs?: number;
  },
): Promise<T> {
  const { primary, fallback } = resolveCredentials(options.kind);
  const bodyText = options.body ? JSON.stringify(options.body) : '';
  let response = await xenithFetchRaw(pathWithQuery, {
    method: options.method,
    bodyText,
    credentials: primary,
    extraHeaders: options.extraHeaders,
    timeoutMs: options.timeoutMs,
  });

  if ((response.status === 401 || response.status === 403) && fallback) {
    response = await xenithFetchRaw(pathWithQuery, {
      method: options.method,
      bodyText,
      credentials: fallback,
      extraHeaders: options.extraHeaders,
      timeoutMs: options.timeoutMs,
    });
  }

  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const errObj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    const nestedData = errObj.data && typeof errObj.data === 'object' ? (errObj.data as Record<string, unknown>) : {};
    const failedReason = String(errObj.failedReason ?? nestedData.failedReason ?? '').trim();
    const rawMsg =
      (typeof errObj.message === 'string' && errObj.message.trim()) ||
      (typeof errObj.detail === 'string' && errObj.detail.trim()) ||
      (typeof errObj.error === 'string' && errObj.error.trim()) ||
      '';
    const msg =
      failedReason === 'INVALID_ACCOUNT'
        ? getXenithMode() === 'sandbox'
          ? 'Bank account number was not found at that institution. (Sandbox test accounts must start with 9999.)'
          : 'Bank account number was not found at that institution.'
        : rawMsg || failedReason || `Xenithpay request failed (${response.status}).`;
    const code = typeof errObj.code === 'string' ? errObj.code : failedReason || 'XENITH_ERROR';
    const getter = (globalThis as Record<string, unknown>).__vivreplayGetCfEnv as (() => Record<string, unknown>) | undefined;
    const cfEnv = typeof getter === 'function' ? getter() : undefined;
    console.error('xenith_api_error', {
      pathWithQuery,
      mode: getXenithMode(),
      rawCfMode: cfEnv?.XENITH_MODE,
      rawProcMode: process.env.XENITH_MODE,
      hasGetter: typeof getter === 'function',
      status: response.status,
      code,
      msg,
    });
    throw new XenithApiError(msg, response.status, code);
  }

  return (parsed ?? {}) as T;
}

export class XenithApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = 'XenithApiError';
  }
}

export class XenithPaymentStartError extends Error {
  constructor(
    message: string,
    readonly outcome: 'rejected' | 'unknown',
  ) {
    super(message);
    this.name = 'XenithPaymentStartError';
  }
}

export function mapXenithMethodToUi(paymentMethod: string): XenithUiMethod | null {
  const m = paymentMethod.trim().toUpperCase();
  if (m === 'QR_CODE' || m === 'QRIS') return 'qris';
  if (m === 'VIRTUAL_ACCOUNT' || m === 'VA') return 'va';
  if (m === 'EWALLET' || m === 'E_WALLET') return 'ewallet';
  if (m === 'CREDIT_CARD' || m === 'CARD' || m === 'CC') return 'cc';
  if (m === 'PAYLATER') return 'paylater';
  if (m === 'CONVENIENCE_STORE' || m === 'CSTORE') return 'cstore';
  return null;
}

export function mapUiMethodToXenith(method: string): 'QR_CODE' | 'VIRTUAL_ACCOUNT' | 'EWALLET' | 'CREDIT_CARD' {
  const m = method.trim().toLowerCase();
  if (m === 'qris' || m === 'qr_code') return 'QR_CODE';
  if (m === 'va' || m === 'virtual_account') return 'VIRTUAL_ACCOUNT';
  if (m === 'ewallet' || m === 'e_wallet') return 'EWALLET';
  if (m === 'cc' || m === 'credit_card') return 'CREDIT_CARD';
  return 'QR_CODE';
}

export function normalizeXenithChannel(method: XenithUiMethod, channel: string): string {
  const raw = channel.trim();
  if (method === 'qris' && (!raw || raw.toLowerCase() === 'mpm' || raw.toLowerCase() === 'qris')) {
    return 'QRIS';
  }
  return raw.toUpperCase();
}

export function xenithChannelKey(method: string, channel: string): string {
  return `${method.toLowerCase()}:${channel.toLowerCase()}`;
}

export function parseXenithPaymentChannelSettings(value: unknown): XenithPaymentChannelSettings {
  if (!value || typeof value !== 'object') return { disabledChannels: [] };
  const raw = (value as { disabledChannels?: unknown }).disabledChannels;
  if (!Array.isArray(raw)) return { disabledChannels: [] };
  const disabledChannels = [
    ...new Set(
      raw
        .map((item) => String(item).trim().toLowerCase())
        .filter((item) => /^(va|cstore|qris|cc|paylater|ewallet):[a-z0-9._-]{2,32}$/.test(item)),
    ),
  ];
  return { disabledChannels };
}

export async function getXenithPaymentChannelSettings(database: D1Database): Promise<XenithPaymentChannelSettings> {
  try {
    const row = await database
      .prepare('SELECT value FROM app_settings WHERE key IN (?, ?) ORDER BY CASE key WHEN ? THEN 0 ELSE 1 END LIMIT 1')
      .bind(PAYMENT_CHANNEL_SETTINGS_KEY, LEGACY_CHANNEL_SETTINGS_KEY, PAYMENT_CHANNEL_SETTINGS_KEY)
      .first<{ value: string }>();
    if (!row?.value) return { disabledChannels: [] };
    return parseXenithPaymentChannelSettings(JSON.parse(row.value));
  } catch {
    return { disabledChannels: [] };
  }
}

export async function getXenithPaymentChannels(options?: { forceRefresh?: boolean }): Promise<XenithPaymentOption[]> {
  const mode = getXenithMode();
  if (!options?.forceRefresh && paymentChannelsCache && paymentChannelsCache.mode === mode && paymentChannelsCache.expiresAt > Date.now()) {
    return paymentChannelsCache.options;
  }

  type ChannelItem = {
    currency?: string;
    paymentMethod?: string;
    paymentChannel?: string;
    paymentChannelName?: string;
    status?: string;
  };
  const res = await xenithRequest<{ data?: ChannelItem[] }>('/v1/payins/channels?currency=IDR', {
    method: 'GET',
    kind: 'read',
    timeoutMs: 12_000,
  });

  const rows = Array.isArray(res.data) ? res.data : [];
  const mapped: XenithPaymentOption[] = [];
  for (const row of rows) {
    if (String(row.currency ?? '').toUpperCase() !== 'IDR') continue;
    const uiMethod = mapXenithMethodToUi(String(row.paymentMethod ?? ''));
    const channel = String(row.paymentChannel ?? '').trim();
    if (!uiMethod || !channel) continue;
    const active = String(row.status ?? '').toUpperCase() === 'ACTIVE';
    mapped.push({
      method: uiMethod,
      channel,
      name: String(row.paymentChannelName ?? channel).trim(),
      logo: '',
      fee: 0,
      feeType: 'FLAT',
      additionalFee: 0,
      available: active,
      ...(active ? {} : { unavailableReason: 'temporarily_unavailable' as const }),
    });
  }

  paymentChannelsCache = {
    mode,
    expiresAt: Date.now() + 5 * 60 * 1000,
    options: mapped,
  };
  return mapped;
}

export async function getEnabledXenithPaymentChannels(
  database: D1Database,
  options?: { forceRefresh?: boolean },
): Promise<XenithPaymentOption[]> {
  const [channels, settings] = await Promise.all([
    getXenithPaymentChannels(options),
    getXenithPaymentChannelSettings(database),
  ]);
  const disabled = new Set(settings.disabledChannels);
  return channels.filter(
    (c) => c.available !== false && !disabled.has(xenithChannelKey(c.method, c.channel)),
  );
}

export async function getXenithPaymentChannelChoices(
  database: D1Database,
  options?: { forceRefresh?: boolean },
): Promise<XenithPaymentOption[]> {
  const [channels, settings] = await Promise.all([
    getXenithPaymentChannels(options),
    getXenithPaymentChannelSettings(database),
  ]);
  const disabled = new Set(settings.disabledChannels);
  return channels
    .filter((c) => !disabled.has(xenithChannelKey(c.method, c.channel)))
    .map((c) => (c.available === false ? { ...c, unavailableReason: 'temporarily_unavailable' as const } : c));
}

export async function getXenithMerchantBalance(): Promise<{
  merchantBalance: number;
  memberBalance: number;
  mode: XenithMode;
  checkedAt: string;
}> {
  type BalanceItem = {
    currency?: string;
    availableBalance?: string | number;
    pendingBalance?: string | number;
    totalBalance?: string | number;
  };
  let res: { data?: BalanceItem[] | BalanceItem } & BalanceItem;
  try {
    res = await xenithRequest<{ data?: BalanceItem[] | BalanceItem } & BalanceItem>('/v1/balances?currency=IDR', {
      method: 'GET',
      kind: 'read',
      timeoutMs: 12_000,
    });
  } catch (error) {
    if (error instanceof XenithApiError && (error.status === 400 || error.status === 404)) {
      res = await xenithRequest<{ data?: BalanceItem[] | BalanceItem } & BalanceItem>('/v1/balances', {
        method: 'GET',
        kind: 'read',
        timeoutMs: 12_000,
      });
    } else {
      throw error;
    }
  }
  const list = Array.isArray(res.data) ? res.data : res.data && typeof res.data === 'object' ? [res.data] : [res];
  const idr = list.find((item) => String(item.currency ?? '').toUpperCase() === 'IDR') ?? list[0];
  const available = Number(idr?.availableBalance ?? 0);
  const pending = Number(idr?.pendingBalance ?? 0);
  if (!Number.isFinite(available)) {
    throw new Error('Xenithpay balance could not be parsed.');
  }
  return {
    merchantBalance: Math.round(available),
    memberBalance: Number.isFinite(pending) ? Math.round(pending) : 0,
    mode: getXenithMode(),
    checkedAt: new Date().toISOString(),
  };
}

export type XenithPayinRecord = {
  id: string;
  initiatedAmount: string | number;
  paymentAmount: string | number;
  feeAmount?: string | number;
  currency: string;
  paymentMethod: string;
  paymentChannel: string;
  paymentCode?: string;
  paymentCodeType?: 'ACCOUNT_NUMBER' | 'PAYMENT_LINK' | 'QR_TEXT' | 'PUSH_NOTIF' | string;
  referenceCode: string;
  customerReference?: string;
  customerName?: string;
  status: 'PENDING' | 'SUCCESS' | 'EXPIRED' | 'FAILED' | 'REFUNDED' | string;
  createdTime?: string;
  updatedTime?: string;
  expirationTime?: string;
  description?: string;
  errorCode?: string;
  errorMessage?: string;
};

export async function createXenithPayin(input: {
  orderId: string;
  amount: number;
  buyer: { id?: string; name: string; email?: string; phone?: string };
  returnUrl: string;
  notifyUrl: string;
  method: XenithUiMethod;
  channel: string;
  description?: string;
}) {
  const xenithMethod = mapUiMethodToXenith(input.method);
  const xenithChannel = normalizeXenithChannel(input.method, input.channel);
  const rawName = (input.buyer.name || 'VivrePlay Buyer').trim();
  const customerName = rawName.length >= 5 ? rawName.slice(0, 80) : `${rawName} Buyer`.slice(0, 80);

  const body: Record<string, unknown> = {
    initiatedAmount: Math.round(input.amount),
    currency: 'IDR',
    paymentMethod: xenithMethod,
    paymentChannel: xenithChannel,
    referenceCode: input.orderId,
    customerReference: (input.buyer.id || input.orderId).slice(0, 64),
    customerName,
    description: (input.description || `VivrePlay Order ${input.orderId.slice(0, 8)}`).slice(0, 200),
    callbackUrl: input.notifyUrl,
    redirectUrl: input.returnUrl,
  };

  if (xenithChannel === 'OVO') {
    const digits = (input.buyer.phone || '').replace(/[^\d]/g, '');
    if (!digits) {
      throw new XenithPaymentStartError('Phone number is required for OVO payments.', 'rejected');
    }
    body.customerPhoneNumber = digits.startsWith('62') ? digits : digits.startsWith('0') ? digits : `0${digits}`;
  }

  const idempotencyKey = `${input.orderId}-${crypto.randomUUID().slice(0, 12)}`.slice(0, 100);

  let record: XenithPayinRecord;
  try {
    const res = await xenithRequest<{ data?: XenithPayinRecord } & XenithPayinRecord>('/v1/payins', {
      method: 'POST',
      kind: 'write',
      body,
      extraHeaders: { 'X-Idempotency-Key': idempotencyKey },
      timeoutMs: 25_000,
    });
    record = (res.data && typeof res.data === 'object' ? res.data : res) as XenithPayinRecord;
  } catch (error) {
    if (error instanceof XenithApiError && error.status >= 400 && error.status < 500) {
      throw new XenithPaymentStartError(error.message, 'rejected');
    }
    throw new XenithPaymentStartError(
      error instanceof Error ? error.message : 'Xenithpay payment could not be started.',
      'unknown',
    );
  }

  const paymentCode = typeof record.paymentCode === 'string' ? record.paymentCode.trim() : '';
  const codeType = String(record.paymentCodeType ?? '').toUpperCase();
  const qrString = codeType === 'QR_TEXT' || input.method === 'qris' ? paymentCode || null : null;
  const checkoutUrl = codeType === 'PAYMENT_LINK' ? paymentCode || null : null;
  const paymentNo = codeType === 'ACCOUNT_NUMBER' || input.method === 'va' ? paymentCode || null : null;
  const feeNum = Number(record.feeAmount ?? 0);
  const paymentCreatedAt = record.createdTime || new Date().toISOString();
  const expiresAt = record.expirationTime || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const totalNum = Number(record.paymentAmount ?? input.amount);

  return {
    checkoutUrl,
    sessionId: record.id,
    transactionId: record.id,
    paymentMethod: input.method,
    paymentChannel: xenithChannel,
    paymentNo,
    paymentName: xenithChannel,
    instructionsUrl: null as string | null,
    qrImage: null as string | null,
    qrString,
    fee: Number.isFinite(feeNum) ? Math.round(feeNum) : null,
    total: Number.isFinite(totalNum) && totalNum > 0 ? Math.round(totalNum) : Math.round(input.amount),
    paymentCreatedAt,
    expiresAt,
  };
}

export async function getXenithPayinDetail(payinId: string): Promise<XenithPayinRecord> {
  const res = await xenithRequest<{ data?: XenithPayinRecord } & XenithPayinRecord>(
    `/v1/payins/${encodeURIComponent(payinId)}`,
    { method: 'GET', kind: 'read', timeoutMs: 12_000 },
  );
  return (res.data && typeof res.data === 'object' ? res.data : res) as XenithPayinRecord;
}

export async function findXenithPayinsByReference(referenceCode: string): Promise<XenithPayinRecord[]> {
  const params = new URLSearchParams({ referenceCode, limit: '10' });
  const res = await xenithRequest<{ data?: XenithPayinRecord[] }>(`/v1/payins?${params.toString()}`, {
    method: 'GET',
    kind: 'read',
    timeoutMs: 12_000,
  });
  return Array.isArray(res.data) ? res.data : [];
}

export async function getXenithAttemptState(
  payinId: string,
  orderId: string,
): Promise<'paid' | 'pending' | 'expired' | 'failed' | 'unknown'> {
  if (!payinId) return 'unknown';
  try {
    const detail = await getXenithPayinDetail(payinId);
    if (detail.referenceCode && detail.referenceCode !== orderId) return 'unknown';
    const status = String(detail.status ?? '').toUpperCase();
    if (status === 'SUCCESS') return 'paid';
    if (status === 'PENDING') return 'pending';
    if (status === 'EXPIRED') return 'expired';
    if (status === 'FAILED' || status === 'REFUNDED') return 'failed';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

export function clearXenithPaymentAttempt(details: Record<string, unknown>): Record<string, unknown> {
  const next = { ...details };
  for (const key of [
    'xenithPaymentMethod',
    'xenithPaymentChannel',
    'xenithPaymentName',
    'xenithPaymentNo',
    'xenithCheckoutUrl',
    'xenithPaymentInstructionsUrl',
    'xenithPaymentQrImage',
    'xenithPaymentQrString',
    'xenithTransactionId',
    'xenithSessionId',
    'xenithPaymentFee',
    'xenithPaymentTotal',
    'xenithPaymentCreatedAt',
    'xenithPaymentExpiresAt',
    'xenithPaymentStartAttemptAt',
    'xenithPaymentRecoveryCheckedAt',
    'xenithActiveTransactionIds',
    'xenithAttemptCount',
    'ipaymuPaymentMethod',
    'ipaymuPaymentChannel',
    'ipaymuPaymentName',
    'ipaymuPaymentNo',
    'ipaymuCheckoutUrl',
    'ipaymuPaymentInstructionsUrl',
    'ipaymuPaymentQrImage',
    'ipaymuPaymentQrString',
    'ipaymuTransactionId',
    'ipaymuSessionId',
    'ipaymuPaymentFee',
    'ipaymuPaymentTotal',
    'ipaymuPaymentCreatedAt',
    'ipaymuPaymentExpiresAt',
    'ipaymuPaymentStartAttemptAt',
    'ipaymuPaymentRecoveryCheckedAt',
    'ipaymuActiveTransactionIds',
    'ipaymuAttemptCount',
  ]) {
    delete next[key];
  }
  return next;
}

export function parseCheckoutTimestamp(value: unknown, defaultZone = 'Z'): number | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const iso = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T');
  const ms = Date.parse(hasZone ? iso : `${iso}${defaultZone}`);
  return Number.isFinite(ms) ? ms : null;
}

export function xenithExpiryTimestamp(
  value: unknown,
  paymentCreatedAt?: unknown,
  legacyUpdatedAt?: unknown,
): number | null {
  const direct = parseCheckoutTimestamp(value, 'Z');
  if (direct !== null) return direct;
  const created = parseCheckoutTimestamp(paymentCreatedAt, 'Z') ?? parseCheckoutTimestamp(legacyUpdatedAt, 'Z');
  if (created !== null) return created + MAX_TIMED_OUT_ATTEMPT_WAIT_MS;
  return null;
}

export function xenithCheckoutExpiresAt(value: unknown, createdAt?: unknown): string | null {
  const parsed = parseCheckoutTimestamp(value, 'Z');
  if (parsed !== null) return new Date(parsed).toISOString();
  const created = parseCheckoutTimestamp(createdAt, 'Z');
  if (created !== null) return new Date(created + MAX_TIMED_OUT_ATTEMPT_WAIT_MS).toISOString();
  return null;
}

export function xenithPayableTotal(
  orderAmount: number,
  method?: unknown,
  paymentFee?: unknown,
  providerTotal?: unknown,
): number {
  if (String(method ?? '').trim().toLowerCase() === 'qris') {
    return Math.round(orderAmount);
  }
  const totalNum = Number(providerTotal);
  if (Number.isFinite(totalNum) && totalNum >= orderAmount) return Math.round(totalNum);
  const feeNum = Number(paymentFee);
  if (Number.isFinite(feeNum) && feeNum > 0) return Math.round(orderAmount + feeNum);
  return Math.round(orderAmount);
}

export async function parseAndVerifyXenithCallback(request: Request): Promise<XenithCallbackPayload | null> {
  const secret = (envVar('XENITH_WEBHOOK_SIGNATURE_SECRET') ?? '').trim();
  if (!secret) return null;

  const timestamp = (request.headers.get('X-Xenith-Timestamp') ?? '').trim();
  const signature = (request.headers.get('X-Xenith-Signature') ?? '').trim();
  if (!timestamp || !signature) return null;

  const tsMs = Date.parse(timestamp);
  if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 15 * 60 * 1000) {
    return null;
  }

  const rawBody = await request.text();
  if (!rawBody) return null;

  const url = new URL(request.url);
  const candidates = [`POST\n${url.pathname}\n${rawBody}\n${timestamp}`];
  if (url.search) {
    candidates.push(`POST\n${url.pathname}${url.search}\n${rawBody}\n${timestamp}`);
  }

  let verified = false;
  for (const payloadStr of candidates) {
    const expected = await hmacSha256Base64(secret, payloadStr);
    if (timingSafeEqual(expected, signature)) {
      verified = true;
      break;
    }
  }
  if (!verified) return null;

  try {
    const parsed = JSON.parse(rawBody) as XenithCallbackPayload;
    if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function callbackIsSuccessful(payload: XenithCallbackPayload): boolean {
  return String(payload.data?.status ?? '').toUpperCase() === 'SUCCESS';
}

export function callbackStatus(payload: XenithCallbackPayload): 'EXPIRED' | 'FAILED' | 'PENDING_PAYMENT' {
  const status = String(payload.data?.status ?? '').toUpperCase();
  if (status === 'EXPIRED') return 'EXPIRED';
  if (status === 'FAILED' || status === 'REFUNDED') return 'FAILED';
  return 'PENDING_PAYMENT';
}

export function callbackAmount(payload: XenithCallbackPayload): number | null {
  const raw = payload.data?.paymentAmount ?? payload.data?.initiatedAmount;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : null;
}

export function callbackReference(payload: XenithCallbackPayload): string {
  return String(payload.data?.referenceCode ?? '').trim();
}

export function callbackTransactionId(payload: XenithCallbackPayload): string {
  return String(payload.data?.id ?? '').trim();
}

export type XenithPayoutChannel = {
  method: 'BANK_TRANSFER' | 'EWALLET';
  channel: string;
  name: string;
};

export const DEFAULT_IDR_PAYOUT_CHANNELS: XenithPayoutChannel[] = [
  { method: 'BANK_TRANSFER', channel: 'CENAIDJA', name: 'Bank BCA' },
  { method: 'BANK_TRANSFER', channel: 'BMRIIDJA', name: 'Bank Mandiri' },
  { method: 'BANK_TRANSFER', channel: 'BRINIDJA', name: 'Bank BRI' },
  { method: 'BANK_TRANSFER', channel: 'BNINIDJA', name: 'Bank BNI' },
  { method: 'BANK_TRANSFER', channel: 'BSMDIDJA', name: 'Bank Syariah Indonesia (BSI)' },
  { method: 'BANK_TRANSFER', channel: 'BNIAIDJA', name: 'Bank CIMB Niaga' },
  { method: 'BANK_TRANSFER', channel: 'BBBAIDJA', name: 'Bank Permata' },
  { method: 'BANK_TRANSFER', channel: 'BDINIDJA', name: 'Bank Danamon' },
  { method: 'BANK_TRANSFER', channel: 'SSPIIDJA', name: 'SeaBank Indonesia' },
  { method: 'BANK_TRANSFER', channel: 'ATOSIDJ1', name: 'Bank Jago' },
  { method: 'BANK_TRANSFER', channel: 'BBLUIDJA', name: 'Bank Digital BCA (Blu)' },
  { method: 'BANK_TRANSFER', channel: 'SUNIIDJA', name: 'Bank BTPN / Jenius' },
  { method: 'BANK_TRANSFER', channel: 'FAMAIDJ1', name: 'Superbank' },
  { method: 'BANK_TRANSFER', channel: 'HRDAIDJ1', name: 'Allo Bank' },
  { method: 'EWALLET', channel: 'OVO', name: 'OVO' },
  { method: 'EWALLET', channel: 'DANA', name: 'DANA' },
  { method: 'EWALLET', channel: 'GOPAY', name: 'GoPay' },
  { method: 'EWALLET', channel: 'SHOPEEPAY', name: 'ShopeePay' },
  { method: 'EWALLET', channel: 'LINKAJA', name: 'LinkAja' },
];

let payoutChannelsCache: { mode: XenithMode; expiresAt: number; channels: XenithPayoutChannel[] } | null = null;

export async function getXenithPayoutChannels(options?: { forceRefresh?: boolean }): Promise<XenithPayoutChannel[]> {
  const mode = getXenithMode();
  if (!options?.forceRefresh && payoutChannelsCache && payoutChannelsCache.mode === mode && payoutChannelsCache.expiresAt > Date.now()) {
    return payoutChannelsCache.channels;
  }

  type PayoutChannelItem = {
    currency?: string;
    paymentMethod?: string;
    paymentChannel?: string;
    paymentChannelName?: string;
    status?: string;
  };
  const res = await xenithRequest<{ data?: PayoutChannelItem[] }>('/v1/payouts/channels?currency=IDR', {
    method: 'GET',
    kind: 'read',
    timeoutMs: 12_000,
  });

  const rows = Array.isArray(res.data) ? res.data : [];
  const channels: XenithPayoutChannel[] = [];
  for (const row of rows) {
    if (String(row.currency ?? '').toUpperCase() !== 'IDR') continue;
    if (String(row.status ?? '').toUpperCase() !== 'ACTIVE') continue;
    const rawMethod = String(row.paymentMethod ?? '').trim().toUpperCase();
    const method: 'BANK_TRANSFER' | 'EWALLET' = rawMethod === 'EWALLET' || rawMethod === 'E_WALLET' ? 'EWALLET' : 'BANK_TRANSFER';
    const channel = String(row.paymentChannel ?? '').trim().toUpperCase();
    const name = String(row.paymentChannelName ?? channel).trim();
    if (!channel || !name) continue;
    channels.push({ method, channel, name });
  }
  channels.sort((a, b) => a.name.localeCompare(b.name));

  payoutChannelsCache = {
    mode,
    expiresAt: Date.now() + 10 * 60 * 1000,
    channels,
  };
  return channels;
}

export async function inquireXenithPayoutAccount(input: {
  payoutMethod?: 'BANK_TRANSFER' | 'EWALLET';
  channel: string;
  accountNumber: string;
}): Promise<{ id: string | null; accountHolderName: string; verified: true }> {
  const res = await xenithRequest<{
    id?: string;
    status?: string;
    destinationPayoutAccountName?: string;
    failedReason?: string;
    data?: {
      id?: string;
      status?: string;
      destinationPayoutAccountName?: string;
      failedReason?: string;
    };
  }>('/v1/account-inquiry/sync', {
    method: 'POST',
    kind: 'write',
    body: {
      currency: 'IDR',
      destinationPayoutMethod: input.payoutMethod ?? 'BANK_TRANSFER',
      destinationPayoutChannel: input.channel.trim().toUpperCase(),
      destinationPayoutAccount: input.accountNumber.trim(),
    },
    timeoutMs: 15_000,
  });

  const record = res.data && typeof res.data === 'object' ? res.data : res;
  const status = String(record.status ?? '').trim().toUpperCase();
  const holder = String(record.destinationPayoutAccountName ?? '').trim();
  if (status === 'FAILED' || !holder) {
    const reason = String(record.failedReason ?? '').trim();
    throw new XenithApiError(
      reason === 'INVALID_ACCOUNT'
        ? 'Bank account number was not found at that institution.'
        : reason || 'Could not verify this bank account.',
      400,
      reason || 'INQUIRY_FAILED',
    );
  }
  return {
    id: record.id ? String(record.id) : null,
    accountHolderName: holder,
    verified: true,
  };
}

export async function createXenithPayout(input: {
  referenceCode: string;
  customerReference?: string;
  amount: number;
  payoutMethod?: 'BANK_TRANSFER' | 'EWALLET';
  channel: string;
  accountNumber: string;
  accountHolderName: string;
  description?: string;
  callbackUrl: string;
}) {
  const idempotencyKey = `payout-${input.referenceCode}`.slice(0, 100);
  const body: Record<string, unknown> = {
    initiatedAmount: Math.round(input.amount),
    currency: 'IDR',
    destinationPayoutMethod: input.payoutMethod ?? 'BANK_TRANSFER',
    destinationPayoutChannel: input.channel.trim().toUpperCase(),
    destinationPayoutAccount: input.accountNumber.trim(),
    destinationPayoutAccountName: input.accountHolderName.trim(),
    referenceCode: input.referenceCode,
    customerReference: input.customerReference || input.referenceCode,
    description: (input.description || `VivrePlay Payout ${input.referenceCode}`).slice(0, 200),
    callbackUrl: input.callbackUrl,
  };
  const res = await xenithRequest<{ data?: Record<string, unknown> } & Record<string, unknown>>('/v1/payouts', {
    method: 'POST',
    kind: 'write',
    body,
    extraHeaders: { 'X-Idempotency-Key': idempotencyKey },
    timeoutMs: 25_000,
  });
  return (res.data && typeof res.data === 'object' ? res.data : res) as Record<string, unknown>;
}

export async function getXenithPayoutDetail(payoutId: string): Promise<Record<string, unknown>> {
  const res = await xenithRequest<{ data?: Record<string, unknown> } & Record<string, unknown>>(
    `/v1/payouts/${encodeURIComponent(payoutId)}`,
    { method: 'GET', kind: 'read', timeoutMs: 12_000 },
  );
  return (res.data && typeof res.data === 'object' ? res.data : res) as Record<string, unknown>;
}

export async function simulateXenithSandboxPayin(payinId: string): Promise<Record<string, unknown>> {
  if (getXenithMode() !== 'sandbox') {
    throw new XenithApiError('Sandbox simulation is only available in sandbox mode.', 400, 'SANDBOX_ONLY');
  }
  const id = payinId.trim();
  if (!id) {
    throw new XenithApiError('Pay-in ID is required.', 400, 'INVALID_PAYIN_ID');
  }
  const detail = await getXenithPayinDetail(id).catch(() => null);
  const amount = Math.round(Number(detail?.initiatedAmount ?? detail?.paymentAmount ?? 0));
  const res = await xenithRequest<{ data?: Record<string, unknown> } & Record<string, unknown>>(
    `/v1/payins/${encodeURIComponent(id)}/simulate`,
    {
      method: 'POST',
      kind: 'write',
      body: {
        status: 'SUCCESS',
        ...(Number.isFinite(amount) && amount > 0 ? { amount } : {}),
      },
      timeoutMs: 15_000,
    },
  );
  return (res.data && typeof res.data === 'object' ? res.data : res) as Record<string, unknown>;
}
