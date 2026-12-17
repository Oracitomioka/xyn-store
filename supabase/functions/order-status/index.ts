import {
  createServiceClient,
  errorResponse,
  getAuthenticatedUser,
  HttpError,
  jsonResponse,
  preflight,
} from "../_shared/http.ts";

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
    const body = parsedBody as { order_id?: unknown };
    if (!isUuid(body.order_id)) throw new HttpError(400, "Pedido inválido.");
    const { user } = await getAuthenticatedUser(request);
    const serviceClient = createServiceClient();
    const { data: order, error } = await serviceClient
      .from("orders")
      .select(
        "id, status, total_cents, currency, created_at, paid_at, order_items(product_name, quantity, unit_price_cents)",
      )
      .eq("id", body.order_id)
      .eq("user_id", user.id)
      .maybeSingle();

    if (error) {
      console.error("order-status lookup failed", error.code);
      throw new HttpError(500, "Não foi possível consultar o pedido.");
    }
    if (!order) throw new HttpError(404, "Pedido não encontrado.");

    return jsonResponse({ order });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return jsonResponse({ error: "Requisição inválida." }, 400);
    }
    return errorResponse(error, "order-status");
  }
});
