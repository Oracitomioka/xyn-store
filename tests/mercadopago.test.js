import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import {
  amountToCents,
  normalizePaymentId,
  verifyMercadoPagoSignature,
} from "../supabase/functions/_shared/mercadopago.ts";

const secret = "local-test-webhook-secret";

function sign(paymentId, requestId, timestamp) {
  const manifest = `id:${normalizePaymentId(paymentId)};request-id:${requestId};ts:${timestamp};`;
  return createHmac("sha256", secret).update(manifest).digest("hex");
}

test("validates the Mercado Pago manifest and tolerates header field order", async () => {
  const paymentId = "00012345";
  const requestId = "request-abc";
  const timestamp = "1700000000000";
  const signature = sign(paymentId, requestId, timestamp);

  assert.equal(
    await verifyMercadoPagoSignature(
      paymentId,
      requestId,
      `v1=${signature},ts=${timestamp}`,
      secret,
    ),
    true,
  );
});

test("rejects a tampered payment id, request id, signature and missing headers", async () => {
  const paymentId = "12345";
  const requestId = "request-abc";
  const timestamp = "1700000000000";
  const signature = sign(paymentId, requestId, timestamp);

  assert.equal(await verifyMercadoPagoSignature("12346", requestId, `ts=${timestamp},v1=${signature}`, secret), false);
  assert.equal(await verifyMercadoPagoSignature(paymentId, "request-other", `ts=${timestamp},v1=${signature}`, secret), false);
  assert.equal(await verifyMercadoPagoSignature(paymentId, requestId, `ts=${timestamp},v1=${"00".repeat(32)}`, secret), false);
  assert.equal(await verifyMercadoPagoSignature(paymentId, null, `ts=${timestamp},v1=${signature}`, secret), false);
  assert.equal(await verifyMercadoPagoSignature(paymentId, requestId, "malformed", secret), false);
});

test("normalizes IDs and accepts only positive, exact cent amounts", () => {
  assert.equal(normalizePaymentId(" 00042 "), "42");
  assert.equal(normalizePaymentId("AbC"), "abc");
  assert.equal(amountToCents(19.9), 1990);
  assert.equal(amountToCents(19.999), null);
  assert.equal(amountToCents(0), null);
  assert.equal(amountToCents(Number.NaN), null);
  assert.equal(amountToCents(Number.MAX_VALUE), null);
});
