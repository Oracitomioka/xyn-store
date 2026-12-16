const homeView = document.getElementById("homeView");
const benefits = document.getElementById("benefits");
const catalogView = document.getElementById("catalogView");
const menuButton = document.getElementById("menuButton");
const menuPanel = document.getElementById("menuPanel");
const accountView = document.getElementById("accountView");
const adminView = document.getElementById("adminView");
const authBackdrop = document.getElementById("authBackdrop");
const authForm = document.getElementById("authForm");
const authName = document.getElementById("authName");
const authIdentifier = document.getElementById("authIdentifier");
const authPassword = document.getElementById("authPassword");
const authError = document.getElementById("authError");
let authMode = "login";

const accountsKey = "xyn_accounts";
const sessionKey = "xyn_session";

function seedDemoAccounts() {
  const accounts = JSON.parse(localStorage.getItem(accountsKey) || "[]");
  if (!accounts.some((account) => account.email === "admin@xyn.store")) {
    accounts.push({
      name: "Administrador",
      email: "admin@xyn.store",
      password: "Admin123!",
      role: "admin"
    });
    localStorage.setItem(accountsKey, JSON.stringify(accounts));
  }
}

function getAccounts() {
  return JSON.parse(localStorage.getItem(accountsKey) || "[]");
}

function getSession() {
  const email = localStorage.getItem(sessionKey);
  return email ? getAccounts().find((account) => account.email === email) || null : null;
}

seedDemoAccounts();

