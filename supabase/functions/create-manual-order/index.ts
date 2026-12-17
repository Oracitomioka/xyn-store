import {
  errorResponse,
  getAuthenticatedUser,
  HttpError,
  jsonResponse,
  preflight,
} from "../_shared/http.ts";

type CreateOrderRequest = {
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
    const body = parsedBody as CreateOrderRequest;
    const quantity = Number(body.quantity);
    if (
      !isUuid(body.product_id) || !isUuid(body.request_key) ||
      !Number.isInteger(quantity) || quantity < 1 || quantity > 10
    ) {
      throw new HttpError(400, "Produto, quantidade ou pedido inválidos.");
    }

    const { client, user } = await getAuthenticatedUser(request);
    if (!user.email || !user.email_confirmed_at) {
      throw new HttpError(
        403,
        "Confirme seu e-mail antes de criar um pedido.",
      );
    }

    const { data: rows, error } = await client.rpc("create_store_order", {
      p_product_id: body.product_id,
      p_quantity: quantity,
      p_request_key: body.request_key,
    });
    if (error || !Array.isArray(rows) || !rows[0]) {
      console.error(
        "create-manual-order failed",
        error?.code ?? "invalid RPC response",
      );
      throw new HttpError(
        400,
        "Não foi possível criar o pedido. Confira se o produto ainda está disponível.",
      );
    }

    const amountCents = Number(rows[0].total_cents);
    if (
      !isUuid(rows[0].order_id) || !Number.isSafeInteger(amountCents) ||
      amountCents <= 0
    ) {
      throw new HttpError(500, "O servidor retornou um pedido inválido.");
    }

    return jsonResponse({
      order_id: rows[0].order_id,
      amount_cents: amountCents,
      status: rows[0].status ?? "pending",
    });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return jsonResponse({ error: "Requisição inválida." }, 400);
    }
    return errorResponse(error, "create-manual-order");
  }
});
