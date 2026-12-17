import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.1";

const elements = {
  home: document.getElementById("homeView"),
  benefits: document.getElementById("benefits"),
  catalog: document.getElementById("catalogView"),
  account: document.getElementById("accountView"),
  admin: document.getElementById("adminView"),
  menuButton: document.getElementById("menuButton"),
  menuPanel: document.getElementById("menuPanel"),
  authBackdrop: document.getElementById("authBackdrop"),
  authForm: document.getElementById("authForm"),
  authName: document.getElementById("authName"),
  authEmail: document.getElementById("authIdentifier"),
  authPassword: document.getElementById("authPassword"),
  authError: document.getElementById("authError"),
  productsGrid: document.getElementById("productsGrid"),
  catalogEmpty: document.getElementById("catalogEmpty"),
  catalogStatus: document.getElementById("catalogStatus"),
  search: document.getElementById("searchInput"),
  sort: document.getElementById("sortSelect"),
  paymentBackdrop: document.getElementById("paymentBackdrop"),
  paymentQr: document.getElementById("paymentQr"),
  pixCode: document.getElementById("pixCode"),
  paymentLoading: document.getElementById("paymentLoading"),
};

const config = window.XYN_SUPABASE_CONFIG;
const supabaseUrl = typeof config?.url === "string" ? config.url.trim() : "";
const publishableKey = typeof config?.publishableKey === "string" ? config.publishableKey.trim() : "";
const isConfigured = /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(supabaseUrl) &&
  Boolean(publishableKey) && !publishableKey.includes("YOUR_");
const supabase = isConfigured
  ? createClient(supabaseUrl, publishableKey, { auth: { autoRefreshToken: true, persistSession: true } })
  : null;

const orderStatusLabels = {
  pending: "Aguardando PIX",
  paid: "Pago",
  cancelled: "Cancelado",
  expired: "Expirado",
  refunded: "Reembolsado",
  charged_back: "Contestado",
};
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

let authMode = "login";
let authInitialized = false;
let currentUser = null;
let currentRoute = "home";
let returnRouteAfterAuth = "account";
let pendingProductId = null;
let selectedCategory = "Todos";
let products = [];
let currentPaymentOrderId = null;
let paymentPollTimeout = null;
let paymentPollCount = 0;
const checkoutRequestKeys = new Map();
let slugWasEdited = false;

function setNotice(message, kind = "info") {
  const notice = document.getElementById("serviceNotice");
  notice.textContent = message;
  notice.dataset.kind = kind;
  notice.hidden = !message;
}

try {
  localStorage.removeItem("xyn_accounts");
  localStorage.removeItem("xyn_session");
} catch (error) {
  console.error("Could not clear obsolete browser-only demo auth data", error instanceof Error ? error.message : "unknown error");
}

function setAuthError(message) {
  elements.authError.textContent = message;
  elements.authError.hidden = !message;
}

function closeMenu() {
  elements.menuButton.classList.remove("open");
  elements.menuButton.setAttribute("aria-expanded", "false");
  elements.menuPanel.classList.remove("open");
  elements.menuPanel.setAttribute("aria-hidden", "true");
}

function updateAuthUI() {
  const loggedIn = Boolean(currentUser);
  const loginButton = document.getElementById("loginHeaderButton");
  const registerButton = document.getElementById("registerHeaderButton");
  loginButton.textContent = loggedIn ? (currentUser.user_metadata?.full_name || "Minha conta") : "Login";
  registerButton.textContent = loggedIn ? "Minha conta" : "Criar conta";
  document.getElementById("accountName").textContent =
    currentUser?.user_metadata?.full_name || currentUser?.email || "Usuário";
  document.getElementById("accountEmail").textContent = currentUser?.email || "";
  document.getElementById("adminAccessButton").hidden = !isAdmin();
  document.getElementById("adminLogoutButton").hidden = !loggedIn;
}

function isAdmin() {
  return currentUser?.app_metadata?.role === "admin";
}

function showView(route, updateHash = true) {
  currentRoute = ["catalog", "account", "admin"].includes(route) ? route : "home";
  const catalog = currentRoute === "catalog";
  const account = currentRoute === "account";
  const admin = currentRoute === "admin";
  elements.home.hidden = catalog || account || admin;
  elements.benefits.hidden = catalog || account || admin;
  elements.catalog.hidden = !catalog;
  elements.account.hidden = !account;
  elements.admin.hidden = !admin;
  updateAuthUI();
  updateAdminView();
  closeMenu();

  if (updateHash) {
    const paths = { catalog: "#/catalog", account: "#/account", admin: "#/admin" };
    history.replaceState(null, "", paths[currentRoute] || "#/");
  }
  window.scrollTo({ top: 0, behavior: "smooth" });

  if (authInitialized && account && !currentUser) openAuth("login", "account");
  if (account && currentUser) void refreshAccountData();
  if (admin && isAdmin()) void loadAdminProducts();
}

