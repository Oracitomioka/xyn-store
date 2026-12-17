import {
  createServiceClient,
  errorResponse,
  getAuthenticatedUser,
  HttpError,
  jsonResponse,
  preflight,
} from "../_shared/http.ts";

type CreatePaymentRequest = {
  product_id?: unknown;
  quantity?: unknown;
  request_key?: unknown;
};

function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      .test(value);
}

Deno.serve(async (request) => {
  const options = preflight(request);
  if (options) return options;
  if (request.method !== "POST") {
    return jsonResponse({ error: "Método não permitido." }, 405);
  }

  try {
    const parsedBody: unknown = await request.json();
    if (typeof parsedBody !== "object" || parsedBody === null) {
      throw new HttpError(400, "Requisição inválida.");
    }
    const body = parsedBody as CreatePaymentRequest;
    const quantity = Number(body.quantity);
    if (
      !isUuid(body.product_id) || !isUuid(body.request_key) ||
      !Number.isInteger(quantity) || quantity < 1 || quantity > 10
    ) {
      throw new HttpError(
        400,
        "Produto, quantidade ou chave do pedido inválidos.",
      );
    }

    const { client, user } = await getAuthenticatedUser(request);
    if (!user.email || !user.email_confirmed_at) {
      throw new HttpError(
        403,
        "Confirme seu e-mail antes de iniciar um pagamento.",
      );
    }

    const { data: orderRows, error: orderError } = await client.rpc(
      "create_store_order",
      {
        p_product_id: body.product_id,
        p_quantity: quantity,
        p_request_key: body.request_key,
      },
    );
    if (orderError || !Array.isArray(orderRows) || !orderRows[0]) {
      console.error(
        "create-pix-payment order creation failed",
        orderError?.code ?? "invalid RPC response",
      );
      throw new HttpError(
        400,
        "Não foi possível criar o pedido. Confira se o produto ainda está disponível.",
      );
    }

    const orderId = orderRows[0].order_id as string;
    const totalCents = Number(orderRows[0].total_cents);
    if (!Number.isSafeInteger(totalCents) || totalCents <= 0) {
      throw new HttpError(500, "Não foi possível calcular o valor do pedido.");
    }

    const { data: orderItem, error: itemError } = await client
      .from("order_items")
      .select("product_name, quantity")
      .eq("order_id", orderId)
      .single();
    if (itemError || !orderItem) {
      console.error(
        "create-pix-payment order item lookup failed",
        itemError?.code ?? "missing item",
      );
      throw new HttpError(500, "Não foi possível preparar o pagamento.");
    }

    const accessToken = Deno.env.get("MERCADOPAGO_ACCESS_TOKEN");
    if (!accessToken) {
      throw new HttpError(503, "Pagamentos ainda não estão configurados.");
    }
    const serviceClient = createServiceClient();

    const notificationUrl = `${
      Deno.env.get("SUPABASE_URL")
    }/functions/v1/mercadopago-webhook`;
    const providerResponse = await fetch(
      "https://api.mercadopago.com/v1/payments",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          "X-Idempotency-Key": orderId,
        },
        body: JSON.stringify({
          transaction_amount: Number((totalCents / 100).toFixed(2)),
          description: `${orderItem.product_name} x${orderItem.quantity}`,
          payment_method_id: "pix",
          external_reference: orderId,
          notification_url: notificationUrl,
          payer: { email: user.email },
        }),
      },
    );

    if (!providerResponse.ok) {
      console.error(
        "Mercado Pago payment creation failed",
        providerResponse.status,
      );
      throw new HttpError(
        502,
        "O Mercado Pago não conseguiu iniciar o PIX. Tente novamente.",
      );
    }

    const payment = await providerResponse.json();
    const paymentId = String(payment.id ?? "");
    const qrCode = payment.point_of_interaction?.transaction_data?.qr_code;
    const qrCodeBase64 = payment.point_of_interaction?.transaction_data
      ?.qr_code_base64;
    if (
      !paymentId || typeof qrCode !== "string" ||
      typeof qrCodeBase64 !== "string"
    ) {
      console.error("Mercado Pago returned an incomplete PIX response");
      throw new HttpError(
        502,
        "O Mercado Pago não retornou os dados do PIX. Tente novamente.",
      );
    }

    const { data: storedOrder, error: storeError } = await serviceClient
      .from("orders")
      .select("mp_payment_id")
      .eq("id", orderId)
      .eq("user_id", user.id)
      .single();
    if (
      storeError ||
      (storedOrder.mp_payment_id && storedOrder.mp_payment_id !== paymentId)
    ) {
      console.error(
        "create-pix-payment could not bind provider payment to order",
        storeError?.code ?? "payment mismatch",
      );
      throw new HttpError(
        503,
        "O pagamento foi criado, mas ainda não foi vinculado ao pedido. Tente novamente.",
      );
    }

    if (!storedOrder.mp_payment_id) {
      const { error: updateError } = await serviceClient
        .from("orders")
        .update({ mp_payment_id: paymentId })
        .eq("id", orderId)
        .eq("user_id", user.id)
        .is("mp_payment_id", null);
      if (updateError) {
        console.error(
          "create-pix-payment could not save provider payment id",
          updateError.code,
        );
        throw new HttpError(
          503,
          "O pagamento foi criado, mas ainda não foi vinculado ao pedido. Tente novamente.",
        );
      }
    }

    return jsonResponse({
      order_id: orderId,
      amount_cents: totalCents,
      qr_code: qrCode,
      qr_code_base64: qrCodeBase64,
      expires_at: payment.date_of_expiration ?? null,
    });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return jsonResponse({ error: "Requisição inválida." }, 400);
    }
    return errorResponse(error, "create-pix-payment");
  }
});
