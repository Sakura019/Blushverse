const CONFIG = {
  // Connected to your Supabase project (calls the "api" edge function)
  API_URL: "https://udaksxgjcsvbpkcgyiid.supabase.co/functions/v1/blushverse-api",
  LOCK_BROWSING: false // false = anyone can search, filter & sort; login is only needed to buy. (true = lock them)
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
  renderSkeleton("bvHomeProducts", 4);
  renderSkeleton("bvShopProducts", 8);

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
  const t = $("bvToast");
  t.innerText = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2800);
}
function openModal(id) { $(id).style.display = "flex"; }
function closeModal(id) { $(id).style.display = "none"; }

function requireLogin() {
  if (!state.session) { openModal("bvLockScreen"); return false; }
  return true;
}
function goLogin() { closeModal("bvLockScreen"); openLoginModal(); }

// ---------- AUTH ----------
function openLoginModal() { updateAuthUI(); openModal("bvLoginModal"); }

function setAuthTab(mode) {
  state.authMode = mode;
  $("bvTabLogin").classList.toggle("active", mode === "login");
  $("bvTabSignup").classList.toggle("active", mode === "signup");
  $("bvAuthName").style.display = mode === "signup" ? "block" : "none";
  $("bvAuthSubmit").innerText = mode === "signup" ? "Create Account 🎀" : "Login ✨";
  $("bvPass").autocomplete = mode === "signup" ? "new-password" : "current-password";
  $("bvLoginMsg").innerText = "";
}

async function submitAuth() {
  const email = $("bvEmail").value.trim();
  const password = $("bvPass").value;
  const msg = $("bvLoginMsg");
  msg.style.color = "#dc2626";

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || password.length < 6) {
    msg.innerText = "❌ Enter a valid email and a 6+ character password";
    return;
  }
  const btn = $("bvAuthSubmit");
  btn.disabled = true;
  msg.innerText = "";
  try {
    const action = state.authMode === "signup" ? "register" : "login";
    const d = await api(action, { email, password, name: $("bvAuthName").value.trim() }, { silent: true });
    saveSession(d.session, d.user);
    $("bvPass").value = "";
    closeModal("bvLockScreen");
    closeModal("bvLoginModal");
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
  closeModal("bvLoginModal");
  updateAuthUI();
  updateCartUI();
  refreshCards();
  showToast("Logged out successfully 👋");
}

function updateAuthUI() {
  const u = state.user;
  const hint = $("bvHeroLockHint");
  $("bvAuthView").style.display = u ? "none" : "block";
  $("bvAccountView").style.display = u ? "block" : "none";
  $("bvWishCount").innerText = state.wishlist.size;

  if (u) {
    $("bvNavLoginBtn").innerText = `Hi, ${u.name} 💖`;
    hint.innerText = `✨ Logged in as ${u.name} — All features unlocked!`;
    hint.style.color = "#16a34a";
    $("bvAccHello").innerText = `Welcome Back, ${u.name}!`;
    $("bvAccEmail").innerText = u.email;
    $("bvAccName").value = state.profile.name ?? u.name ?? "";
    $("bvAccPhone").value = state.profile.phone ?? "";
    $("bvAccAddress").value = state.profile.address ?? "";
    $("bvAccOrders").innerText = state.stats?.orders ?? 0;
    $("bvAccWish").innerText = state.wishlist.size;
  } else {
    $("bvNavLoginBtn").innerText = "Login 💖";
    hint.innerText = "🔒 Login is required to add to cart & buy — search and details are open to everyone";
    hint.style.color = "";
  }
}

