/* =====================================================================
   BLUSHVERSE FRONTEND
   No product data, prices, orders or DB code lives here.
   Everything goes through ONE Supabase Edge Function: POST { action, ... }
   ===================================================================== */

const CONFIG = {
  // Connected to your Supabase project (calls the "api" edge function)
  API_URL: "https://vixninanoadzvwurimnm.supabase.co/functions/v1/api",
  LOCK_BROWSING: true // true = login needed to search / view details (like your original design)
};

const FALLBACK_IMG = "https://images.unsplash.com/photo-1512496015851-a90fb38ba796?w=600&q=80";

// ---------- tiny helpers ----------
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");
const readJSON = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const fmtCount = (n) => (n >= 1000 ? (n / 1000).toFixed(1).replace(".0", "") + "k" : String(n));
const ratingText = (p) => `⭐ ${Number(p.rating_avg).toFixed(1)} (${fmtCount(p.rating_count)})`;

// ---------- state (UI only; server is the source of truth) ----------
const state = {
  session: readJSON("bv_session"),          // { access_token, refresh_token, expires_at }
  user: readJSON("bv_user"),                // { id, email, name }
  profile: {},                              // { name, phone, address }
  byId: new Map(),                          // product cache
  cart: { items: [], totals: { subtotal: 0, discount: 0, delivery_fee: 0, total: 0 }, count: 0 },
  coupon: null,
  wishlist: new Set(),
  current: null,
  category: "all",
  sort: "popular",
  query: "",
  authMode: "login",
  lastOrderId: null,
  busy: false
};

// ---------- API client ----------
async function api(action, payload = {}, opts = {}) {
  const headers = { "Content-Type": "application/json" };
  if (state.session) headers.Authorization = "Bearer " + state.session.access_token;

  let res;
  try {
    res = await fetch(CONFIG.API_URL, { method: "POST", headers, body: JSON.stringify({ action, ...payload }) });
  } catch {
    if (!opts.silent) showToast("🌐 Can't reach server. Check your internet / API_URL.");
    throw new Error("network");
  }
  const out = await res.json().catch(() => ({ ok: false, error: "Bad server response" }));

  // expired token -> try one silent refresh, then retry
  if (res.status === 401 && state.session && !["login", "register", "refresh"].includes(action)) {
    if (await tryRefresh()) return api(action, payload, opts);
    clearSession();
    updateAuthUI();
  }
  if (!out.ok) {
    if (!opts.silent) showToast("❌ " + out.error);
    throw new Error(out.error);
  }
  return out.data;
}

async function tryRefresh() {
  if (!state.session?.refresh_token) return false;
  try {
    const d = await api("refresh", { refresh_token: state.session.refresh_token }, { silent: true });
    saveSession(d.session, state.user);
    return true;
  } catch { return false; }
}

// ---------- session ----------
function saveSession(session, user) {
  state.session = session;
  state.user = user;
  localStorage.setItem("bv_session", JSON.stringify(session));
  localStorage.setItem("bv_user", JSON.stringify(user));
}
function clearSession() {
  state.session = null; state.user = null; state.profile = {};
  state.coupon = null; state.wishlist = new Set();
  state.cart = { items: [], totals: { subtotal: 0, discount: 0, delivery_fee: 0, total: 0 }, count: 0 };
  localStorage.removeItem("bv_session");
  localStorage.removeItem("bv_user");
}

// ---------- INIT ----------
window.addEventListener("DOMContentLoaded", async () => {
  // close modal when clicking the dark backdrop / pressing Esc
  document.querySelectorAll(".modal, .lock").forEach((m) =>
    m.addEventListener("click", (e) => { if (e.target === m) m.style.display = "none"; }));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") document.querySelectorAll(".modal, .lock").forEach((m) => (m.style.display = "none"));
  });

  updateAuthUI();
  updateCartUI();
  renderSkeleton("homeProducts", 4);
  renderSkeleton("shopProducts", 8);

  if (state.session) await hydrateUser();
  await Promise.all([loadHome(), loadShop()]);
});

async function hydrateUser() {
  try {
    const [me] = await Promise.all([api("me", {}, { silent: true }), loadWishlist(true), loadCart(true)]);
    state.user = { ...state.user, ...me.user };
    state.profile = me.user;
    state.stats = me.stats;
    updateAuthUI();
  } catch { /* session invalid -> api() already cleared it */ updateAuthUI(); }
}