function openAuth(mode, returnRoute = "account") {
  if (!supabase) {
    setNotice("Autenticação indisponível: configure primeiro o projeto Supabase no arquivo supabase-config.js.", "warning");
    return;
  }
  authMode = mode;
  returnRouteAfterAuth = returnRoute;
  elements.authBackdrop.hidden = false;
  setAuthError("");
  elements.authPassword.value = "";
  document.getElementById("nameField").hidden = mode !== "register";
  document.getElementById("loginTab").classList.toggle("active", mode === "login");
  document.getElementById("registerTab").classList.toggle("active", mode === "register");
  document.getElementById("authTitle").textContent = mode === "login" ? "ENTRAR NA CONTA" : "CRIAR SUA CONTA";
  document.getElementById("authSubtitle").textContent = mode === "login"
    ? "Acesse suas licenças, downloads e histórico de pedidos."
    : "Cadastre sua conta para acompanhar pedidos e licenças.";
  document.getElementById("authIdentifierLabel").textContent = "E-mail";
  elements.authEmail.placeholder = "seu@email.com";
  elements.authName.required = mode === "register";
  elements.authPassword.autocomplete = mode === "login" ? "current-password" : "new-password";
  document.getElementById("authSubmit").textContent = mode === "login" ? "Entrar" : "Criar conta";
  setTimeout(() => (mode === "register" ? elements.authName : elements.authEmail).focus(), 0);
}

function closeAuth() {
  elements.authBackdrop.hidden = true;
  setAuthError("");
}

function updateAdminView() {
  const allowed = isAdmin();
  document.getElementById("adminRestricted").hidden = allowed;
  document.getElementById("adminDashboard").hidden = !allowed;
  document.getElementById("adminLoginButton").textContent = currentUser ? "TROCAR CONTA" : "ENTRAR NA CONTA";
  if (currentUser && !allowed) {
    document.querySelector("#adminRestricted p").textContent =
      "Esta conta não tem a função de administrador. Peça ao responsável pelo projeto para conceder acesso.";
  } else {
    document.querySelector("#adminRestricted p").textContent =
      "Entre com sua conta para acessar o gerenciamento autorizado no servidor.";
  }
}

function formatPrice(cents) {
  return money.format(Number(cents) / 100);
}

function validImageUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function filteredProducts() {
  const query = elements.search.value.trim().toLocaleLowerCase("pt-BR");
  const visible = products.filter((product) => {
    const categoryMatches = selectedCategory === "Todos" ||
      product.category === selectedCategory ||
      (selectedCategory === "Popular" && product.is_featured);
    const queryMatches = !query ||
      `${product.name} ${product.description} ${product.category}`.toLocaleLowerCase("pt-BR").includes(query);
    return categoryMatches && queryMatches;
  });

  switch (elements.sort.value) {
    case "name":
      visible.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
      break;
    case "price-asc":
      visible.sort((a, b) => a.price_cents - b.price_cents);
      break;
    case "price-desc":
      visible.sort((a, b) => b.price_cents - a.price_cents);
      break;
    case "newest":
      visible.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      break;
    default:
      visible.sort((a, b) =>
        Number(b.is_featured) - Number(a.is_featured) ||
        Date.parse(b.created_at) - Date.parse(a.created_at)
      );
  }
  return visible;
}

