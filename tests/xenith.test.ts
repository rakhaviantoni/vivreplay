import assert from 'node:assert/strict';
import test from 'node:test';
import {
  callbackAmount,
  callbackIsSuccessful,
  callbackReference,
  callbackStatus,
  callbackTransactionId,
  mapUiMethodToXenith,
  mapXenithMethodToUi,
  normalizeXenithChannel,
  parseAndVerifyXenithCallback,
  parseXenithPaymentChannelSettings,
} from '../lib/server/xenith';
import { estimateXenithFee } from '../lib/market/xenith-fees';

test('Xenithpay method and channel mapping normalizes IDR methods cleanly', () => {
  assert.equal(mapXenithMethodToUi('QR_CODE'), 'qris');
  assert.equal(mapXenithMethodToUi('VIRTUAL_ACCOUNT'), 'va');
  assert.equal(mapXenithMethodToUi('EWALLET'), 'ewallet');
  assert.equal(mapUiMethodToXenith('qris'), 'QR_CODE');
  assert.equal(mapUiMethodToXenith('va'), 'VIRTUAL_ACCOUNT');
  assert.equal(mapUiMethodToXenith('ewallet'), 'EWALLET');
  assert.equal(normalizeXenithChannel('qris', 'mpm'), 'QRIS');
  assert.equal(normalizeXenithChannel('va', 'bca.va'), 'BCA.VA');
});

test('Xenithpay channel settings parser preserves valid channel keys and drops invalid ones', () => {
  const parsed = parseXenithPaymentChannelSettings({
    disabledChannels: ['QRIS:QRIS', 'va:bca.va', 'invalid!', 'va:bca.va'],
  });
  assert.deepEqual(parsed.disabledChannels, ['qris:qris', 'va:bca.va']);
});

test('Xenithpay fee estimator handles flat and percentage fee metadata', () => {
  assert.equal(estimateXenithFee({ method: 'va', fee: 4000, feeType: 'FLAT' }, 100_000), 4000);
  assert.equal(estimateXenithFee({ method: 'qris', fee: 0.7, feeType: 'PERCENT' }, 100_000), 700);
});

test('Xenithpay webhook signature verification validates authentic callbacks and rejects tampering', async () => {
  const prevSecret = process.env.XENITH_WEBHOOK_SIGNATURE_SECRET;
  const secret = 'test-xenith-webhook-secret-12345';
  process.env.XENITH_WEBHOOK_SIGNATURE_SECRET = secret;
  try {
    const bodyObj = {
      schemaVersion: '1.0.1',
      timestamp: new Date().toISOString(),
      data: {
        id: 'pymt-01JDVNTTEZWNMVJYXSZEZR86G6',
        initiatedAmount: '150000',
        paymentAmount: '150000',
        feeAmount: '2500',
        currency: 'IDR',
        paymentMethod: 'VIRTUAL_ACCOUNT',
        paymentChannel: 'BCA.VA',
        referenceCode: 'order-12345',
        status: 'SUCCESS',
      },
    };
    const rawBody = JSON.stringify(bodyObj);
    const ts = new Date().toISOString();
    const path = '/api/checkout/xenith/callback';
    const message = `POST\n${path}\n${rawBody}\n${ts}`;
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
    const sig = btoa(String.fromCharCode(...new Uint8Array(sigBuf)));

    const validReq = new Request(`https://vivreplay.com${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Xenith-Timestamp': ts,
        'X-Xenith-Signature': sig,
      },
      body: rawBody,
    });
    const verified = await parseAndVerifyXenithCallback(validReq);
    assert.ok(verified);
    assert.equal(callbackIsSuccessful(verified), true);
    assert.equal(callbackAmount(verified), 150000);
    assert.equal(callbackReference(verified), 'order-12345');
    assert.equal(callbackTransactionId(verified), 'pymt-01JDVNTTEZWNMVJYXSZEZR86G6');
    assert.equal(callbackStatus(verified), 'PENDING_PAYMENT');

    const badReq = new Request(`https://vivreplay.com${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Xenith-Timestamp': ts,
        'X-Xenith-Signature': 'invalid-signature',
      },
      body: rawBody,
    });
    assert.equal(await parseAndVerifyXenithCallback(badReq), null);
  } finally {
    if (prevSecret === undefined) delete process.env.XENITH_WEBHOOK_SIGNATURE_SECRET;
    else process.env.XENITH_WEBHOOK_SIGNATURE_SECRET = prevSecret;
  }
});