// ---------- toast & modals ----------
let toastTimer;
function showToast(msg) {
  const t = $("toast");
  t.innerText = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2800);
}
function openModal(id) { $(id).style.display = "flex"; }
function closeModal(id) { $(id).style.display = "none"; }

function requireLogin() {
  if (!state.session) { openModal("lockScreen"); return false; }
  return true;
}
function goLogin() { closeModal("lockScreen"); openLoginModal(); }

// ---------- AUTH ----------
function openLoginModal() { updateAuthUI(); openModal("loginModal"); }

function setAuthTab(mode) {
  state.authMode = mode;
  $("tabLogin").classList.toggle("active", mode === "login");
  $("tabSignup").classList.toggle("active", mode === "signup");
  $("authName").style.display = mode === "signup" ? "block" : "none";
  $("authSubmit").innerText = mode === "signup" ? "Create Account 🎀" : "Login ✨";
  $("pass").autocomplete = mode === "signup" ? "new-password" : "current-password";
  $("loginMsg").innerText = "";
}

async function submitAuth() {
  const email = $("email").value.trim();
  const password = $("pass").value;
  const msg = $("loginMsg");
  msg.style.color = "#dc2626";

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || password.length < 6) {
    msg.innerText = "❌ Enter a valid email and a 6+ character password";
    return;
  }
  const btn = $("authSubmit");
  btn.disabled = true;
  msg.innerText = "";
  try {
    const action = state.authMode === "signup" ? "register" : "login";
    const d = await api(action, { email, password, name: $("authName").value.trim() }, { silent: true });
    saveSession(d.session, d.user);
    $("pass").value = "";
    closeModal("lockScreen");
    closeModal("loginModal");
    await hydrateUser();
    showToast(`✅ Welcome to Blushverse, ${d.user.name}! 💖`);
    refreshCards();
  } catch (e) {
    msg.innerText = "❌ " + e.message;
  } finally { btn.disabled = false; }
}

async function logoutUser() {
  try { await api("logout", {}, { silent: true }); } catch { /* ignore */ }
  clearSession();
  closeModal("loginModal");
  updateAuthUI();
  updateCartUI();
  refreshCards();
  showToast("Logged out successfully 👋");
}

function updateAuthUI() {
  const u = state.user;
  const hint = $("heroLockHint");
  $("authView").style.display = u ? "none" : "block";
  $("accountView").style.display = u ? "block" : "none";
  $("wishCount").innerText = state.wishlist.size;

  if (u) {
    $("navLoginBtn").innerText = `Hi, ${u.name} 💖`;
    hint.innerText = `✨ Logged in as ${u.name} — All features unlocked!`;
    hint.style.color = "#16a34a";
    $("accHello").innerText = `Welcome Back, ${u.name}!`;
    $("accEmail").innerText = u.email;
    $("accName").value = state.profile.name ?? u.name ?? "";
    $("accPhone").value = state.profile.phone ?? "";
    $("accAddress").value = state.profile.address ?? "";
    $("accOrders").innerText = state.stats?.orders ?? 0;
    $("accWish").innerText = state.wishlist.size;
  } else {
    $("navLoginBtn").innerText = "Login 💖";
    hint.innerText = "🔒 Login is required to search, view details & buy";
    hint.style.color = "";
  }
}

async function saveProfile() {
  try {
    const p = await api("update_profile", {
      name: $("accName").value, phone: $("accPhone").value, address: $("accAddress").value
    });
    state.profile = { ...state.profile, ...p };
    state.user.name = p.name;
    localStorage.setItem("bv_user", JSON.stringify(state.user));
    updateAuthUI();
    showToast("💾 Profile saved!");
  } catch { /* toast shown */ }
}

// ---------- PRODUCTS ----------
function remember(list) { list.forEach((p) => state.byId.set(p.id, p)); }

function renderSkeleton(id, n) {
  $(id).innerHTML = Array.from({ length: n }, () => `<div class="card skeleton"></div>`).join("");
}

function emptyState(msg) { return `<p class="empty-state">${msg}</p>`; }