function createProductCard(product) {
  const card = document.createElement("article");
  card.className = "product-card";

  const art = document.createElement("div");
  art.className = "product-art";
  art.setAttribute("aria-hidden", "true");
  const imageUrl = validImageUrl(product.image_url);
  if (imageUrl) {
    const image = document.createElement("img");
    image.src = imageUrl;
    image.alt = "";
    image.loading = "lazy";
    image.addEventListener("error", () => image.remove(), { once: true });
    art.append(image);
  } else {
    const mark = document.createElement("span");
    mark.textContent = "XYN";
    art.append(mark);
  }

  const content = document.createElement("div");
  content.className = "product-card-content";
  const meta = document.createElement("div");
  meta.className = "product-card-meta";
  const category = document.createElement("span");
  category.textContent = product.category;
  meta.append(category);
  if (product.is_featured) {
    const featured = document.createElement("span");
    featured.className = "product-featured";
    featured.textContent = "DESTAQUE";
    meta.append(featured);
  }

  const title = document.createElement("h2");
  title.textContent = product.name;
  const description = document.createElement("p");
  description.textContent = product.description || "Recurso digital para sua experiência no CS2.";
  const footer = document.createElement("div");
  footer.className = "product-card-footer";
  const price = document.createElement("strong");
  price.textContent = formatPrice(product.price_cents);
  const buy = document.createElement("button");
  buy.className = "primary-button product-buy-button";
  buy.type = "button";
  buy.textContent = "COMPRAR COM PIX";
  buy.disabled = !supabase;
  buy.addEventListener("click", () => void startCheckout(product));
  footer.append(price, buy);
  content.append(meta, title, description, footer);
  card.append(art, content);
  return card;
}

function renderCatalog() {
  const visible = filteredProducts();
  elements.productsGrid.replaceChildren(...visible.map(createProductCard));
  elements.catalogEmpty.hidden = visible.length > 0;
  if (!products.length) {
    document.getElementById("catalogEmptyTitle").textContent = "Nenhum produto publicado";
    document.getElementById("catalogEmptyDescription").textContent =
      "Os produtos aparecerão aqui assim que forem cadastrados pelo painel administrativo.";
  } else {
    document.getElementById("catalogEmptyTitle").textContent = "Nenhum produto encontrado";
    document.getElementById("catalogEmptyDescription").textContent = "Ajuste sua busca ou escolha outra categoria.";
  }
}

async function loadProducts() {
  if (!supabase) {
    elements.catalogStatus.textContent = "Catálogo conectado ao Supabase após configuração do projeto.";
    products = [];
    renderCatalog();
    return;
  }
  elements.catalogStatus.textContent = "Carregando produtos…";
  const { data, error } = await supabase
    .from("products")
    .select("id, name, slug, description, category, price_cents, image_url, is_featured, created_at")
    .eq("is_active", true)
    .order("created_at", { ascending: false });

  if (error) {
    elements.catalogStatus.textContent = "Não foi possível carregar o catálogo. Tente novamente.";
    products = [];
    renderCatalog();
    return;
  }
  products = data || [];
  elements.catalogStatus.textContent = products.length ? `${products.length} produto(s) disponíveis` : "";
  renderCatalog();
}

function clearFilters() {
  elements.search.value = "";
  elements.sort.value = "featured";
  selectedCategory = "Todos";
  document.querySelectorAll("[data-filter]").forEach((item) =>
    item.classList.toggle("active", item.dataset.filter === "Todos")
  );
  renderCatalog();
  elements.search.focus();
}

async function refreshAccountData() {
  if (!supabase || !currentUser) return;
  const [ordersResult, entitlementsResult] = await Promise.all([
    supabase
      .from("orders")
      .select("id, status, total_cents, currency, created_at, order_items(product_name, quantity)")
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("entitlements")
      .select("id, activated_at, revoked_at, order_item:order_items(product_name, asset_path)")
      .order("activated_at", { ascending: false }),
  ]);

  const ordersList = document.getElementById("ordersList");
  const entitlementsList = document.getElementById("entitlementsList");
  if (ordersResult.error || entitlementsResult.error) {
    ordersList.textContent = "Não foi possível carregar os dados da conta.";
    entitlementsList.replaceChildren();
    document.getElementById("orderCount").textContent = "—";
    document.getElementById("entitlementCount").textContent = "—";
    return;
  }

  const orders = ordersResult.data || [];
  const entitlements = entitlementsResult.data || [];
  document.getElementById("orderCount").textContent = String(orders.length);
  document.getElementById("entitlementCount").textContent = String(entitlements.filter((item) => !item.revoked_at).length);
  renderAccountItems(ordersList, orders.map((order) => {
    const lineNames = (order.order_items || []).map((item) => `${item.product_name} ×${item.quantity}`).join(", ");
    return `${lineNames || "Pedido"} · ${orderStatusLabels[order.status] || "Em processamento"} · ${formatPrice(order.total_cents)}`;
  }), "Nenhum pedido realizado.");
  renderEntitlements(entitlementsList, entitlements);
}

