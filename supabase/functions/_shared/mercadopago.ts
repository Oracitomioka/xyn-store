export function normalizePaymentId(value: string): string {
  const normalized = value.trim().toLowerCase();
  return /^\d+$/.test(normalized)
    ? normalized.replace(/^0+(?=\d)/, "")
    : normalized;
}

function decodeHex(value: string): Uint8Array | null {
  if (!/^(?:[0-9a-f]{2})+$/i.test(value)) return null;
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  let difference = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return difference === 0;
}

export async function verifyMercadoPagoSignature(
  paymentId: string,
  requestId: string | null,
  signatureHeader: string | null,
  secret: string,
): Promise<boolean> {
  if (!requestId || !signatureHeader || !secret) return false;

  const signature = new Map<string, string>();
  for (const part of signatureHeader.split(",")) {
    const separator = part.indexOf("=");
    if (separator >= 0) {
      signature.set(
        part.slice(0, separator).trim(),
        part.slice(separator + 1).trim(),
      );
    }
  }
  const timestamp = signature.get("ts");
  const receivedHex = signature.get("v1");
  if (!timestamp || !receivedHex) return false;

  const received = decodeHex(receivedHex);
  if (!received) return false;
  const manifest = `id:${
    normalizePaymentId(paymentId)
  };request-id:${requestId};ts:${timestamp};`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const expected = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(manifest)),
  );
  return constantTimeEqual(expected, received);
}

export function amountToCents(amount: unknown): number | null {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
    return null;
  }
  const cents = amount * 100;
  const roundedCents = Math.round(cents);
  if (
    !Number.isSafeInteger(roundedCents) || Math.abs(cents - roundedCents) > 1e-6
  ) return null;
  return roundedCents;
}