function cardHTML(p, isHome) {
  const off = p.mrp > p.price ? Math.round(((p.mrp - p.price) / p.mrp) * 100) : 0;
  const out = p.stock < 1;
  const wished = state.wishlist.has(p.id);
  const stockNote = out
    ? `<div class="stock-note out">Out of stock</div>`
    : p.stock <= 10 ? `<div class="stock-note low">Only ${p.stock} left!</div>` : "";
  return `
    <div class="card">
      <button class="wish-btn" data-wish="${p.id}" onclick="toggleWish(${p.id})" aria-label="Add to wishlist">${wished ? "❤️" : "🤍"}</button>
      ${off ? `<span class="off-badge">${off}% OFF</span>` : ""}
      <img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy" onclick="viewDetails(${p.id})"
           onerror="this.onerror=null;this.src='${FALLBACK_IMG}'">
      <div class="cat">${esc(p.tag)} • ${esc(p.category)}</div>
      <h3>${esc(p.name)}</h3>
      <div class="rating">${ratingText(p)}</div>
      <p>${esc(p.description)}</p>
      <div class="price">${money(p.price)} <span class="old">${money(p.mrp)}</span></div>
      ${stockNote}
      ${isHome
        ? `<button class="pink" onclick="viewDetails(${p.id})">View Details 🔍</button>`
        : `<button ${out ? "disabled" : ""} onclick="addToCart(${p.id})">${out ? "Sold Out" : "Add to Cart 🛒"}</button>
           <button class="pink" style="margin-top:8px;" onclick="viewDetails(${p.id})">View Details</button>`}
    </div>`;
}

async function loadHome() {
  try {
    const list = await api("products", { sort: "rating", limit: 4 }, { silent: true });
    remember(list);
    state.home = list;
    $("homeProducts").innerHTML = list.map((p) => cardHTML(p, true)).join("");
  } catch { $("homeProducts").innerHTML = emptyState("Couldn't load products. Check API_URL in script.js 💔"); }
}

async function loadShop() {
  try {
    const list = await api("products", { category: state.category, sort: state.sort, search: state.query }, { silent: true });
    remember(list);
    state.shop = list;
    $("shopProducts").innerHTML = list.length
      ? list.map((p) => cardHTML(p, false)).join("")
      : emptyState(`No products found${state.query ? ` for "${esc(state.query)}"` : ""} 💔`);
    $("shopCount").innerText = `${list.length} product(s)`;
    $("searchResult").innerText = state.query ? `${list.length} product(s) found for "${state.query}"` : "";
  } catch { $("shopProducts").innerHTML = emptyState("Couldn't load products. Check API_URL in script.js 💔"); }
}

function refreshCards() {
  if (state.home) $("homeProducts").innerHTML = state.home.map((p) => cardHTML(p, true)).join("");
  if (state.shop) $("shopProducts").innerHTML = state.shop.length
    ? state.shop.map((p) => cardHTML(p, false)).join("") : $("shopProducts").innerHTML;
}

async function checkLoginAndSearch() {
  if (CONFIG.LOCK_BROWSING && !requireLogin()) return;
  state.query = $("homeSearch").value.trim();
  state.category = "all";
  document.querySelectorAll(".shop-bar button").forEach((b, i) => b.classList.toggle("active", i === 0));
  renderSkeleton("shopProducts", 4);
  await loadShop();
  $("shop").scrollIntoView({ behavior: "smooth" });
}

async function filterShop(cat, btn) {
  if (CONFIG.LOCK_BROWSING && !requireLogin()) return;
  document.querySelectorAll(".shop-bar button").forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");
  state.category = cat;
  await loadShop();
}

async function changeSort(v) {
  if (CONFIG.LOCK_BROWSING && !requireLogin()) { $("sortSelect").value = state.sort; return; }
  state.sort = v;
  await loadShop();
}

// ---------- PRODUCT DETAILS + REVIEWS ----------
async function viewDetails(id) {
  if (CONFIG.LOCK_BROWSING && !requireLogin()) return;
  const p = state.byId.get(id);
  if (!p) return;
  state.current = p;
  $("mImg").src = p.image_url;
  $("mTag").innerText = `${p.tag} • ${p.category}`;
  $("mName").innerText = p.name;
  $("mRating").innerText = ratingText(p);
  $("mDesc").innerText = p.description;
  $("mPrice").innerText = money(p.price);
  $("mOld").innerText = money(p.mrp);
  $("mStock").innerText = p.stock < 1 ? "Out of stock" : p.stock <= 10 ? `Only ${p.stock} left!` : "In stock ✅";
  $("mAddBtn").disabled = $("mBuyBtn").disabled = p.stock < 1;
  $("reviewsList").innerHTML = `<p class="muted">Loading reviews…</p>`;
  $("revComment").value = "";
  openModal("detailModal");
  try {
    renderReviews(await api("product", { id }, { silent: true }));
  } catch { $("reviewsList").innerHTML = `<p class="muted">Couldn't load reviews.</p>`; }
}