function renderAccountItems(container, values, emptyMessage) {
  container.replaceChildren();
  if (!values.length) {
    const empty = document.createElement("p");
    empty.textContent = emptyMessage;
    container.append(empty);
    return;
  }
  const list = document.createElement("ul");
  values.forEach((value) => {
    const item = document.createElement("li");
    item.textContent = value;
    list.append(item);
  });
  container.append(list);
}

function renderEntitlements(container, entitlements) {
  container.replaceChildren();
  if (!entitlements.length) {
    const empty = document.createElement("p");
    empty.textContent = "Você ainda não possui licenças.";
    container.append(empty);
    return;
  }
  const list = document.createElement("ul");
  entitlements.forEach((entitlement) => {
    const relation = Array.isArray(entitlement.order_item) ? entitlement.order_item[0] : entitlement.order_item;
    const item = document.createElement("li");
    const title = document.createElement("span");
    title.textContent = `${relation?.product_name || "Produto digital"} · ${entitlement.revoked_at ? "Acesso revogado" : "Ativa"}`;
    item.append(title);
    if (!entitlement.revoked_at && relation?.asset_path) {
      const download = document.createElement("button");
      download.className = "entitlement-download";
      download.type = "button";
      download.textContent = "Gerar link seguro";
      download.addEventListener("click", () => void createDownloadLink(entitlement.id, item, download));
      item.append(document.createElement("br"), download);
    }
    list.append(item);
  });
  container.append(list);
}

async function createDownloadLink(entitlementId, container, button) {
  button.disabled = true;
  button.textContent = "Verificando licença…";
  const { data, error } = await supabase.functions.invoke("download-entitlement", {
    body: { entitlement_id: entitlementId },
  });
  button.disabled = false;
  button.textContent = "Gerar link seguro";
  if (error || !data?.url) {
    setNotice("Não foi possível gerar o link de download. Confira se a licença está ativa.", "error");
    return;
  }
  const link = document.createElement("a");
  link.className = "entitlement-download-link";
  link.href = data.url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "Abrir download (válido por 60 s)";
  const oldLink = container.querySelector(".entitlement-download-link");
  oldLink?.remove();
  container.append(document.createElement("br"), link);
}

function openPaymentModal() {
  stopPaymentPolling();
  currentPaymentOrderId = null;
  elements.paymentBackdrop.hidden = false;
  elements.paymentLoading.hidden = false;
  elements.paymentLoading.textContent = "Preparando seu PIX…";
  elements.paymentQr.hidden = true;
  elements.paymentQr.removeAttribute("src");
  document.getElementById("pixCodeLabel").hidden = true;
  document.getElementById("copyPixButton").hidden = true;
  document.getElementById("checkPaymentButton").hidden = true;
  document.getElementById("paymentStatus").textContent = "";
}

function stopPaymentPolling() {
  if (paymentPollTimeout !== null) {
    clearTimeout(paymentPollTimeout);
    paymentPollTimeout = null;
  }
}

function closePaymentModal() {
  stopPaymentPolling();
  elements.paymentBackdrop.hidden = true;
}

async function startCheckout(product) {
  if (!supabase) {
    setNotice("Pagamentos indisponíveis: configure Supabase e as funções de pagamento antes de publicar.", "warning");
    return;
  }
  if (!currentUser) {
    pendingProductId = product.id;
    openAuth("login", "catalog");
    return;
  }

  const requestKey = checkoutRequestKeys.get(product.id) || crypto.randomUUID();
  checkoutRequestKeys.set(product.id, requestKey);
  openPaymentModal();
  document.getElementById("paymentTitle").textContent = product.name;
  document.getElementById("paymentDescription").textContent = `${formatPrice(product.price_cents)} · pagamento via PIX`;

  let data;
  let error;
  try {
    ({ data, error } = await supabase.functions.invoke("create-pix-payment", {
      body: { product_id: product.id, quantity: 1, request_key: requestKey },
    }));
  } catch (requestError) {
    console.error("PIX creation request failed", requestError instanceof Error ? requestError.message : "unknown error");
    elements.paymentLoading.textContent = "Não foi possível contactar o serviço de pagamento. Tente novamente.";
    document.getElementById("paymentStatus").textContent = "Nenhum pagamento foi confirmado.";
    return;
  }
  if (
    error || !data?.order_id || !data.qr_code || !data.qr_code_base64 ||
    !Number.isSafeInteger(data.amount_cents) || data.amount_cents <= 0
  ) {
    elements.paymentLoading.textContent = "Não foi possível gerar o PIX. Confira se os serviços estão configurados e tente novamente.";
    document.getElementById("paymentStatus").textContent = "Nenhum pagamento foi confirmado.";
    return;
  }

  currentPaymentOrderId = data.order_id;
  checkoutRequestKeys.delete(product.id);
  document.getElementById("paymentDescription").textContent =
    `${formatPrice(data.amount_cents)} · pagamento via PIX`;
  const qrBase64 = String(data.qr_code_base64);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(qrBase64)) {
    elements.paymentLoading.textContent = "O provedor retornou um QR Code inválido.";
    return;
  }

  elements.paymentLoading.hidden = true;
  elements.paymentQr.src = `data:image/png;base64,${qrBase64}`;
  elements.paymentQr.hidden = false;
  elements.pixCode.value = String(data.qr_code);
  document.getElementById("pixCodeLabel").hidden = false;
  document.getElementById("copyPixButton").hidden = false;
  document.getElementById("checkPaymentButton").hidden = false;
  document.getElementById("paymentStatus").textContent = "Aguardando confirmação do Mercado Pago. O pedido só será liberado após a validação do servidor.";
  paymentPollCount = 0;
  schedulePaymentPoll();
}