async function saveProfile() {
  try {
    const p = await api("update_profile", {
      name: $("bvAccName").value, phone: $("bvAccPhone").value, address: $("bvAccAddress").value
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
    $("bvHomeProducts").innerHTML = list.map((p) => cardHTML(p, true)).join("");
  } catch { $("bvHomeProducts").innerHTML = emptyState("Couldn't load products. Check API_URL in script.js 💔"); }
}

async function loadShop() {
  try {
    const list = await api("products", { category: state.category, sort: state.sort, search: state.query }, { silent: true });
    remember(list);
    state.shop = list;
    $("bvShopProducts").innerHTML = list.length
      ? list.map((p) => cardHTML(p, false)).join("")
      : emptyState(`No products found${state.query ? ` for "${esc(state.query)}"` : ""} 💔`);
    $("bvShopCount").innerText = `${list.length} product(s)`;
    $("bvSearchResult").innerText = state.query ? `${list.length} product(s) found for "${state.query}"` : "";
  } catch { $("bvShopProducts").innerHTML = emptyState("Couldn't load products. Check API_URL in script.js 💔"); }
}

function refreshCards() {
  if (state.home) $("bvHomeProducts").innerHTML = state.home.map((p) => cardHTML(p, true)).join("");
  if (state.shop) $("bvShopProducts").innerHTML = state.shop.length
    ? state.shop.map((p) => cardHTML(p, false)).join("") : $("bvShopProducts").innerHTML;
}

async function checkLoginAndSearch() {
  if (CONFIG.LOCK_BROWSING && !requireLogin()) return;
  state.query = $("bvHomeSearch").value.trim();
  state.category = "all";
  document.querySelectorAll(".shop-bar button").forEach((b, i) => b.classList.toggle("active", i === 0));
  renderSkeleton("bvShopProducts", 4);
  await loadShop();
  $("bvShop").scrollIntoView({ behavior: "smooth" });
}

async function filterShop(cat, btn) {
  if (CONFIG.LOCK_BROWSING && !requireLogin()) return;
  document.querySelectorAll(".shop-bar button").forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");
  state.category = cat;
  await loadShop();
}

async function changeSort(v) {
  if (CONFIG.LOCK_BROWSING && !requireLogin()) { $("bvSortSelect").value = state.sort; return; }
  state.sort = v;
  await loadShop();
}

// ---------- PRODUCT DETAILS + REVIEWS ----------
async function viewDetails(id) {
  // details are public: no login needed to look at a product
  const p = state.byId.get(id);
  if (!p) return;
  state.current = p;
  $("bvMImg").src = p.image_url;
  $("bvMTag").innerText = `${p.tag} • ${p.category}`;
  $("bvMName").innerText = p.name;
  $("bvMRating").innerText = ratingText(p);
  $("bvMDesc").innerText = p.description;
  $("bvMPrice").innerText = money(p.price);
  $("bvMOld").innerText = money(p.mrp);
  $("bvMStock").innerText = p.stock < 1 ? "Out of stock" : p.stock <= 10 ? `Only ${p.stock} left!` : "In stock ✅";
  $("bvMAddBtn").disabled = $("bvMBuyBtn").disabled = p.stock < 1;
  $("bvReviewsList").innerHTML = `<p class="muted">Loading reviews…</p>`;
  $("bvRevComment").value = "";
  openModal("bvDetailModal");
  try {
    renderReviews(await api("product", { id }, { silent: true }));
  } catch { $("bvReviewsList").innerHTML = `<p class="muted">Couldn't load reviews.</p>`; }
}

function renderReviews(d) {
  state.byId.set(d.product.id, d.product);
  if (state.current?.id === d.product.id) {
    state.current = d.product;
    $("bvMRating").innerText = ratingText(d.product);
  }
  $("bvReviewsList").innerHTML = d.reviews.length
    ? d.reviews.map((r) => `
        <div class="review">
          <b>${esc(r.profiles?.name || "Customer")}</b> <span class="stars">${"⭐".repeat(r.rating)}</span>
          ${r.comment ? `<p>${esc(r.comment)}</p>` : ""}
        </div>`).join("")
    : `<p class="muted">No written reviews yet. Be the first! 💖</p>`;
}

async function submitReview() {
  if (!state.session) { closeModal("bvDetailModal"); requireLogin(); return; }
  if (!state.current) return;
  try {
    const d = await api("review_add", {
      product_id: state.current.id, rating: $("bvRevRating").value, comment: $("bvRevComment").value
    });
    renderReviews(d);
    $("bvRevComment").value = "";
    showToast("⭐ Thanks for your review!");
    loadHome(); loadShop();
  } catch { /* toast shown */ }
}

function buyFromModal() { closeModal("bvDetailModal"); addToCart(state.current.id); }
async function instantBuyModal() {
  closeModal("bvDetailModal");
  if (await addToCart(state.current.id, true)) openCheckoutModal();
}

// ---------- WISHLIST ----------
async function loadWishlist(silent) {
  const list = await api("wishlist_get", {}, { silent: !!silent });
  remember(list);
  state.wishlist = new Set(list.map((p) => p.id));
  state.wishItems = list;
  $("bvWishCount").innerText = state.wishlist.size;
}

async function toggleWish(id) {
  if (!requireLogin()) return;
  try {
    const { wished } = await api("wishlist_toggle", { product_id: id });
    wished ? state.wishlist.add(id) : state.wishlist.delete(id);
    document.querySelectorAll(`[data-wish="${id}"]`).forEach((b) => (b.innerText = wished ? "❤️" : "🤍"));
    $("bvWishCount").innerText = state.wishlist.size;
    showToast(wished ? "❤️ Added to wishlist" : "💔 Removed from wishlist");
    if ($("bvWishModal").style.display === "flex") openWishlistModal();
  } catch { /* toast shown */ }
}

async function openWishlistModal() {
  if (!requireLogin()) return;
  openModal("bvWishModal");
  try { await loadWishlist(); } catch { return; }
  $("bvWishItemsList").innerHTML = state.wishItems.length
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
  if ($("bvCartModal").style.display === "flex") renderCartModal();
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
  const code = $("bvCouponInput").value.trim().toUpperCase();
  if (!code) return showToast("Enter a coupon code");
  try {
    const d = await api("cart_get", { coupon: code });
    if (d.coupon_error) return showToast("🎟️ " + d.coupon_error);
    applyCart(d);
    $("bvCouponInput").value = "";
    showToast(`🎉 ${d.coupon} applied — you saved ${money(d.totals.discount)}`);
  } catch { /* toast shown */ }
}

function removeCoupon() { state.coupon = null; loadCart(); }

function updateCartUI() {
  const { count, totals } = state.cart;
  $("bvCartCount").innerText = count;
  $("bvCartTotal").innerText = Number(totals.total).toLocaleString("en-IN");
  $("bvCartBox").innerHTML = count === 0
    ? (state.session ? "🛒 Your Beauty Bag is Empty — Start Adding Goodies!" : "🛒 Cart is Empty — Login and Add Products")
    : `✅ Beauty Bag: ${count} item(s) | Total ${money(totals.total)}`;
}

async function openCartModal() {
  if (!requireLogin()) return;
  renderCartModal();
  openModal("bvCartModal");
  loadCoupons();
  loadCart(true).catch(() => {});
}

async function loadCoupons() {
  if (!state.couponList) {
    try { state.couponList = await api("coupons", {}, { silent: true }); } catch { state.couponList = []; }
  }
  $("bvCouponChips").innerHTML = state.couponList
    .map((c) => `<span class="chip" title="${esc(c.description)}" onclick="$('bvCouponInput').value='${esc(c.code)}';applyCoupon()">${esc(c.code)}</span>`)
    .join("");
}

function renderCartModal() {
  const { items, totals, count } = state.cart;
  const listEl = $("bvCartItemsList");

  $("bvModalSubtotal").innerText = money(totals.subtotal);
  $("bvModalGrandTotal").innerText = money(totals.total);
  $("bvModalDelivery").innerText = totals.delivery_fee ? money(totals.delivery_fee) : "FREE ✨";
  $("bvModalDelivery").style.color = totals.delivery_fee ? "var(--text-soft)" : "#16a34a";
  $("bvDiscountRow").style.display = totals.discount ? "flex" : "none";
  $("bvDiscountLabel").innerHTML = `Coupon <b>${esc(totals.coupon)}</b> <a href="#" onclick="removeCoupon();return false;" style="color:#dc2626;font-size:12px;">remove</a>`;
  $("bvModalDiscount").innerText = "-" + money(totals.discount);

  const left = 499 - (totals.subtotal - totals.discount);
  $("bvFreeShipNote").innerText = count && left > 0 ? `🚚 Add ${money(left)} more for FREE delivery` : "";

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
  $("bvCheckoutPayable").innerText = money(t.total);
  $("bvCheckoutSaving").innerText = t.discount ? `  (you save ${money(t.discount)} with ${t.coupon})` : "";
  $("bvCustName").value = $("bvCustName").value || state.profile.name || "";
  $("bvCustPhone").value = $("bvCustPhone").value || state.profile.phone || "";
  $("bvCustAddress").value = $("bvCustAddress").value || state.profile.address || "";
  openModal("bvCheckoutModal");
}

async function placeOrder() {
  const name = $("bvCustName").value.trim();
  const phone = $("bvCustPhone").value.trim();
  const address = $("bvCustAddress").value.trim();
  const payment = $("bvPayMethod").value;

  if (!name || !/^[6-9]\d{9}$/.test(phone) || !address) {
    return showToast("❌ Fill Name, a valid 10-digit Phone & Address!");
  }
  const btn = $("bvPlaceBtn");
  btn.disabled = true; btn.innerText = "Placing order…";
  try {
    const o = await api("order_place", { name, phone, address, payment, coupon: state.coupon });
    state.lastOrderId = o.id;
    $("bvConfId").innerText = o.id;
    $("bvConfTotal").innerText = money(o.total);
    $("bvConfPay").innerText = o.payment;
    closeModal("bvCheckoutModal");
    openModal("bvConfirmModal");
    state.coupon = null;
    state.profile = { ...state.profile, name: state.profile.name, phone, address };
    await loadCart(true);
    loadShop(); loadHome(); // stock changed
    if (state.stats) state.stats.orders++;
  } catch { /* toast shown */ }
  finally { btn.disabled = false; btn.innerText = "Confirm & Place Order 💖"; }
}

function closeConfirmAndTrack() {
  closeModal("bvConfirmModal");
  openTrackModal();
  $("bvTrackInput").value = state.lastOrderId;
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
  openModal("bvTrackModal");
  await loadOrders();
}

async function loadOrders() {
  $("bvOrdersList").innerHTML = `<p class="muted">Loading your orders…</p>`;
  try {
    const list = await api("orders_list", {}, { silent: true });
    $("bvOrdersList").innerHTML = list.length
      ? list.map(orderCard).join("")
      : emptyState("No orders yet 🛍️ Your first order will show up here!");
  } catch { $("bvOrdersList").innerHTML = emptyState("Couldn't load orders."); }
}

async function trackOrder() {
  const id = $("bvTrackInput").value.trim().toUpperCase();
  const box = $("bvTrackResult");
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
  if ($("bvTrackResult").dataset.id) await trackOrder();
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


// ---------- THEME (light / dark) ----------
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  const btn = $("bvThemeToggle");
  if (btn) {
    const dark = theme === "dark";
    btn.textContent = dark ? "☀️" : "🌙";
    btn.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
  }
}
function toggleTheme() {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
  applyTheme(next);
  try { localStorage.setItem("bv_theme", next); } catch { /* storage blocked */ }
  showToast(next === "dark" ? "Dark mode on 🌙" : "Light mode on ☀️");
}
window.addEventListener("DOMContentLoaded", () => applyTheme(document.documentElement.getAttribute("data-theme") || "light"));
// follow system changes only if the user never picked a theme manually
if (window.matchMedia) {
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
    if (!localStorage.getItem("bv_theme")) applyTheme(e.matches ? "dark" : "light");
  });
}