function renderReviews(d) {
  state.byId.set(d.product.id, d.product);
  if (state.current?.id === d.product.id) {
    state.current = d.product;
    $("mRating").innerText = ratingText(d.product);
  }
  $("reviewsList").innerHTML = d.reviews.length
    ? d.reviews.map((r) => `
        <div class="review">
          <b>${esc(r.profiles?.name || "Customer")}</b> <span class="stars">${"⭐".repeat(r.rating)}</span>
          ${r.comment ? `<p>${esc(r.comment)}</p>` : ""}
        </div>`).join("")
    : `<p class="muted">No written reviews yet. Be the first! 💖</p>`;
}

async function submitReview() {
  if (!requireLogin() || !state.current) return;
  try {
    const d = await api("review_add", {
      product_id: state.current.id, rating: $("revRating").value, comment: $("revComment").value
    });
    renderReviews(d);
    $("revComment").value = "";
    showToast("⭐ Thanks for your review!");
    loadHome(); loadShop();
  } catch { /* toast shown */ }
}

function buyFromModal() { closeModal("detailModal"); addToCart(state.current.id); }
async function instantBuyModal() {
  closeModal("detailModal");
  if (await addToCart(state.current.id, true)) openCheckoutModal();
}

// ---------- WISHLIST ----------
async function loadWishlist(silent) {
  const list = await api("wishlist_get", {}, { silent: !!silent });
  remember(list);
  state.wishlist = new Set(list.map((p) => p.id));
  state.wishItems = list;
  $("wishCount").innerText = state.wishlist.size;
}

async function toggleWish(id) {
  if (!requireLogin()) return;
  try {
    const { wished } = await api("wishlist_toggle", { product_id: id });
    wished ? state.wishlist.add(id) : state.wishlist.delete(id);
    document.querySelectorAll(`[data-wish="${id}"]`).forEach((b) => (b.innerText = wished ? "❤️" : "🤍"));
    $("wishCount").innerText = state.wishlist.size;
    showToast(wished ? "❤️ Added to wishlist" : "💔 Removed from wishlist");
    if ($("wishModal").style.display === "flex") openWishlistModal();
  } catch { /* toast shown */ }
}

async function openWishlistModal() {
  if (!requireLogin()) return;
  openModal("wishModal");
  try { await loadWishlist(); } catch { return; }
  $("wishItemsList").innerHTML = state.wishItems.length
    ? state.wishItems.map((p) => `
        <div class="cart-item">
          <img src="${esc(p.image_url)}" alt="${esc(p.name)}">
          <div class="cart-item-info"><h4>${esc(p.name)}</h4><span>${money(p.price)}</span></div>
          <div class="qty-controls">
            <button title="Add to cart" onclick="addToCart(${p.id})">🛒</button>
            <button title="Remove" onclick="toggleWish(${p.id})">✕</button>
          </div>
        </div>`).join("")
    : `<p class="empty-state">Your wishlist is empty 🤍<br>Tap the heart on any product!</p>`;
}

// ---------- CART (all math is done on the server) ----------
function applyCart(data) {
  state.cart = data;
  if (data.coupon_error) {
    showToast("🎟️ " + data.coupon_error);
    state.coupon = null;
  } else {
    state.coupon = data.coupon || null;
  }
  updateCartUI();
  if ($("cartModal").style.display === "flex") renderCartModal();
}

async function loadCart(silent) {
  applyCart(await api("cart_get", { coupon: state.coupon }, { silent: !!silent }));
}

async function addToCart(id, quiet) {
  if (!requireLogin()) return false;
  try {
    applyCart(await api("cart_add", { product_id: id, qty: 1, coupon: state.coupon }));
    if (!quiet) showToast(`🛍️ Added "${state.byId.get(id)?.name ?? "item"}" to bag!`);
    return true;
  } catch { return false; }
}

async function changeQty(id, delta) {
  const item = state.cart.items.find((x) => x.product_id === id);
  if (!item) return;
  try {
    applyCart(await api("cart_set", { product_id: id, qty: item.qty + delta, coupon: state.coupon }));
  } catch { /* toast shown */ }
}