function schedulePaymentPoll() {
  if (!currentPaymentOrderId || elements.paymentBackdrop.hidden || paymentPollCount >= 120) return;
  paymentPollTimeout = setTimeout(async () => {
    paymentPollTimeout = null;
    paymentPollCount += 1;
    const paid = await refreshPaymentStatus(false);
    if (!paid) schedulePaymentPoll();
  }, 5000);
}

async function refreshPaymentStatus(showErrors = true) {
  if (!supabase || !currentPaymentOrderId) return false;
  let data;
  let error;
  try {
    ({ data, error } = await supabase.functions.invoke("order-status", {
      body: { order_id: currentPaymentOrderId },
    }));
  } catch (requestError) {
    console.error("Order status request failed", requestError instanceof Error ? requestError.message : "unknown error");
    if (showErrors) document.getElementById("paymentStatus").textContent =
      "Não foi possível consultar agora. O webhook continuará verificando o pagamento.";
    return false;
  }
  if (error || !data?.order?.status) {
    if (showErrors) document.getElementById("paymentStatus").textContent =
      "Não foi possível consultar agora. O webhook continuará verificando o pagamento.";
    return false;
  }

  const status = data.order.status;
  if (status === "paid") {
    document.getElementById("paymentStatus").textContent = "Pagamento confirmado. Sua licença já está disponível na área do cliente.";
    document.getElementById("checkPaymentButton").hidden = true;
    stopPaymentPolling();
    await refreshAccountData();
    return true;
  }
  document.getElementById("paymentStatus").textContent =
    `Status do pedido: ${orderStatusLabels[status] || "Em processamento"}. A confirmação é feita pelo servidor.`;
  if (["cancelled", "expired", "refunded", "charged_back"].includes(status)) stopPaymentPolling();
  return false;
}

function productMessage(message, kind = "info") {
  const element = document.getElementById("adminMessage");
  element.textContent = message;
  element.dataset.kind = kind;
}

async function loadAdminProducts() {
  if (!supabase || !isAdmin()) return;
  const list = document.getElementById("adminProductsList");
  list.textContent = "Carregando produtos…";
  const { data, error } = await supabase
    .from("products")
    .select("id, name, slug, description, category, price_cents, image_url, asset_path, is_active, is_featured, created_at")
    .order("created_at", { ascending: false });
  if (error) {
    list.textContent = "Não foi possível carregar os produtos. Verifique a permissão de administrador.";
    return;
  }

  list.replaceChildren();
  if (!data?.length) {
    list.textContent = "Nenhum produto cadastrado.";
    return;
  }
  data.forEach((product) => {
    const row = document.createElement("article");
    row.className = "admin-product-row";
    const summary = document.createElement("div");
    summary.className = "admin-product-summary";
    const name = document.createElement("strong");
    name.textContent = product.name;
    const details = document.createElement("p");
    details.textContent = `${product.category} · ${formatPrice(product.price_cents)} · ${product.is_active ? "Visível" : "Oculto"}${product.is_featured ? " · Destaque" : ""}`;
    summary.append(name, details);

    const actions = document.createElement("div");
    actions.className = "admin-product-actions";
    const edit = document.createElement("button");
    edit.className = "logout-button";
    edit.type = "button";
    edit.textContent = "Editar";
    edit.addEventListener("click", () => editProduct(product));
    const toggle = document.createElement("button");
    toggle.className = "logout-button";
    toggle.type = "button";
    toggle.textContent = product.is_active ? "Ocultar" : "Publicar";
    toggle.addEventListener("click", () => void setProductActive(product, !product.is_active));
    const remove = document.createElement("button");
    remove.className = "logout-button danger-button";
    remove.type = "button";
    remove.textContent = "Excluir";
    remove.addEventListener("click", () => void deleteProduct(product));
    actions.append(edit, toggle, remove);
    row.append(summary, actions);
    list.append(row);
  });
}