// ---------- MOBILE HAMBURGER MENU ----------
function setMenu(open) {
  const nav = document.querySelector("nav");
  const btn = $("bvHamburger");
  if (!nav || !btn) return;
  nav.classList.toggle("menu-open", open);
  btn.setAttribute("aria-expanded", String(open));
  btn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
}
function toggleMenu() {
  setMenu(!document.querySelector("nav").classList.contains("menu-open"));
}
document.addEventListener("click", (e) => {
  const nav = document.querySelector("nav");
  if (!nav || !nav.classList.contains("menu-open")) return;
  const item = e.target.closest(".nav-links a, .nav-links button");
  // close after picking an item (but keep open when switching theme), or when tapping outside
  if ((item && !item.classList.contains("theme-toggle")) || !nav.contains(e.target)) setMenu(false);
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });
window.addEventListener("resize", () => { if (window.innerWidth > 768) setMenu(false); });

// ---------- FOOTER: shop shortcuts ----------
function footerShop(cat) {
  const btn = document.querySelector(`.shop-bar button[onclick*="'${cat}'"]`);
  if (btn) btn.click();
  $("bvShop").scrollIntoView({ behavior: "smooth" });
}

// ---------- COMING SOON BANNER ----------
let csTimer;
function showComingSoon(name, kind) {
  $("bvCsMsg").textContent = kind === "social"
    ? `Our ${name} page is launching soon — stay tuned! 💖`
    : `${name} is on its way — check back soon! 💖`;
  $("bvComingSoon").classList.add("show");
  clearTimeout(csTimer);
  csTimer = setTimeout(hideComingSoon, 3800);
}
function hideComingSoon() { $("bvComingSoon").classList.remove("show"); }
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-cs]");
  if (!el) return;
  e.preventDefault();
  showComingSoon(el.dataset.cs, el.dataset.csKind);
});
