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
    const body = parsedBody as { entitlement_id?: unknown };
    if (!isUuid(body.entitlement_id)) {
      throw new HttpError(400, "Licença inválida.");
    }
    const { user } = await getAuthenticatedUser(request);
    const serviceClient = createServiceClient();
    const { data: entitlement, error } = await serviceClient
      .from("entitlements")
      .select("id, order_item:order_items(asset_path)")
      .eq("id", body.entitlement_id)
      .eq("user_id", user.id)
      .is("revoked_at", null)
      .maybeSingle();

    if (error) {
      console.error("download-entitlement lookup failed", error.code);
      throw new HttpError(500, "Não foi possível verificar a licença.");
    }
    if (!entitlement) throw new HttpError(404, "Licença ativa não encontrada.");

    const orderItem = Array.isArray(entitlement.order_item)
      ? entitlement.order_item[0]
      : entitlement.order_item;
    if (!orderItem?.asset_path) {
      throw new HttpError(
        404,
        "Este produto não possui um arquivo de download.",
      );
    }

    const { data, error: signedUrlError } = await serviceClient.storage
      .from("product-files")
      .createSignedUrl(orderItem.asset_path, 60, { download: true });
    if (signedUrlError || !data?.signedUrl) {
      console.error(
        "download-entitlement signed URL creation failed",
        signedUrlError?.name ?? "missing URL",
      );
      throw new HttpError(500, "Não foi possível preparar o download.");
    }

    return jsonResponse({ url: data.signedUrl, expires_in: 60 });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return jsonResponse({ error: "Requisição inválida." }, 400);
    }
    return errorResponse(error, "download-entitlement");
  }
});