function editProduct(product) {
  document.getElementById("productId").value = product.id;
  document.getElementById("productName").value = product.name;
  document.getElementById("productSlug").value = product.slug;
  document.getElementById("productCategory").value = product.category;
  document.getElementById("productPrice").value = (product.price_cents / 100).toFixed(2).replace(".", ",");
  document.getElementById("productDescription").value = product.description || "";
  document.getElementById("productImage").value = product.image_url || "";
  document.getElementById("productActive").checked = product.is_active;
  document.getElementById("productFeatured").checked = product.is_featured;
  document.getElementById("productAssetPath").value = product.asset_path || "";
  document.getElementById("productFormTitle").textContent = "Editar produto";
  document.getElementById("saveProductButton").textContent = "ATUALIZAR PRODUTO";
  document.getElementById("cancelProductEdit").hidden = false;
  slugWasEdited = true;
  document.getElementById("productForm").scrollIntoView({ behavior: "smooth", block: "start" });
}

function resetProductForm() {
  document.getElementById("productForm").reset();
  document.getElementById("productId").value = "";
  document.getElementById("productAssetPath").value = "";
  document.getElementById("productFormTitle").textContent = "Adicionar produto";
  document.getElementById("saveProductButton").textContent = "SALVAR PRODUTO";
  document.getElementById("cancelProductEdit").hidden = true;
  slugWasEdited = false;
  productMessage("");
}

function parsePriceToCents(value) {
  const cleaned = value.trim().replace(/R\$\s*/i, "").replace(/\s/g, "");
  const normalized = cleaned.includes(",")
    ? cleaned.replace(/\./g, "").replace(",", ".")
    : cleaned;
  const price = Number(normalized);
  if (!Number.isFinite(price) || price < 1 || price > 1000000) return null;
  return Math.round(price * 100);
}

function slugify(value) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

async function saveProduct(event) {
  event.preventDefault();
  if (!supabase || !isAdmin()) return;

  const name = document.getElementById("productName").value.trim();
  const slug = document.getElementById("productSlug").value.trim().toLowerCase();
  const imageValue = document.getElementById("productImage").value.trim();
  const priceCents = parsePriceToCents(document.getElementById("productPrice").value);
  if (!name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || priceCents === null) {
    productMessage("Informe nome, slug válido e preço entre R$ 1,00 e R$ 1.000.000,00.", "error");
    return;
  }
  const imageUrl = imageValue ? validImageUrl(imageValue) : null;
  if (imageValue && !imageUrl) {
    productMessage("A imagem precisa usar uma URL HTTPS válida.", "error");
    return;
  }

  const payload = {
    name,
    slug,
    category: document.getElementById("productCategory").value,
    price_cents: priceCents,
    description: document.getElementById("productDescription").value.trim(),
    image_url: imageUrl,
    is_active: document.getElementById("productActive").checked,
    is_featured: document.getElementById("productFeatured").checked,
    asset_path: document.getElementById("productAssetPath").value || null,
  };
  const productId = document.getElementById("productId").value;
  const selectedFile = document.getElementById("productFile").files[0];
  const button = document.getElementById("saveProductButton");
  if (selectedFile && selectedFile.size > 50 * 1024 * 1024) {
    productMessage("O arquivo excede o limite de 50 MiB do armazenamento.", "error");
    return;
  }
  button.disabled = true;
  productMessage("Salvando produto…");
  let uploadedPath = null;
  try {
    if (selectedFile) {
      const safeFileName = selectedFile.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100) || "download";
      uploadedPath = `${currentUser.id}/${crypto.randomUUID()}-${safeFileName}`;
      const { error: uploadError } = await supabase.storage
        .from("product-files")
        .upload(uploadedPath, selectedFile, { contentType: selectedFile.type || "application/octet-stream", upsert: false });
      if (uploadError) {
        productMessage("Não foi possível enviar o arquivo privado. Confira a permissão e o limite do bucket.", "error");
        return;
      }
      payload.asset_path = uploadedPath;
    }
    const result = productId
      ? await supabase.from("products").update(payload).eq("id", productId).select("id").single()
      : await supabase.from("products").insert(payload).select("id").single();
    if (result.error) {
      if (uploadedPath) {
        const { error: cleanupError } = await supabase.storage.from("product-files").remove([uploadedPath]);
        if (cleanupError) console.error("Could not remove the newly uploaded orphan product asset", cleanupError.message);
      }
      productMessage(result.error.code === "42501"
        ? "A operação foi bloqueada pelas permissões do servidor."
        : "Não foi possível salvar. Verifique se o slug já está em uso e tente novamente.", "error");
      return;
    }
    document.getElementById("productFile").value = "";
    resetProductForm();
    await Promise.all([loadAdminProducts(), loadProducts()]);
    productMessage("Produto salvo.");
  } catch (error) {
    if (uploadedPath) {
      const { error: cleanupError } = await supabase.storage.from("product-files").remove([uploadedPath]);
      if (cleanupError) console.error("Could not remove the newly uploaded orphan product asset", cleanupError.message);
    }
    console.error("Product save failed", error instanceof Error ? error.message : "unknown error");
    productMessage("Não foi possível salvar o produto. Verifique sua conexão e tente novamente.", "error");
  } finally {
    button.disabled = false;
  }
}

