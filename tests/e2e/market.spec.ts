import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { unstable_startWorker } from 'wrangler';
import { DatabaseSync } from 'node:sqlite';
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const BASE_URL = 'http://127.0.0.1:8787';
const XENITH_WEBHOOK_SECRET = 'test-webhook-secret';
const BITESHIP_WEBHOOK_SECRET = 'test-biteship-secret';
const CRON_SECRET = 'test-cron-secret';
const ADMIN_PASSWORD = 'test-admin-password';

const PERSIST_DIR = path.resolve('.wrangler/e2e-market-state');

function findD1SqliteFile(persistDir: string): string {
  const d1Dir = path.join(persistDir, 'v3', 'd1', 'miniflare-D1DatabaseObject');
  const files = fs.readdirSync(d1Dir).filter((f) => f.endsWith('.sqlite'));
  if (!files.length) throw new Error(`No D1 sqlite file found in ${d1Dir}`);
  return path.join(d1Dir, files[0]!);
}

function runD1Sql(sql: string) {
  const dbPath = findD1SqliteFile(PERSIST_DIR);
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(sql);
  } finally {
    db.close();
  }
}

function queryD1<T = Record<string, unknown>>(sql: string): T[] {
  const dbPath = findD1SqliteFile(PERSIST_DIR);
  const db = new DatabaseSync(dbPath);
  try {
    return db.prepare(sql).all() as T[];
  } finally {
    db.close();
  }
}

function signXenithWebhook(rawBody: string, timestamp: string): string {
  const payload = `POST\n/api/checkout/xenith/callback\n${rawBody}\n${timestamp}`;
  return crypto.createHmac('sha256', XENITH_WEBHOOK_SECRET).update(payload).digest('base64');
}

function createOutboundMock() {
  return async (request: { url: string; method?: string; text?: () => Promise<string> }) => {
    const url = new URL(request.url);
    const json = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { 'content-type': 'application/json' },
      });

    if (url.hostname === 'api.biteship.com') {
      if (url.pathname.startsWith('/v1/maps/areas')) {
        return json({ success: true, areas: [{ id: 'IDNP6IDNC147IDND1001', name: 'Jakarta Pusat, 10110', postal_code: 10110 }] });
      }
      if (url.pathname === '/v1/rates/couriers') {
        const reqText = request.text ? await request.text() : '';
        if (reqText.includes('"origin_area_id"') && reqText.includes('RETRY_AREA')) {
          return json({ success: false, code: 40001001, error: 'Area ID mismatch' }, 400);
        }
        return json({
          success: true,
          pricing: [
            {
              courier_name: 'J&T',
              courier_code: 'jnt',
              courier_service_name: 'EZ',
              courier_service_code: 'ez',
              company: 'jnt',
              type: 'ez',
              price: 15000,
              insurance_fee: 5000,
              duration: '1-2 days',
              available_collection_method: ['pickup'],
            },
            {
              courier_name: 'J&T Cargo',
              courier_code: 'jntcargo',
              courier_service_name: 'Cargo',
              courier_service_code: 'cargo',
              company: 'jntcargo',
              type: 'cargo',
              price: 45000,
              insurance_fee: 5000,
              duration: '2-4 days',
              available_collection_method: ['pickup'],
            },
          ],
        });
      }
      if (url.pathname === '/v1/draft_orders') {
        return json({ id: 'draft-1', object: 'draft_order' });
      }
      if (url.pathname === '/v1/draft_orders/draft-1/rates') {
        return json({
          pricing: [{ company: 'jnt', courier_code: 'jnt', type: 'ez', price: 15000, available_collection_method: ['pickup'] }],
        });
      }
      if (url.pathname === '/v1/draft_orders/draft-1') {
        return json({ id: 'draft-1' });
      }
      if (url.pathname === '/v1/draft_orders/draft-1/confirm') {
        const suffix = crypto.randomUUID().slice(0, 8);
        return json({
          id: `bs-order-${suffix}`,
          courier: { tracking_id: `track-${suffix}`, waybill_id: `wb-${suffix}`, link: 'https://jnt.co.id/track' },
        });
      }
      if (url.pathname.startsWith('/v1/trackings/')) {
        return json({
          success: true,
          tracking: {
            status: 'delivered',
            waybill_id: 'wb-1',
            history: [{ status: 'delivered', note: 'Delivered to recipient', updated_at: new Date().toISOString() }],
          },
        });
      }
    }

    if (url.hostname === 'openapi.sandbox.xenithpay.com') {
      if (url.pathname.startsWith('/v1/payins/channels')) {
        return json({
          data: [
            {
              currency: 'IDR',
              paymentMethod: 'QR_CODE',
              paymentChannel: 'QRIS',
              paymentChannelName: 'QRIS',
              status: 'ACTIVE',
            },
          ],
        });
      }
      if (url.pathname === '/v1/payins') {
        return json({
          data: {
            id: `payin-test-${crypto.randomUUID().slice(0, 8)}`,
            status: 'PENDING',
            paymentMethod: 'QR_CODE',
            paymentChannel: 'QRIS',
            paymentCodeType: 'QR_TEXT',
            paymentCode: '00020101021226580011ID.TEST.QRIS53033605802ID5909VIVREPLAY6007JAKARTA6304ABCD',
            feeAmount: 0,
            expirationTime: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          },
        });
      }
    }

    throw new Error(`Unmocked outbound request: ${request.method ?? 'GET'} ${request.url}`);
  };
}

