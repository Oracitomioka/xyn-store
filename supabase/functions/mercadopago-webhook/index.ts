import {
  createServiceClient,
  errorResponse,
  HttpError,
  jsonResponse,
  preflight,
} from "../_shared/http.ts";
import {
  amountToCents,
  normalizePaymentId,
  verifyMercadoPagoSignature,
} from "../_shared/mercadopago.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

Deno.serve(async (request) => {
  const options = preflight(request);
  if (options) return options;
  if (request.method !== "POST") {
    return jsonResponse({ error: "Método não permitido." }, 405);
  }

  try {
    const webhookSecret = Deno.env.get("MERCADOPAGO_WEBHOOK_SECRET");
    if (!webhookSecret) {
      throw new HttpError(503, "Webhook ainda não está configurado.");
    }

    let body: Record<string, unknown>;
    try {
      const parsed = await request.json();
      if (!isRecord(parsed)) throw new SyntaxError("invalid webhook body");
      body = parsed;
    } catch {
      throw new HttpError(400, "Notificação inválida.");
    }

    const url = new URL(request.url);
    const queryPaymentId = url.searchParams.get("data.id");
    const bodyData = isRecord(body.data) ? body.data : null;
    const bodyPaymentId =
      typeof bodyData?.id === "string" || typeof bodyData?.id === "number"
        ? String(bodyData.id)
        : null;
    const paymentId = queryPaymentId ?? bodyPaymentId;
    if (
      !paymentId || !/^\d{1,32}$/.test(paymentId) ||
      (queryPaymentId && bodyPaymentId &&
        normalizePaymentId(queryPaymentId) !==
          normalizePaymentId(bodyPaymentId))
    ) {
      throw new HttpError(
        400,
        "Notificação sem identificador de pagamento válido.",
      );
    }

    const signatureIsValid = await verifyMercadoPagoSignature(
      paymentId,
      request.headers.get("x-request-id"),
      request.headers.get("x-signature"),
      webhookSecret,
    );
    if (!signatureIsValid) {
      throw new HttpError(401, "Assinatura da notificação inválida.");
    }

    const accessToken = Deno.env.get("MERCADOPAGO_ACCESS_TOKEN");
    if (!accessToken) {
      throw new HttpError(
        503,
        "Verificação de pagamentos ainda não está configurada.",
      );
    }

    const providerResponse = await fetch(
      `https://api.mercadopago.com/v1/payments/${
        encodeURIComponent(paymentId)
      }`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
    if (!providerResponse.ok) {
      console.error(
        "Mercado Pago payment lookup failed",
        providerResponse.status,
      );
      throw new HttpError(
        502,
        "Não foi possível verificar o pagamento com o provedor.",
      );
    }

    const payment = await providerResponse.json();
    const orderId = typeof payment.external_reference === "string"
      ? payment.external_reference
      : "";
    const amountCents = amountToCents(payment.transaction_amount);
    const returnedPaymentId = String(payment.id ?? "");
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
        .test(orderId) ||
      normalizePaymentId(returnedPaymentId) !== normalizePaymentId(paymentId) ||
      amountCents === null || payment.currency_id !== "BRL" ||
      payment.payment_method_id !== "pix" ||
      typeof payment.status !== "string"
    ) {
      throw new HttpError(
        400,
        "Pagamento não corresponde a um pedido PIX válido.",
      );
    }

    const serviceClient = createServiceClient();
    const { data: order, error: orderError } = await serviceClient
      .from("orders")
      .select("id, user_id, total_cents, mp_payment_id")
      .eq("id", orderId)
      .maybeSingle();
    if (orderError) {
      console.error(
        "Mercado Pago webhook order lookup failed",
        orderError.code,
      );
      throw new HttpError(
        503,
        "Não foi possível vincular o pagamento ao pedido.",
      );
    }
    if (!order) return jsonResponse({ received: true });

    if (
      normalizePaymentId(String(order.mp_payment_id ?? "")) !==
        normalizePaymentId(paymentId) ||
      Number(order.total_cents) !== amountCents
    ) {
      console.error(
        "Mercado Pago webhook payment does not match stored order",
        order.id,
      );
      throw new HttpError(
        409,
        "O pagamento ainda não corresponde ao pedido armazenado.",
      );
    }

    const { error: processError } = await serviceClient.rpc(
      "process_pix_payment_event",
      {
        p_order_id: order.id,
        p_payment_id: String(order.mp_payment_id),
        p_total_cents: amountCents,
        p_currency: payment.currency_id,
        p_payment_status: payment.status,
      },
    );
    if (processError) {
      console.error(
        "Mercado Pago webhook order processing failed",
        processError.code,
      );
      throw new HttpError(503, "Não foi possível atualizar o pedido.");
    }

    return jsonResponse({ received: true });
  } catch (error) {
    return errorResponse(error, "mercadopago-webhook");
  }
});