async function setProductActive(product, isActive) {
  const { error } = await supabase.from("products").update({ is_active: isActive }).eq("id", product.id);
  if (error) {
    productMessage("Não foi possível atualizar o produto. Verifique suas permissões.", "error");
    return;
  }
  await Promise.all([loadAdminProducts(), loadProducts()]);
  productMessage(isActive ? "Produto publicado." : "Produto ocultado.");
}

async function deleteProduct(product) {
  if (!window.confirm(`Excluir “${product.name}”? O histórico dos pedidos será preservado.`)) return;
  const { error } = await supabase.from("products").delete().eq("id", product.id);
  if (error) {
    productMessage("Não foi possível excluir o produto. Verifique suas permissões.", "error");
    return;
  }
  await Promise.all([loadAdminProducts(), loadProducts()]);
  productMessage("Produto excluído.");
}

async function submitAuth(event) {
  event.preventDefault();
  if (!supabase) return;
  const submit = document.getElementById("authSubmit");
  submit.disabled = true;
  setAuthError("");

  try {
    if (authMode === "register") {
      const name = elements.authName.value.trim();
      if (!name) {
        setAuthError("Informe seu nome.");
        return;
      }
      const { data, error } = await supabase.auth.signUp({
        email: elements.authEmail.value.trim(),
        password: elements.authPassword.value,
        options: {
          data: { full_name: name },
          emailRedirectTo: window.location.href.split("#")[0],
        },
      });
      if (error) {
        setAuthError("Não foi possível criar a conta. Confira o e-mail e os requisitos de senha.");
        return;
      }
      if (!data.session) {
        setAuthError("Conta criada. Confirme seu e-mail pelo link enviado para entrar.");
        return;
      }
      currentUser = data.user;
    } else {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: elements.authEmail.value.trim(),
        password: elements.authPassword.value,
      });
      if (error || !data.user) {
        setAuthError("E-mail ou senha inválidos.");
        return;
      }
      currentUser = data.user;
    }

    closeAuth();
    authInitialized = true;
    showView(returnRouteAfterAuth);
    const productId = pendingProductId;
    pendingProductId = null;
    if (productId) {
      const product = products.find((item) => item.id === productId);
      if (product) await startCheckout(product);
    }
  } catch {
    setAuthError("Não foi possível concluir o acesso. Verifique sua conexão e tente novamente.");
  } finally {
    submit.disabled = false;
  }
}

async function signOut() {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) {
    setNotice("Não foi possível encerrar a sessão. Tente novamente.", "error");
    return;
  }
  currentUser = null;
  updateAuthUI();
  showView("home");
}

document.querySelectorAll("[data-route]").forEach((element) => {
  element.addEventListener("click", () => showView(element.dataset.route));
});

elements.menuButton.addEventListener("click", () => {
  const open = !elements.menuPanel.classList.contains("open");
  elements.menuButton.classList.toggle("open", open);
  elements.menuButton.setAttribute("aria-expanded", String(open));
  elements.menuPanel.classList.toggle("open", open);
  elements.menuPanel.setAttribute("aria-hidden", String(!open));
});