async function applyCoupon() {
  if (!requireLogin()) return;
  const code = $("couponInput").value.trim().toUpperCase();
  if (!code) return showToast("Enter a coupon code");
  try {
    const d = await api("cart_get", { coupon: code });
    if (d.coupon_error) return showToast("🎟️ " + d.coupon_error);
    applyCart(d);
    $("couponInput").value = "";
    showToast(`🎉 ${d.coupon} applied — you saved ${money(d.totals.discount)}`);
  } catch { /* toast shown */ }
}

function removeCoupon() { state.coupon = null; loadCart(); }

function updateCartUI() {
  const { count, totals } = state.cart;
  $("cartCount").innerText = count;
  $("cartTotal").innerText = Number(totals.total).toLocaleString("en-IN");
  $("cartBox").innerHTML = count === 0
    ? (state.session ? "🛒 Your Beauty Bag is Empty — Start Adding Goodies!" : "🛒 Cart is Empty — Login and Add Products")
    : `✅ Beauty Bag: ${count} item(s) | Total ${money(totals.total)}`;
}

async function openCartModal() {
  if (!requireLogin()) return;
  renderCartModal();
  openModal("cartModal");
  loadCoupons();
  loadCart(true).catch(() => {});
}

async function loadCoupons() {
  if (!state.couponList) {
    try { state.couponList = await api("coupons", {}, { silent: true }); } catch { state.couponList = []; }
  }
  $("couponChips").innerHTML = state.couponList
    .map((c) => `<span class="chip" title="${esc(c.description)}" onclick="$('couponInput').value='${esc(c.code)}';applyCoupon()">${esc(c.code)}</span>`)
    .join("");
}

function renderCartModal() {
  const { items, totals, count } = state.cart;
  const listEl = $("cartItemsList");

  $("modalSubtotal").innerText = money(totals.subtotal);
  $("modalGrandTotal").innerText = money(totals.total);
  $("modalDelivery").innerText = totals.delivery_fee ? money(totals.delivery_fee) : "FREE ✨";
  $("modalDelivery").style.color = totals.delivery_fee ? "#555" : "#16a34a";
  $("discountRow").style.display = totals.discount ? "flex" : "none";
  $("discountLabel").innerHTML = `Coupon <b>${esc(totals.coupon)}</b> <a href="#" onclick="removeCoupon();return false;" style="color:#dc2626;font-size:12px;">remove</a>`;
  $("modalDiscount").innerText = "-" + money(totals.discount);

  const left = 499 - (totals.subtotal - totals.discount);
  $("freeShipNote").innerText = count && left > 0 ? `🚚 Add ${money(left)} more for FREE delivery` : "";

  if (!count) {
    listEl.innerHTML = `<p class="empty-state">Your bag is empty 💔 Add some makeup!</p>`;
    return;
  }
  listEl.innerHTML = items.map((i) => `
    <div class="cart-item">
      <img src="${esc(i.image_url)}" alt="${esc(i.name)}">
      <div class="cart-item-info">
        <h4>${esc(i.name)}</h4>
        <span>${money(i.price)} × ${i.qty} = ${money(i.price * i.qty)}</span>
      </div>
      <div class="qty-controls">
        <button onclick="changeQty(${i.product_id}, -1)">−</button>
        <b>${i.qty}</b>
        <button onclick="changeQty(${i.product_id}, 1)">+</button>
      </div>
    </div>`).join("");
}

// ---------- CHECKOUT ----------
function openCheckoutModal() {
  if (!requireLogin()) return;
  if (state.cart.count === 0) return showToast("⚠️ Your cart is empty! Add products first.");
  const t = state.cart.totals;
  $("checkoutPayable").innerText = money(t.total);
  $("checkoutSaving").innerText = t.discount ? `  (you save ${money(t.discount)} with ${t.coupon})` : "";
  $("custName").value = $("custName").value || state.profile.name || "";
  $("custPhone").value = $("custPhone").value || state.profile.phone || "";
  $("custAddress").value = $("custAddress").value || state.profile.address || "";
  openModal("checkoutModal");
}