test.describe('Market E2E Flows (wrangler + mockFetch)', () => {
  let worker: Awaited<ReturnType<typeof unstable_startWorker>>;
  let sellerApi: APIRequestContext;
  let buyerApi: APIRequestContext;
  let secondBuyerApi: APIRequestContext;
  let adminApi: APIRequestContext;
  let sellerProfileId = '';
  let buyerProfileId = '';

  test.beforeAll(async () => {
    fs.rmSync(PERSIST_DIR, { recursive: true, force: true });
    fs.mkdirSync(PERSIST_DIR, { recursive: true });

    const baseConfig = JSON.parse(fs.readFileSync(path.resolve('dist/server/wrangler.json'), 'utf8'));
    delete baseConfig.routes;
    baseConfig.main = path.resolve('dist/server', baseConfig.main);
    if (baseConfig.assets?.directory) {
      baseConfig.assets.directory = path.resolve('dist/server', baseConfig.assets.directory);
    }
    if (Array.isArray(baseConfig.d1_databases)) {
      for (const dbCfg of baseConfig.d1_databases) {
        if (dbCfg.migrations_dir) dbCfg.migrations_dir = path.resolve('dist/server', dbCfg.migrations_dir);
      }
    }
    baseConfig.vars = {
      ...baseConfig.vars,
      VIVREPLAY_DEPLOY_ENV: 'staging',
      VIVREPLAY_MARKET_CHECKOUT_ENABLED: 'true',
      VIVREPLAY_MARKET_SELLER_OPERATIONS_READY: 'true',
      VIVREPLAY_MARKET_LIVE_PAYMENTS_ENABLED: 'true',
      BETTER_AUTH_SECRET: 'test-better-auth-secret-32-chars-minimum!',
      BETTER_AUTH_URL: BASE_URL,
      ADMIN_PASSWORD,
      PRO_MEMBERSHIP_CRON_SECRET: CRON_SECRET,
      XENITH_WEBHOOK_SIGNATURE_SECRET: XENITH_WEBHOOK_SECRET,
      XENITH_READ_ACCESS_KEY: 'test',
      XENITH_READ_SECRET_KEY: 'test',
      XENITH_WRITE_ACCESS_KEY: 'test',
      XENITH_WRITE_SECRET_KEY: 'test',
      XENITH_MODE: 'sandbox',
      XENITH_EGRESS_PROXY_URL: '',
      IPAYMU_EGRESS_PROXY_URL: '',
      BITESHIP_API_KEY: 'biteship_test.x',
      BITESHIP_WEBHOOK_SECRET: BITESHIP_WEBHOOK_SECRET,
      TURNSTILE_SECRET_KEY: '',
    };
    const e2eConfigPath = path.join(PERSIST_DIR, 'wrangler.e2e.json');
    fs.writeFileSync(e2eConfigPath, JSON.stringify(baseConfig, null, 2));

    execSync(
      `npx wrangler d1 migrations apply vivreplay --local --persist-to "${PERSIST_DIR}" --config "${e2eConfigPath}"`,
      { stdio: 'inherit' },
    );

    const outboundService = createOutboundMock();
    worker = await unstable_startWorker({
      config: e2eConfigPath,
      dev: {
        ip: '127.0.0.1',
        port: 8787,
        persist: PERSIST_DIR,
        outboundService: outboundService as never,
      },
    });
    await worker.ready;

    const createCtx = () =>
      playwrightRequest.newContext({
        baseURL: BASE_URL,
        extraHTTPHeaders: { origin: BASE_URL },
      });

    sellerApi = await createCtx();
    buyerApi = await createCtx();
    secondBuyerApi = await createCtx();
    adminApi = await createCtx();

    // Sign up 4 users (seller, buyer, secondBuyer, admin)
    for (const [ctx, email, name] of [
      [sellerApi, 'seller-e2e@example.com', 'Seller E2E'],
      [buyerApi, 'buyer-e2e@example.com', 'Buyer E2E'],
      [secondBuyerApi, 'buyer2-e2e@example.com', 'Buyer Two E2E'],
      [adminApi, 'admin-e2e@example.com', 'Admin E2E'],
    ] as const) {
      const res = await ctx.post('/api/auth/sign-up/email', {
        data: { email, password: 'TestPassword123!', name },
      });
      expect(res.ok(), `sign-up ${email} failed: ${await res.text()}`).toBeTruthy();
    }
    const adminLogin = await adminApi.post('/api/admin/session', { data: { password: ADMIN_PASSWORD } });
    expect(adminLogin.ok(), `admin login failed: ${await adminLogin.text()}`).toBeTruthy();

    // Set shipping origins
    const originPayload = {
      recipientName: 'E2E User',
      phone: '081234567890',
      addressLine: 'Jl. Jenderal Sudirman No. 1',
      city: 'Jakarta Pusat',
      postalCode: '10110',
      shippingMethods: ['jnt', 'jntcargo'],
    };
    for (const ctx of [sellerApi, buyerApi, secondBuyerApi]) {
      const r = await ctx.post('/api/shipping/origin', { data: originPayload });
      expect(r.ok(), `shipping origin failed: ${await r.text()}`).toBeTruthy();
    }

    const profiles = queryD1<{ id: string; display_name: string }>('SELECT id, display_name FROM profiles');
    sellerProfileId = profiles.find((p) => p.display_name === 'Seller E2E')?.id ?? '';
    buyerProfileId = profiles.find((p) => p.display_name === 'Buyer E2E')?.id ?? '';
    expect(sellerProfileId).toBeTruthy();
    expect(buyerProfileId).toBeTruthy();
  });

  test.afterAll(async () => {
    await sellerApi?.dispose();
    await buyerApi?.dispose();
    await secondBuyerApi?.dispose();
    await adminApi?.dispose();
    await worker?.dispose();
  });

  test('WTS -> offer -> accepted checkout -> Xenith webhook PAID -> manual ship -> confirm RECEIVED -> reviews', async () => {
    // Seller adds card to Vault
    const printingId = crypto.randomUUID();
    const vaultRes = await sellerApi.post('/api/collection', {
      data: {
        printingId,
        quantity: 1,
        condition: 'NM',
        type: 'RAW',
        provider: null,
        grade: null,
        certification: null,
        visibility: 'public',
        acquisitionAmount: 50000,
        currency: 'IDR',
        catalogCard: {
          code: 'OP09-001',
          name: 'Shanks',
          color: 'Red',
          type: 'Character',
          cost: 10,
          power: 12000,
          effect: 'Rush',
          language: 'EN',
          setCode: 'OP09',
          printingCode: 'OP09-001',
          rarity: 'SEC',
          variant: 'Standard',
          gameSlug: 'one-piece',
        },
      },
    });
    expect(vaultRes.ok(), `vault add failed: ${await vaultRes.text()}`).toBeTruthy();
    const vaultJson = (await vaultRes.json()) as { id: string };
    const instanceId = vaultJson.id;

    // Create WTS listing
    const listRes = await sellerApi.post('/api/listings', {
      data: {
        instanceId,
        title: 'OP09-001 Shanks E2E',
        amount: 100000,
        currency: 'IDR',
        quantity: 1,
        city: 'Jakarta Pusat',
        type: 'WTS',
        negotiable: true,
        items: [{ instanceId, printingId, quantity: 1, unitAmount: 100000, condition: 'NM' }],
      },
    });
    expect(listRes.ok(), `create listing failed: ${await listRes.text()}`).toBeTruthy();
    const { id: listingId } = (await listRes.json()) as { id: string };

    // Seller cannot buy own listing (403)
    const selfBuy = await sellerApi.post('/api/checkout/market', {
      data: {
        listingId,
        items: [{ printingId, quantity: 1 }],
        paymentMethod: 'qris',
        paymentChannel: 'QRIS',
        courierName: 'J&T',
        courierServiceName: 'EZ',
        courierCode: 'jnt',
        courierServiceCode: 'ez',
        courierType: 'ez',
      },
    });
    expect(selfBuy.status()).toBe(403);

    // Buyer makes an offer, seller accepts
    const offerRes = await buyerApi.post(`/api/listings/${listingId}/offers`, {
      data: {
        type: 'BUY',
        amount: 90000,
        currency: 'IDR',
        items: [{ printingId, quantity: 1, unitAmount: 90000, condition: 'NM' }],
      },
    });
    expect(offerRes.ok(), `make offer failed: ${await offerRes.text()}`).toBeTruthy();
    const { id: offerId } = (await offerRes.json()) as { id: string };

    const acceptRes = await sellerApi.post(`/api/listings/offers/${offerId}/respond`, {
      data: { action: 'accept' },
    });
    expect(acceptRes.ok(), `accept offer failed: ${await acceptRes.text()}`).toBeTruthy();

    // Buyer checks out with accepted offer
    const coRes = await buyerApi.post('/api/checkout/market', {
      data: {
        listingId,
        offerId,
        items: [{ printingId, quantity: 1 }],
        paymentMethod: 'qris',
        paymentChannel: 'QRIS',
        courierName: 'J&T',
        courierServiceName: 'EZ',
        courierCode: 'jnt',
        courierServiceCode: 'ez',
        courierType: 'ez',
      },
    });
    expect(coRes.ok(), `checkout failed: ${await coRes.text()}`).toBeTruthy();
    const { id: orderId, total: amount } = (await coRes.json()) as { id: string; total: number };

    // Create payment instrument
    const instRes = await buyerApi.post(`/api/checkout/order/${orderId}/instrument`, {
      data: { paymentMethod: 'qris', paymentChannel: 'QRIS' },
    });
    expect(instRes.ok(), `instrument failed: ${await instRes.text()}`).toBeTruthy();
    const orderRows = queryD1<{ payment_id: string }>(`SELECT payment_id FROM checkout_orders WHERE id='${orderId}'`);
    const payinId = orderRows[0]?.payment_id;
    expect(payinId).toBeTruthy();

    // Cannot cancel after payment instrument is created
    const badCancel = await buyerApi.post(`/api/checkout/order/${orderId}/cancel`);
    expect(badCancel.status()).toBe(409);

    // Send signed Xenith webhook -> PAID
    const ts = new Date().toISOString();
    const body = JSON.stringify({
      data: { id: payinId, referenceCode: orderId, status: 'SUCCESS', paymentAmount: amount },
    });
    const sig = signXenithWebhook(body, ts);
    const cbRes = await buyerApi.post('/api/checkout/xenith/callback', {
      data: body,
      headers: {
        'content-type': 'application/json',
        'x-xenith-signature': sig,
        'x-xenith-timestamp': ts,
      },
    });
    expect(cbRes.ok(), `xenith callback failed: ${await cbRes.text()}`).toBeTruthy();

    const paidRow = queryD1<{ status: string }>(`SELECT status FROM checkout_orders WHERE id='${orderId}'`);
    expect(paidRow[0]?.status).toBe('PAID');

    // Manual shipment
    const shipRes = await sellerApi.post(`/api/checkout/order/${orderId}/shipment`, {
      data: { shippingMethod: 'manual', courierName: 'JNT', trackingNumber: 'JNT123' },
    });
    expect(shipRes.ok(), `manual ship failed: ${await shipRes.text()}`).toBeTruthy();

    // Set delivered_at in D1 for manual order, then buyer confirms receipt
    runD1Sql(`UPDATE checkout_orders SET delivered_at = CURRENT_TIMESTAMP WHERE id = '${orderId}'`);
    const confirmRes = await buyerApi.post(`/api/checkout/order/${orderId}`);
    expect(confirmRes.ok(), `confirm receipt failed: ${await confirmRes.text()}`).toBeTruthy();
    expect((await confirmRes.json()).status).toBe('RECEIVED');

    // Buyer and seller review each other
    const rev1 = await buyerApi.post('/api/market/reviews', { data: { orderId, rating: 5, comment: 'Great seller' } });
    expect(rev1.ok()).toBeTruthy();
    const rev2 = await sellerApi.post('/api/market/reviews', { data: { orderId, rating: 5, comment: 'Fast buyer' } });
    expect(rev2.ok()).toBeTruthy();

    // Seller requests payout (stays REQUESTED when bank is unverified / no payout encryption key)
    runD1Sql(`UPDATE checkout_orders SET paid_at = '2026-01-01 00:00:00' WHERE id = '${orderId}'`);
    const bankAccountId = crypto.randomUUID();
    runD1Sql(`INSERT INTO seller_payout_accounts (id, owner_id, encrypted_details, is_default) VALUES ('${bankAccountId}', '${sellerProfileId}', 'encrypted-test', 1)`);
    const payoutRes = await sellerApi.post('/api/profile/payouts', {
      data: { bankAccountId, amount: 50000 },
    });
    expect(payoutRes.ok(), `payout request failed: ${await payoutRes.text()}`).toBeTruthy();
    const payoutRows = queryD1<{ status: string }>(`SELECT status FROM seller_payout_requests WHERE seller_id='${sellerProfileId}'`);
    expect(payoutRows[0]?.status).toBe('REQUESTED');
  });

  test('WTS direct buy -> Biteship ship -> picked & delivered webhooks -> dispute -> admin FULL_REFUND', async () => {
    const printingId = crypto.randomUUID();
    const vaultRes = await sellerApi.post('/api/collection', {
      data: {
        printingId,
        quantity: 1,
        condition: 'NM',
        type: 'RAW',
        provider: null,
        grade: null,
        certification: null,
        visibility: 'public',
        acquisitionAmount: 50000,
        currency: 'IDR',
        catalogCard: {
          code: 'OP09-002',
          name: 'Luffy',
          color: 'Red',
          type: 'Character',
          cost: 5,
          power: 6000,
          effect: 'Rush',
          language: 'EN',
          setCode: 'OP09',
          printingCode: 'OP09-002',
          rarity: 'SR',
          variant: 'Standard',
          gameSlug: 'one-piece',
        },
      },
    });
    expect(vaultRes.ok()).toBeTruthy();
    const { id: instanceId } = (await vaultRes.json()) as { id: string };

    const listRes = await sellerApi.post('/api/listings', {
      data: {
        instanceId,
        title: 'OP09-002 Luffy Direct',
        amount: 120000,
        currency: 'IDR',
        quantity: 1,
        city: 'Jakarta Pusat',
        type: 'WTS',
        negotiable: false,
        items: [{ instanceId, printingId, quantity: 1, unitAmount: 120000, condition: 'NM' }],
      },
    });
    expect(listRes.ok()).toBeTruthy();
    const { id: listingId } = (await listRes.json()) as { id: string };

    const coRes = await buyerApi.post('/api/checkout/market', {
      data: {
        listingId,
        items: [{ printingId, quantity: 1 }],
        paymentMethod: 'qris',
        paymentChannel: 'QRIS',
        courierName: 'J&T',
        courierServiceName: 'EZ',
        courierCode: 'jnt',
        courierServiceCode: 'ez',
        courierType: 'ez',
      },
    });
    expect(coRes.ok()).toBeTruthy();
    const { id: orderId, total: amount } = (await coRes.json()) as { id: string; total: number };

    // Second buyer cannot buy reserved/checked-out listing while active checkout exists
    const dupRes = await secondBuyerApi.post('/api/checkout/market', {
      data: {
        listingId,
        items: [{ printingId, quantity: 1 }],
        paymentMethod: 'qris',
        paymentChannel: 'QRIS',
        courierName: 'J&T',
        courierServiceName: 'EZ',
        courierCode: 'jnt',
        courierServiceCode: 'ez',
        courierType: 'ez',
      },
    });
    expect(dupRes.status()).toBe(409);

    await buyerApi.post(`/api/checkout/order/${orderId}/instrument`, { data: { paymentMethod: 'qris', paymentChannel: 'QRIS' } });
    const payinId = queryD1<{ payment_id: string }>(`SELECT payment_id FROM checkout_orders WHERE id='${orderId}'`)[0]!.payment_id;
    const ts = new Date().toISOString();
    const body = JSON.stringify({ data: { id: payinId, referenceCode: orderId, status: 'SUCCESS', paymentAmount: amount } });
    await buyerApi.post('/api/checkout/xenith/callback', {
      data: body,
      headers: { 'content-type': 'application/json', 'x-xenith-signature': signXenithWebhook(body, ts), 'x-xenith-timestamp': ts },
    });

    // Drop-off fails with 409 when rate only supports pickup
    const badDropOff = await sellerApi.post(`/api/checkout/order/${orderId}/shipment`, {
      data: { shippingMethod: 'biteship', collectionMethod: 'drop_off' },
    });
    expect(badDropOff.status()).toBe(409);

    // Biteship pickup succeeds
    const shipRes = await sellerApi.post(`/api/checkout/order/${orderId}/shipment`, {
      data: { shippingMethod: 'biteship', collectionMethod: 'pickup' },
    });
    expect(shipRes.ok(), `biteship ship failed: ${await shipRes.text()}`).toBeTruthy();

    // Biteship webhooks: picked -> dispatched_at set; delivered -> delivered_at set
    const bsOrderId = queryD1<{ biteship_order_id: string }>(`SELECT biteship_order_id FROM checkout_orders WHERE id='${orderId}'`)[0]!.biteship_order_id;
    const whHeaders = { 'x-vivreplay-webhook-secret': BITESHIP_WEBHOOK_SECRET };
    const pickedRes = await sellerApi.post('/api/shipping/biteship/webhook', {
      data: { event: 'order.status', status: 'picked', order_id: bsOrderId },
      headers: whHeaders,
    });
    expect(pickedRes.ok()).toBeTruthy();
    expect(queryD1<{ dispatched_at: string | null }>(`SELECT dispatched_at FROM checkout_orders WHERE id='${orderId}'`)[0]?.dispatched_at).toBeTruthy();

    const deliveredRes = await sellerApi.post('/api/shipping/biteship/webhook', {
      data: { event: 'order.status', status: 'delivered', order_id: bsOrderId },
      headers: whHeaders,
    });
    expect(deliveredRes.ok()).toBeTruthy();
    expect(queryD1<{ delivered_at: string | null }>(`SELECT delivered_at FROM checkout_orders WHERE id='${orderId}'`)[0]?.delivered_at).toBeTruthy();

    // Buyer opens dispute with JPEG + MP4 via FormData
    const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const mp4Bytes = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
    const form = new FormData();
    form.append('reason', 'Card arrived bent in the corner during delivery.');
    form.append('requestedResolution', 'REFUND');
    form.append('affectedItems', '[{"index":0,"quantity":1}]');
    form.append('evidence', new Blob([jpegBytes], { type: 'image/jpeg' }), 'photo.jpg');
    form.append('evidence', new Blob([mp4Bytes], { type: 'video/mp4' }), 'unbox.mp4');
    const buyerCookies = (await buyerApi.storageState()).cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const dispFetch = await fetch(`${BASE_URL}/api/checkout/order/${orderId}/dispute`, {
      method: 'POST',
      headers: { origin: BASE_URL, cookie: buyerCookies },
      body: form,
    });
    const dispText = await dispFetch.text();
    expect(dispFetch.status, `dispute open failed: ${dispText}`).toBe(201);
    const { id: disputeId } = JSON.parse(dispText) as { id: string };

    // Seller responds -> UNDER_REVIEW
    const respRes = await sellerApi.patch(`/api/checkout/order/${orderId}/dispute`, {
      data: { sellerResponse: 'Sorry about the transit damage, approving full refund.' },
    });
    expect(respRes.ok()).toBeTruthy();
    expect(queryD1<{ status: string }>(`SELECT status FROM market_disputes WHERE id='${disputeId}'`)[0]?.status).toBe('UNDER_REVIEW');

    // Admin resolves FULL_REFUND
    const resolveRes = await adminApi.patch('/api/admin/market-disputes', {
      data: { id: disputeId, decision: 'FULL_REFUND', decisionNote: 'Verified damage in unboxing video.', refundReference: 'REF-123' },
    });
    expect(resolveRes.ok(), `admin resolve failed: ${await resolveRes.text()}`).toBeTruthy();
    const refundedOrder = queryD1<{ status: string; seller_net_amount: number }>(`SELECT status, seller_net_amount FROM checkout_orders WHERE id='${orderId}'`)[0];
    expect(refundedOrder?.status).toBe('REFUNDED');
    expect(refundedOrder?.seller_net_amount).toBe(0);
  });

  test('WTA auction -> bid -> min bid error -> force-end -> winner checkout -> buy-now', async () => {
    const printingId = crypto.randomUUID();
    const vaultRes = await sellerApi.post('/api/collection', {
      data: {
        printingId,
        quantity: 2,
        condition: 'NM',
        type: 'RAW',
        provider: null,
        grade: null,
        certification: null,
        visibility: 'public',
        acquisitionAmount: 50000,
        currency: 'IDR',
        catalogCard: {
          code: 'OP05-119',
          name: 'Monkey.D.Luffy',
          color: 'Purple',
          type: 'Character',
          cost: 10,
          power: 12000,
          effect: 'Rush',
          language: 'EN',
          setCode: 'OP05',
          printingCode: 'OP05-119',
          rarity: 'SEC',
          variant: 'Standard',
          gameSlug: 'one-piece',
        },
      },
    });
    expect(vaultRes.ok()).toBeTruthy();
    const { id: instanceId } = (await vaultRes.json()) as { id: string };

    // Auction 1: Rolling 24h -> bid -> min-bid fail -> force-end -> winner checkout
    const wtaRes = await sellerApi.post('/api/listings', {
      data: {
        instanceId,
        title: 'OP05-119 Auction E2E',
        amount: 50000,
        currency: 'IDR',
        quantity: 1,
        city: 'Jakarta Pusat',
        type: 'WTA',
        items: [{ instanceId, printingId, quantity: 1, unitAmount: 50000, condition: 'NM' }],
        auction: { startingBid: 50000, minIncrement: 10000, durationMode: 'ROLLING_24H' },
      },
    });
    expect(wtaRes.ok(), `create WTA failed: ${await wtaRes.text()}`).toBeTruthy();
    const { id: wtaId } = (await wtaRes.json()) as { id: string };

    const bid1 = await buyerApi.post(`/api/auctions/${wtaId}/bid`, { data: { amount: 50000 } });
    expect(bid1.ok(), `bid1 failed: ${await bid1.text()}`).toBeTruthy();

    // Current highest bidder cannot outbid themselves (409)
    const selfOutbid = await buyerApi.post(`/api/auctions/${wtaId}/bid`, { data: { amount: 60000 } });
    expect(selfOutbid.status()).toBe(409);

    // Second buyer bids below minimum -> error (400)
    const lowBid = await secondBuyerApi.post(`/api/auctions/${wtaId}/bid`, { data: { amount: 55000 } });
    expect(lowBid.status()).toBe(400);
    expect((await lowBid.json()).error).toContain('Minimum bid is');

    // Force-end auction -> GET triggers finalizeAuction -> winner checks out
    runD1Sql(`UPDATE market_auctions SET ends_at = '2020-01-01T00:00:00.000Z' WHERE listing_id = '${wtaId}'`);
    const aucGet = await buyerApi.get(`/api/auctions/${wtaId}`);
    expect(aucGet.ok(), `auction GET failed: ${await aucGet.text()}`).toBeTruthy();
    expect(queryD1<{ status: string }>(`SELECT status FROM listings WHERE id='${wtaId}'`)[0]?.status).toBe('RESERVED');

    const wtaCo = await buyerApi.post('/api/checkout/market', {
      data: {
        listingId: wtaId,
        items: [{ printingId, quantity: 1 }],
        paymentMethod: 'qris',
        paymentChannel: 'QRIS',
        courierName: 'J&T',
        courierServiceName: 'EZ',
        courierCode: 'jnt',
        courierServiceCode: 'ez',
        courierType: 'ez',
      },
    });
    expect(wtaCo.ok(), `winner checkout failed: ${await wtaCo.text()}`).toBeTruthy();

    // Auction 2: Buy-now
    const wta2Res = await sellerApi.post('/api/listings', {
      data: {
        instanceId,
        title: 'OP05-119 Buy Now E2E',
        amount: 50000,
        currency: 'IDR',
        quantity: 1,
        city: 'Jakarta Pusat',
        type: 'WTA',
        items: [{ instanceId, printingId, quantity: 1, unitAmount: 50000, condition: 'NM' }],
        auction: { startingBid: 50000, buyNowPrice: 150000, minIncrement: 10000, durationMode: 'FIXED' },
      },
    });
    expect(wta2Res.ok()).toBeTruthy();
    const { id: wta2Id } = (await wta2Res.json()) as { id: string };
    const bnRes = await buyerApi.post(`/api/auctions/${wta2Id}/buy-now`, { data: {} });
    expect(bnRes.ok(), `buy-now failed: ${await bnRes.text()}`).toBeTruthy();
    expect(queryD1<{ status: string }>(`SELECT status FROM market_auctions WHERE listing_id='${wta2Id}'`)[0]?.status).toBe('ENDED');
  });

  test('WTB sealed listing -> seller SELL offer -> accept -> checkout -> cron expiry/auto-complete', async () => {
    // Seed sealed product if needed via WTB listing
    const wtbRes = await buyerApi.post('/api/listings', {
      data: {
        type: 'WTB',
        productType: 'SEALED',
        productId: 'sealed:asia:EB01:BOOSTER_PACK',
        quantity: 1,
        unitAmount: 100000,
        currency: 'IDR',
        title: 'WTB EB01 Booster Pack',
        condition: 'SEALED',
        city: 'Jakarta Pusat',
      },
    });
    expect(wtbRes.ok(), `WTB create failed: ${await wtbRes.text()}`).toBeTruthy();
    const { id: wtbId } = (await wtbRes.json()) as { id: string };

    const sellerCookies = (await sellerApi.storageState()).cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const photoForm = new FormData();
    photoForm.append('photo', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00])], { type: 'image/jpeg' }), 'sealed.jpg');
    const photoUpload = await fetch(`${BASE_URL}/api/market/product-photos`, {
      method: 'POST',
      headers: { origin: BASE_URL, cookie: sellerCookies },
      body: photoForm,
    });
    expect(photoUpload.status, `photo upload failed`).toBe(201);
    const { id: uploadedPhotoId } = (await photoUpload.json()) as { id: string };

    const sellOffer = await sellerApi.post(`/api/listings/${wtbId}/offers`, {
      data: {
        type: 'SELL',
        amount: 100000,
        currency: 'IDR',
        items: [
          {
            printingId: 'sealed:asia:EB01:BOOSTER_PACK',
            sealedProductId: 'sealed:asia:EB01:BOOSTER_PACK',
            productType: 'SEALED',
            quantity: 1,
            unitAmount: 100000,
            condition: 'SEALED',
            photoIds: [uploadedPhotoId],
            parcel: { weight: 200, length: 20, width: 15, height: 5 },
          },
        ],
      },
    });
    expect(sellOffer.ok(), `WTB sell offer failed: ${await sellOffer.text()}`).toBeTruthy();
    const { id: wtbOfferId } = (await sellOffer.json()) as { id: string };

    const acceptWtb = await buyerApi.post(`/api/listings/offers/${wtbOfferId}/respond`, { data: { action: 'accept' } });
    expect(acceptWtb.ok()).toBeTruthy();

    const wtbCo = await buyerApi.post('/api/checkout/market', {
      data: {
        listingId: wtbId,
        offerId: wtbOfferId,
        items: [{ printingId: 'sealed:asia:EB01:BOOSTER_PACK', sealedProductId: 'sealed:asia:EB01:BOOSTER_PACK', quantity: 1 }],
        paymentMethod: 'qris',
        paymentChannel: 'QRIS',
        courierName: 'J&T',
        courierServiceName: 'EZ',
        courierCode: 'jnt',
        courierServiceCode: 'ez',
        courierType: 'ez',
      },
    });
    expect(wtbCo.ok(), `WTB checkout failed: ${await wtbCo.text()}`).toBeTruthy();
    const { id: wtbOrderId } = (await wtbCo.json()) as { id: string };

    // Cancel unpaid order (no payment_id) -> CANCELLED
    const cancelRes = await buyerApi.post(`/api/checkout/order/${wtbOrderId}/cancel`);
    expect(cancelRes.ok(), `cancel failed: ${await cancelRes.text()}`).toBeTruthy();
    expect(queryD1<{ status: string }>(`SELECT status FROM checkout_orders WHERE id='${wtbOrderId}'`)[0]?.status).toBe('CANCELLED');

    // Cron expiry check: re-mark PENDING_PAYMENT with past expires_at -> cron sets EXPIRED
    runD1Sql(`UPDATE checkout_orders SET status='PENDING_PAYMENT', expires_at=datetime('now','-1 minute') WHERE id='${wtbOrderId}'`);
    const cronRes = await sellerApi.post('/api/cron/market-orders', {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    });
    expect(cronRes.ok(), `cron failed: ${await cronRes.text()}`).toBeTruthy();
    expect(queryD1<{ status: string }>(`SELECT status FROM checkout_orders WHERE id='${wtbOrderId}'`)[0]?.status).toBe('EXPIRED');
  });

  test('Shipping edge cases (40001001 retry, rebook after courier_not_found, 48h cron) & Pro FIXED anti-snipe', async () => {
    // 1. Biteship 40001001 retry without area_id + jntcargo mandatory insurance
    const printingId = crypto.randomUUID();
    const vaultRes = await sellerApi.post('/api/collection', {
      data: {
        printingId,
        quantity: 2,
        condition: 'NM',
        type: 'RAW',
        provider: null,
        grade: null,
        certification: null,
        visibility: 'public',
        acquisitionAmount: 50000,
        currency: 'IDR',
        catalogCard: {
          code: 'OP09-003',
          name: 'Nami',
          color: 'Yellow',
          type: 'Character',
          cost: 3,
          power: 5000,
          effect: 'Blocker',
          language: 'EN',
          setCode: 'OP09',
          printingCode: 'OP09-003',
          rarity: 'SR',
          variant: 'Standard',
          gameSlug: 'one-piece',
        },
      },
    });
    expect(vaultRes.ok()).toBeTruthy();
    const { id: instanceId } = (await vaultRes.json()) as { id: string };

    const listRes = await sellerApi.post('/api/listings', {
      data: {
        instanceId,
        title: 'OP09-003 Nami Edge Cases',
        amount: 100000,
        currency: 'IDR',
        quantity: 1,
        city: 'Jakarta Pusat',
        type: 'WTS',
        items: [{ instanceId, printingId, quantity: 1, unitAmount: 100000, condition: 'NM' }],
      },
    });
    expect(listRes.ok()).toBeTruthy();
    const { id: listingId } = (await listRes.json()) as { id: string };

    // Set origin area_id to RETRY_AREA so first Biteship /rates/couriers returns 40001001, triggering retry without area_id
    runD1Sql(`UPDATE seller_shipping_origins SET area_id = 'RETRY_AREA' WHERE owner_id = '${sellerProfileId}'`);
    const quoteRes = await buyerApi.post('/api/shipping/quotes', {
      data: { listingId, items: [{ printingId, quantity: 1 }] },
    });
    expect(quoteRes.ok(), `quotes retry failed: ${await quoteRes.text()}`).toBeTruthy();
    const quotes = (await quoteRes.json()) as { pricing?: Array<{ courier_code: string; insuranceFee?: number; insuranceMandatory?: boolean }> };
    expect(quotes.pricing?.some((p) => p.courier_code === 'jnt' && p.insuranceFee === 5000 && p.insuranceMandatory === false)).toBeTruthy();
    runD1Sql(`UPDATE seller_shipping_origins SET area_id = NULL WHERE owner_id = '${sellerProfileId}'`);

    // Direct checkout -> PAID -> Biteship ship -> courier_not_found -> rebook (shippingAttempts grows)
    const coRes = await buyerApi.post('/api/checkout/market', {
      data: {
        listingId,
        items: [{ printingId, quantity: 1 }],
        paymentMethod: 'qris',
        paymentChannel: 'QRIS',
        courierName: 'J&T',
        courierServiceName: 'EZ',
        courierCode: 'jnt',
        courierServiceCode: 'ez',
        courierType: 'ez',
      },
    });
    expect(coRes.ok()).toBeTruthy();
    const { id: orderId, total: amount } = (await coRes.json()) as { id: string; total: number };
    await buyerApi.post(`/api/checkout/order/${orderId}/instrument`, { data: { paymentMethod: 'qris', paymentChannel: 'QRIS' } });
    const payinId = queryD1<{ payment_id: string }>(`SELECT payment_id FROM checkout_orders WHERE id='${orderId}'`)[0]!.payment_id;
    const ts = new Date().toISOString();
    const body = JSON.stringify({ data: { id: payinId, referenceCode: orderId, status: 'SUCCESS', paymentAmount: amount } });
    await buyerApi.post('/api/checkout/xenith/callback', {
      data: body,
      headers: { 'content-type': 'application/json', 'x-xenith-signature': signXenithWebhook(body, ts), 'x-xenith-timestamp': ts },
    });

    const ship1 = await sellerApi.post(`/api/checkout/order/${orderId}/shipment`, {
      data: { shippingMethod: 'biteship', collectionMethod: 'pickup' },
    });
    expect(ship1.ok()).toBeTruthy();

    // courier_not_found webhook reverts SHIPPED -> PAID
    const bsOrderId5 = queryD1<{ biteship_order_id: string }>(`SELECT biteship_order_id FROM checkout_orders WHERE id='${orderId}'`)[0]!.biteship_order_id;
    const cnfRes = await sellerApi.post('/api/shipping/biteship/webhook', {
      data: { event: 'order.status', status: 'courier_not_found', order_id: bsOrderId5 },
      headers: { 'x-vivreplay-webhook-secret': BITESHIP_WEBHOOK_SECRET },
    });
    expect(cnfRes.ok()).toBeTruthy();
    expect(queryD1<{ status: string }>(`SELECT status FROM checkout_orders WHERE id='${orderId}'`)[0]?.status).toBe('PAID');

    // Seller rebooks -> SHIPPED + shippingAttempts grows
    const ship2 = await sellerApi.post(`/api/checkout/order/${orderId}/shipment`, {
      data: { shippingMethod: 'biteship', collectionMethod: 'pickup' },
    });
    expect(ship2.ok(), `rebook failed: ${await ship2.text()}`).toBeTruthy();
    const detailsAfterRebook = JSON.parse(queryD1<{ details: string }>(`SELECT details FROM checkout_orders WHERE id='${orderId}'`)[0]!.details) as { shippingAttempts?: unknown[] };
    expect((detailsAfterRebook.shippingAttempts ?? []).length).toBeGreaterThanOrEqual(1);

    // Cron 48h auto-complete: newer than 48h stays SHIPPED; older than 48h auto-completes to RECEIVED
    runD1Sql(`UPDATE checkout_orders SET delivered_at = datetime('now', '-2 hours') WHERE id = '${orderId}'`);
    await sellerApi.post('/api/cron/market-orders', { headers: { authorization: `Bearer ${CRON_SECRET}` } });
    expect(queryD1<{ status: string }>(`SELECT status FROM checkout_orders WHERE id='${orderId}'`)[0]?.status).toBe('SHIPPED');

    runD1Sql(`UPDATE checkout_orders SET delivered_at = datetime('now', '-49 hours') WHERE id = '${orderId}'`);
    await sellerApi.post('/api/cron/market-orders', { headers: { authorization: `Bearer ${CRON_SECRET}` } });
    expect(queryD1<{ status: string }>(`SELECT status FROM checkout_orders WHERE id='${orderId}'`)[0]?.status).toBe('RECEIVED');

    // 2. Pro seller FIXED auction anti-snipe: bid in last 60s extends ends_at by 2 min
    runD1Sql(`UPDATE profiles SET tier = 'pro' WHERE id = '${sellerProfileId}'`);
    const snipeWta = await sellerApi.post('/api/listings', {
      data: {
        instanceId,
        title: 'OP09-003 Anti-Snipe WTA',
        amount: 50000,
        currency: 'IDR',
        quantity: 1,
        city: 'Jakarta Pusat',
        type: 'WTA',
        items: [{ instanceId, printingId, quantity: 1, unitAmount: 50000, condition: 'NM' }],
        auction: { startingBid: 50000, minIncrement: 10000, durationMode: 'FIXED' },
      },
    });
    expect(snipeWta.ok(), `snipe WTA create failed: ${await snipeWta.text()}`).toBeTruthy();
    const { id: snipeWtaId } = (await snipeWta.json()) as { id: string };

    const nearEndIso = new Date(Date.now() + 30_000).toISOString();
    runD1Sql(`UPDATE market_auctions SET ends_at = '${nearEndIso}' WHERE listing_id = '${snipeWtaId}'`);
    const snipeBid = await buyerApi.post(`/api/auctions/${snipeWtaId}/bid`, { data: { amount: 50000 } });
    expect(snipeBid.ok(), `snipe bid failed: ${await snipeBid.text()}`).toBeTruthy();
    const extendedEndsAt = queryD1<{ ends_at: string }>(`SELECT ends_at FROM market_auctions WHERE listing_id='${snipeWtaId}'`)[0]!.ends_at;
    expect(Date.parse(extendedEndsAt)).toBeGreaterThan(Date.now() + 60_000);
  });
});