document.addEventListener("click", (event) => {
  if (!elements.menuPanel.contains(event.target) && !elements.menuButton.contains(event.target)) closeMenu();
});

document.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const loginControl = target.closest("#loginHeaderButton, #loginMenuButton, #adminLoginButton");
  if (loginControl) {
    if (currentUser && loginControl.id !== "adminLoginButton") {
      showView("account");
      return;
    }
    openAuth("login", currentRoute === "admin" ? "admin" : "account");
  }
  const registerControl = target.closest("#registerHeaderButton, #registerMenuButton");
  if (registerControl && currentUser) {
    showView("account");
  } else if (registerControl) {
    openAuth("register", "account");
  }
  if (target.closest("#accountHeaderButton")) {
    if (currentUser) showView("account");
    else openAuth("login", "account");
  }
});

elements.search.addEventListener("input", renderCatalog);
elements.sort.addEventListener("change", renderCatalog);
document.getElementById("filters").addEventListener("click", (event) => {
  const button = event.target.closest("[data-filter]");
  if (!button) return;
  selectedCategory = button.dataset.filter;
  document.querySelectorAll("[data-filter]").forEach((item) => item.classList.toggle("active", item === button));
  renderCatalog();
});
document.getElementById("clearFilters").addEventListener("click", clearFilters);
document.getElementById("authClose").addEventListener("click", closeAuth);
elements.authBackdrop.addEventListener("click", (event) => {
  if (event.target === elements.authBackdrop) closeAuth();
});
document.getElementById("loginTab").addEventListener("click", () => openAuth("login", returnRouteAfterAuth));
document.getElementById("registerTab").addEventListener("click", () => openAuth("register", returnRouteAfterAuth));
elements.authForm.addEventListener("submit", (event) => void submitAuth(event));
document.getElementById("logoutButton").addEventListener("click", () => void signOut());
document.getElementById("adminLogoutButton").addEventListener("click", () => void signOut());
document.getElementById("adminAccessButton").addEventListener("click", () => showView("admin"));
document.getElementById("productForm").addEventListener("submit", (event) => void saveProduct(event));
document.getElementById("cancelProductEdit").addEventListener("click", resetProductForm);
document.getElementById("refreshAdminProducts").addEventListener("click", () => void loadAdminProducts());
document.getElementById("productName").addEventListener("input", (event) => {
  if (!slugWasEdited) document.getElementById("productSlug").value = slugify(event.target.value);
});
document.getElementById("productSlug").addEventListener("input", () => { slugWasEdited = true; });
document.getElementById("paymentClose").addEventListener("click", closePaymentModal);
elements.paymentBackdrop.addEventListener("click", (event) => {
  if (event.target === elements.paymentBackdrop) closePaymentModal();
});
document.getElementById("copyPixButton").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(elements.pixCode.value);
    document.getElementById("paymentStatus").textContent = "Código PIX copiado.";
  } catch {
    elements.pixCode.select();
    document.getElementById("paymentStatus").textContent = "Selecione e copie o código PIX.";
  }
});
document.getElementById("checkPaymentButton").addEventListener("click", () => void refreshPaymentStatus(true));

window.addEventListener("hashchange", () => {
  const route = location.hash.replace(/^#\/?/, "").split("?")[0];
  showView(route || "home", false);
});

async function initialize() {
  if (!supabase) {
    setNotice("Loja ainda não configurada. Adicione a URL e a chave publicável do Supabase em supabase-config.js; nenhum login ou pagamento demo está ativo.", "warning");
    await loadProducts();
  } else {
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) setNotice("Não foi possível restaurar sua sessão. Entre novamente.", "error");
      currentUser = data?.session?.user || null;
      supabase.auth.onAuthStateChange((_event, session) => {
        queueMicrotask(() => {
          currentUser = session?.user || null;
          updateAuthUI();
          updateAdminView();
          if (currentRoute === "account" && currentUser) void refreshAccountData();
          if (currentRoute === "admin" && isAdmin()) void loadAdminProducts();
        });
      });
      await loadProducts();
    } catch (error) {
      console.error("Supabase initialization failed", error instanceof Error ? error.message : "unknown error");
      setNotice("Não foi possível conectar ao Supabase. Tente novamente mais tarde.", "error");
    }
  }
  authInitialized = true;
  const initialRoute = location.hash.replace(/^#\/?/, "").split("?")[0];
  showView(initialRoute || "home", false);
}

void initialize();