async function placeOrder() {
  const name = $("custName").value.trim();
  const phone = $("custPhone").value.trim();
  const address = $("custAddress").value.trim();
  const payment = $("payMethod").value;

  if (!name || !/^[6-9]\d{9}$/.test(phone) || !address) {
    return showToast("❌ Fill Name, a valid 10-digit Phone & Address!");
  }
  const btn = $("placeBtn");
  btn.disabled = true; btn.innerText = "Placing order…";
  try {
    const o = await api("order_place", { name, phone, address, payment, coupon: state.coupon });
    state.lastOrderId = o.id;
    $("confId").innerText = o.id;
    $("confTotal").innerText = money(o.total);
    $("confPay").innerText = o.payment;
    closeModal("checkoutModal");
    openModal("confirmModal");
    state.coupon = null;
    state.profile = { ...state.profile, name: state.profile.name, phone, address };
    await loadCart(true);
    loadShop(); loadHome(); // stock changed
    if (state.stats) state.stats.orders++;
  } catch { /* toast shown */ }
  finally { btn.disabled = false; btn.innerText = "Confirm & Place Order 💖"; }
}

function closeConfirmAndTrack() {
  closeModal("confirmModal");
  openTrackModal();
  $("trackInput").value = state.lastOrderId;
  trackOrder();
}

// ---------- ORDERS & TRACKING ----------
const STEPS = [
  [1, "✅", "Order Confirmed", "Your order has been placed"],
  [2, "📦", "Packed", "Packed with love in Blushverse warehouse"],
  [3, "🚚", "Shipped - Out for Delivery", "Your beauty package is on the way"],
  [4, "🏠", "Delivered", "Expected in 2–3 days"]
];

function orderCard(o) {
  const cancelled = o.step === 0;
  const date = new Date(o.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  const items = (o.order_items || []).map((i) => `${esc(i.name)} (x${i.qty})`).join(", ");
  const timeline = cancelled
    ? `<div class="track-step cancelled">❌ <div><b>Order Cancelled</b><br><small>Stock released, refund (if paid) in 3–5 days</small></div></div>`
    : STEPS.map(([n, ic, t, s]) =>
        `<div class="track-step ${o.step >= n ? "done" : ""}">${ic} <div><b>${t}</b><br><small>${s}</small></div></div>`).join("");
  return `
    <div class="track-card ${cancelled ? "is-cancelled" : ""}">
      <p class="tc-head"><b>Order ID: ${esc(o.id)}</b> <span class="tc-status ${cancelled ? "bad" : ""}">● ${esc(o.status)}</span></p>
      <p class="tc-meta">${date} • ${items}<br>
        Total: <b>${money(o.total)}</b> (${esc(o.payment_method)})
        ${o.discount ? ` • Saved ${money(o.discount)} with ${esc(o.coupon_code)}` : ""}</p>
      ${timeline}
      <div class="tc-actions">
        ${o.step >= 1 && o.step <= 2 ? `<button class="btn-outline" onclick="cancelOrder('${esc(o.id)}')">Cancel Order</button>` : ""}
        ${o.step >= 1 && o.step <= 3 ? `<button class="btn-dark" onclick="advanceOrder('${esc(o.id)}')">⏩ Demo: Next Step</button>` : ""}
      </div>
    </div>`;
}

async function openTrackModal() {
  if (!requireLogin()) return;
  openModal("trackModal");
  await loadOrders();
}

async function loadOrders() {
  $("ordersList").innerHTML = `<p class="muted">Loading your orders…</p>`;
  try {
    const list = await api("orders_list", {}, { silent: true });
    $("ordersList").innerHTML = list.length
      ? list.map(orderCard).join("")
      : emptyState("No orders yet 🛍️ Your first order will show up here!");
  } catch { $("ordersList").innerHTML = emptyState("Couldn't load orders."); }
}

async function trackOrder() {
  const id = $("trackInput").value.trim().toUpperCase();
  const box = $("trackResult");
  if (!id) { box.innerHTML = `<p class="err-text">Please enter an Order ID</p>`; return; }
  try {
    const o = await api("order_track", { id }, { silent: true });
    box.dataset.id = o.id;
    box.innerHTML = orderCard(o);
  } catch (e) {
    box.dataset.id = "";
    box.innerHTML = `<p class="err-text">❌ ${esc(e.message)}</p>`;
  }
}

async function afterOrderChange() {
  await loadOrders();
  if ($("trackResult").dataset.id) await trackOrder();
}

async function cancelOrder(id) {
  if (!confirm(`Cancel order ${id}?`)) return;
  try {
    await api("order_cancel", { id });
    showToast("Order cancelled");
    await afterOrderChange();
    loadShop(); loadHome();
  } catch { /* toast shown */ }
}

async function advanceOrder(id) {
  try {
    const r = await api("demo_advance", { id });
    showToast(`📦 ${r.status}`);
    await afterOrderChange();
  } catch { /* toast shown */ }
}