function showView(route) {
  const catalog = route === "catalog";
  const account = route === "account";
  const admin = route === "admin";
  homeView.hidden = catalog;
  benefits.hidden = catalog;
  catalogView.hidden = !catalog;
  accountView.hidden = !account;
  adminView.hidden = !admin;
  homeView.hidden = catalog || account || admin;
  benefits.hidden = catalog || account || admin;
  updateAuthUI();
  updateAdminView();
  if (account && !getSession()) {
    openAuth("login");
  }
  closeMenu();
  const paths = { catalog: "#/catalog", account: "#/account", admin: "#/admin" };
  history.replaceState(null, "", paths[route] || "#/");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function closeMenu() {
  menuButton.classList.remove("open");
  menuButton.setAttribute("aria-expanded", "false");
  menuPanel.classList.remove("open");
  menuPanel.setAttribute("aria-hidden", "true");
}

document.querySelectorAll("[data-route]").forEach((element) => {
  element.addEventListener("click", () => showView(element.dataset.route));
});

menuButton.addEventListener("click", () => {
  const open = !menuPanel.classList.contains("open");
  menuButton.classList.toggle("open", open);
  menuButton.setAttribute("aria-expanded", String(open));
  menuPanel.classList.toggle("open", open);
  menuPanel.setAttribute("aria-hidden", String(!open));
});

document.addEventListener("click", (event) => {
  if (!menuPanel.contains(event.target) && !menuButton.contains(event.target)) closeMenu();
});

const searchInput = document.getElementById("searchInput");
const clearFilters = document.getElementById("clearFilters");
document.getElementById("filters").addEventListener("click", (event) => {
  const button = event.target.closest("[data-filter]");
  if (!button) return;
  document.querySelectorAll("[data-filter]").forEach((item) => item.classList.remove("active"));
  button.classList.add("active");
});

clearFilters.addEventListener("click", () => {
  searchInput.value = "";
  document.querySelectorAll("[data-filter]").forEach((item) => item.classList.toggle("active", item.dataset.filter === "Todos"));
  document.getElementById("sortSelect").selectedIndex = 0;
  searchInput.focus();
});

function openAuth(mode) {
  authMode = mode;
  authBackdrop.hidden = false;
  authError.hidden = true;
  authPassword.value = "";
  document.getElementById("nameField").hidden = mode !== "register";
  document.getElementById("loginTab").classList.toggle("active", mode === "login");
  document.getElementById("registerTab").classList.toggle("active", mode === "register");
  document.getElementById("authTitle").textContent = mode === "login" ? "ENTRAR NA CONTA" : "CRIAR SUA CONTA";
  document.getElementById("authSubtitle").textContent = mode === "login"
    ? "Acesse suas licenças, downloads e histórico de pedidos."
    : "Cadastre sua conta para acompanhar pedidos e licenças.";
  document.getElementById("authIdentifierLabel").textContent = mode === "login" ? "E-mail ou Usuário" : "E-mail";
  authIdentifier.type = mode === "login" ? "text" : "email";
  authIdentifier.placeholder = mode === "login" ? "seu@email.com ou usuário" : "seu@email.com";
  authName.required = mode === "register";
  authPassword.setAttribute("autocomplete", mode === "login" ? "current-password" : "new-password");
  document.getElementById("authSubmit").textContent = mode === "login" ? "Entrar" : "Criar conta";
  setTimeout(() => (mode === "register" ? authName : authIdentifier).focus(), 0);
}

function closeAuth() {
  authBackdrop.hidden = true;
  authError.hidden = true;
}

function updateAuthUI() {
  const session = getSession();
  const loginButton = document.getElementById("loginHeaderButton");
  const registerButton = document.getElementById("registerHeaderButton");
  if (session) {
    loginButton.textContent = session.name;
    loginButton.dataset.route = "account";
    registerButton.textContent = "Minha conta";
    registerButton.dataset.route = "account";
  } else {
    loginButton.textContent = "Login";
    delete loginButton.dataset.route;
    registerButton.textContent = "Criar conta";
    delete registerButton.dataset.route;
  }
  document.getElementById("accountName").textContent = session ? session.name : "Usuário";
  document.getElementById("accountEmail").textContent = session ? session.email : "";
  document.getElementById("adminAccessButton").hidden = !session || session.role !== "admin";
}

function updateAdminView() {
  const session = getSession();
  const authorized = session && session.role === "admin";
  document.getElementById("adminRestricted").hidden = Boolean(authorized);
  document.getElementById("adminDashboard").hidden = !authorized;
  if (authorized) {
    document.getElementById("adminUserCount").textContent = String(getAccounts().length);
  }
}

document.getElementById("authClose").addEventListener("click", closeAuth);
authBackdrop.addEventListener("click", (event) => {
  if (event.target === authBackdrop) closeAuth();
});
document.getElementById("loginTab").addEventListener("click", () => openAuth("login"));
document.getElementById("registerTab").addEventListener("click", () => openAuth("register"));
document.getElementById("loginHeaderButton").addEventListener("click", () => {
  if (getSession()) showView("account");
  else openAuth("login");
});
document.getElementById("registerHeaderButton").addEventListener("click", () => {
  if (getSession()) showView("account");
  else openAuth("register");
});
document.getElementById("loginMenuButton").addEventListener("click", () => openAuth("login"));
document.getElementById("registerMenuButton").addEventListener("click", () => openAuth("register"));
document.getElementById("adminLoginButton").addEventListener("click", () => openAuth("login"));
document.getElementById("adminAccessButton").addEventListener("click", () => showView("admin"));

authForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const identifier = authIdentifier.value.trim();
  const password = authPassword.value;
  const accounts = getAccounts();

  if (authMode === "register") {
    const name = authName.value.trim();
    const email = identifier.toLowerCase();
    if (!name) {
      authError.textContent = "Informe seu nome.";
      authError.hidden = false;
      return;
    }
    if (accounts.some((account) => account.email.toLowerCase() === email)) {
      authError.textContent = "Já existe uma conta com este e-mail.";
      authError.hidden = false;
      return;
    }
    const account = { name, email, password, role: "user" };
    accounts.push(account);
    localStorage.setItem(accountsKey, JSON.stringify(accounts));
    localStorage.setItem(sessionKey, email);
  } else {
    const loginValue = identifier.toLowerCase();
    const account = accounts.find((item) =>
      item.email.toLowerCase() === loginValue || item.name.toLowerCase() === loginValue
    );
    if (!account || account.password !== password) {
      authError.textContent = "E-mail/usuário ou senha inválidos.";
      authError.hidden = false;
      return;
    }
    localStorage.setItem(sessionKey, account.email);
  }

  closeAuth();
  updateAuthUI();
  const session = getSession();
  showView(session && session.role === "admin" && location.hash === "#/admin" ? "admin" : "account");
});

function logout() {
  localStorage.removeItem(sessionKey);
  updateAuthUI();
  updateAdminView();
  showView("home");
}

document.getElementById("logoutButton").addEventListener("click", logout);
document.getElementById("adminLogoutButton").addEventListener("click", logout);

window.addEventListener("hashchange", () => {
  const route = location.hash.replace(/^#\/?/, "").split("?")[0];
  showView(route || "home");
});

const initialRoute = location.hash.replace(/^#\/?/, "").split("?")[0];
showView(initialRoute || "home");
