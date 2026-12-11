// PRODUCT CATALOG
const products = [
  {
    id: 1,
    name: "Velvet Matte Lipstick",
    cat: "Makeup",
    img: "https://images.unsplash.com/photo-1586495777744-4413f21062fa?w=600&q=80",
    price: 499,
    old: 899,
    rating: "⭐ 4.9 (1.2k)",
    desc: "Long-lasting 12-hour wear with a weightless, soft velvet matte finish.",
    tag: "BEST SELLER"
  },
  {
    id: 2,
    name: "Glow Vitamin C Serum",
    cat: "Skincare",
    img: "https://images.unsplash.com/photo-1620916566398-39f1143ab7be?w=600&q=80",
    price: 799,
    old: 1299,
    rating: "⭐ 4.8 (940)",
    desc: "Instant glass-skin glow. Brightens dull skin and fades dark spots.",
    tag: "NEW"
  },
  {
    id: 3,
    name: "Blush Palette - 6 Shades",
    cat: "Makeup",
    img: "https://images.unsplash.com/photo-1596462502278-27bfdc403348?w=600&q=80",
    price: 999,
    old: 1499,
    rating: "⭐ 4.9 (810)",
    desc: "Silky buildable pigments for a natural flushed pink glow.",
    tag: "TRENDING"
  },
  {
    id: 4,
    name: "Waterproof Sky Mascara",
    cat: "Eyes",
    img: "https://images.unsplash.com/photo-1512496015851-a90fb38ba796?w=600&q=80",
    price: 449,
    old: 699,
    rating: "⭐ 4.7 (650)",
    desc: "Extreme volume + length. 100% waterproof & smudge-proof formula.",
    tag: "HOT"
  },
  {
    id: 5,
    name: "Rose Gold Highlighter",
    cat: "Makeup",
    img: "https://images.unsplash.com/photo-1522335789203-aabd1fc54bc9?w=600&q=80",
    price: 599,
    old: 999,
    rating: "⭐ 4.8 (520)",
    desc: "Micro-shimmer party glow with a smooth dewy finish.",
    tag: "PARTY"
  },
  {
    id: 6,
    name: "Hydra Face Moisturizer",
    cat: "Skincare",
    img: "https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=600&q=80",
    price: 399,
    old: 599,
    rating: "⭐ 4.8 (1.1k)",
    desc: "Hyaluronic acid gel cream for dry & oily skin. 24-hr hydration.",
    tag: "DAILY"
  },
  {
    id: 7,
    name: "Nude & Glam Eyeshadow",
    cat: "Eyes",
    img: "https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?w=600&q=80",
    price: 899,
    old: 1399,
    rating: "⭐ 4.9 (730)",
    desc: "18 ultra-pigmented colors — blendable mattes + metallic shimmers.",
    tag: "PREMIUM"
  },
  {
    id: 8,
    name: "Juicy Lip Gloss - Pink",
    cat: "Makeup",
    img: "https://images.unsplash.com/photo-1556228720-195a672e8a03?w=600&q=80",
    price: 299,
    old: 499,
    rating: "⭐ 4.7 (890)",
    desc: "Non-sticky, mirror-shine lip gloss infused with jojoba oil.",
    tag: "CUTE"
  }
];

// LOCAL STORAGE STATE (NO BACKEND NEEDED)
let userSession = JSON.parse(localStorage.getItem("blush_user")) || null;
let cart = JSON.parse(localStorage.getItem("blush_cart")) || [];
let orders = JSON.parse(localStorage.getItem("blush_orders")) || {
  BLUSH1234: {
    id: "BLUSH1234",
    status: "Shipped - Out for Delivery",
    step: 3,
    total: 1298,
    payment: "UPI",
    items: "Velvet Matte Lipstick, Glow Vitamin C Serum"
  }
};

let currentProduct = null;
let lastOrderId = "BLUSH1234";

// INITIALIZE PAGE
window.addEventListener("DOMContentLoaded", () => {
  renderHome(products);
  renderShop(products);
  updateCartUI();
  updateAuthUI();
});

// TOAST NOTIFICATION
function showToast(msg) {
  const toast = document.getElementById("toast");
  toast.innerText = msg;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2600);
}

// POPUP MODALS FOR LOGIN & TRACK ORDER
function openLoginModal() {
  updateAuthUI();
  document.getElementById("loginModal").style.display = "flex";
}

function openTrackModal() {
  document.getElementById("trackModal").style.display = "flex";
}

// AUTH CHECK & UI
function requireLogin() {
  if (!userSession) {
    document.getElementById("lockScreen").style.display = "flex";
    return false;
  }
  return true;
}

function goLogin() {
  closeModal("lockScreen");
  openLoginModal();
}

function updateAuthUI() {
  const navBtn = document.getElementById("navLoginBtn");
  const hint = document.getElementById("heroLockHint");
  const loginModalContent = document.getElementById("loginModalContent");

  if (userSession) {
    navBtn.innerText = `Hi, ${userSession.name} 💖`;
    hint.innerText = `✨ Logged in as ${userSession.name} — All features unlocked!`;
    hint.style.color = "#16a34a";

    loginModalContent.innerHTML = `
      <span class="close-x" onclick="closeModal('loginModal')">✕</span>
      <div class="emoji-lg">💖</div>
      <h2>Welcome Back, ${userSession.name}!</h2>
      <p class="box-sub">Logged in via ${userSession.method}</p>
      <div class="confirm-card">
        <p>Status: <b style="color:#16a34a;">● Active Member</b></p>
        <p>Saved Orders: <b>${Object.keys(orders).length}</b></p>
      </div>
      <button class="btn-outline full-w" onclick="logoutUser()">Logout 🚪</button>
    `;
  }
}

function doLogin() {
  const email = document.getElementById("email").value.trim();
  const pass = document.getElementById("pass").value.trim();
  const msg = document.getElementById("loginMsg");

  if (!email.includes("@") || pass.length < 6) {
    msg.style.color = "#dc2626";
    msg.innerText = "❌ Please enter a valid Email and 6+ character Password";
    return;
  }

  const username = email.split("@")[0];
  userSession = { name: username, method: "Email" };
  localStorage.setItem("blush_user", JSON.stringify(userSession));
  closeModal("lockScreen");
  closeModal("loginModal");
  updateAuthUI();
  updateCartUI();
  showToast(`✅ Welcome to Blushverse, ${username}! 💖`);
}

function loginWith(provider) {
  userSession = { name: "GlowQueen", method: provider };
  localStorage.setItem("blush_user", JSON.stringify(userSession));
  closeModal("lockScreen");
  closeModal("loginModal");
  updateAuthUI();
  updateCartUI();
  showToast(`✅ Logged in with ${provider}! 💖`);
}

function logoutUser() {
  localStorage.removeItem("blush_user");
  userSession = null;
  closeModal("loginModal");
  showToast("Logged out successfully 👋");
  setTimeout(() => location.reload(), 500);
}

// RENDER PRODUCTS
function cardHTML(p, isHome) {
  return `
    <div class="card">
      <img src="${p.img}" alt="${p.name}" onclick="viewDetails(${p.id})"
           onerror="this.src='https://images.unsplash.com/photo-1512496015851-a90fb38ba796?w=600&q=80'">
      <div class="cat">${p.tag} • ${p.cat}</div>
      <h3>${p.name}</h3>
      <div class="rating">${p.rating}</div>
      <p>${p.desc}</p>
      <div class="price">₹${p.price} <span class="old">₹${p.old}</span></div>
      ${
        isHome
          ? `<button class="pink" onclick="viewDetails(${p.id})">View Details 🔍</button>`
          : `<button onclick="addToCart(${p.id})">Add to Cart 🛒</button>
             <button class="pink" style="margin-top:8px;" onclick="viewDetails(${p.id})">View Details</button>`
      }
    </div>
  `;
}

function renderHome(list) {
  document.getElementById("homeProducts").innerHTML = list
    .slice(0, 4)
    .map((p) => cardHTML(p, true))
    .join("");
}

function renderShop(list) {
  document.getElementById("shopProducts").innerHTML = list
    .map((p) => cardHTML(p, false))
    .join("");
}

// SEARCH & FILTER
function checkLoginAndSearch() {
  if (!requireLogin()) return;
  const q = document.getElementById("homeSearch").value.trim().toLowerCase();
  const filtered = products.filter(
    (p) => p.name.toLowerCase().includes(q) || p.cat.toLowerCase().includes(q)
  );
  document.getElementById("searchResult").innerText = q
    ? `${filtered.length} product(s) found for "${q}"`
    : "";
  renderHome(filtered.length ? filtered : products);
}

function filterShop(cat, btn) {
  if (!requireLogin()) return;
  document.querySelectorAll(".shop-bar button").forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");
  renderShop(cat === "all" ? products : products.filter((p) => p.cat === cat));
}

// PRODUCT DETAILS MODAL
function viewDetails(id) {
  if (!requireLogin()) return;
  const p = products.find((x) => x.id === id);
  currentProduct = p;
  document.getElementById("mImg").src = p.img;
  document.getElementById("mTag").innerText = `${p.tag} • ${p.cat}`;
  document.getElementById("mName").innerText = p.name;
  document.getElementById("mRating").innerText = p.rating;
  document.getElementById("mDesc").innerText = p.desc;
  document.getElementById("mPrice").innerText = "₹" + p.price;
  document.getElementById("mOld").innerText = "₹" + p.old;
  document.getElementById("detailModal").style.display = "flex";
}

function closeModal(id) {
  document.getElementById(id).style.display = "none";
}

function buyFromModal() {
  closeModal("detailModal");
  addToCart(currentProduct.id);
}

function instantBuyModal() {
  closeModal("detailModal");
  addToCart(currentProduct.id);
  openCheckoutModal();
}

// CART LOGIC (WITH QUANTITIES & LOCALSTORAGE)
function saveCart() {
  localStorage.setItem("blush_cart", JSON.stringify(cart));
  updateCartUI();
}

function addToCart(id) {
  if (!requireLogin()) return;
  const product = products.find((x) => x.id === id);
  const existing = cart.find((item) => item.id === id);

  if (existing) {
    existing.qty += 1;
  } else {
    cart.push({ ...product, qty: 1 });
  }

  saveCart();
  showToast(`🛍️ Added "${product.name}" to bag!`);
}

function changeQty(id, delta) {
  const item = cart.find((x) => x.id === id);
  if (!item) return;

  item.qty += delta;
  if (item.qty <= 0) {
    cart = cart.filter((x) => x.id !== id);
  }
  saveCart();
  renderCartModal();
}

function getCartTotals() {
  const count = cart.reduce((sum, item) => sum + item.qty, 0);
  const total = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  return { count, total };
}

function updateCartUI() {
  const { count, total } = getCartTotals();
  document.getElementById("cartCount").innerText = count;
  document.getElementById("cartTotal").innerText = total;

  const cartBox = document.getElementById("cartBox");
  if (count === 0) {
    cartBox.innerHTML = userSession
      ? "🛒 Your Beauty Bag is Empty — Start Adding Goodies!"
      : "🛒 Cart is Empty — Login and Add Products";
  } else {
    cartBox.innerHTML = `✅ Beauty Bag: ${count} item(s) | Total ₹${total}`;
  }
}

function openCartModal() {
  if (!requireLogin()) return;
  renderCartModal();
  document.getElementById("cartModal").style.display = "flex";
}

function renderCartModal() {
  const listEl = document.getElementById("cartItemsList");
  const { count, total } = getCartTotals();

  document.getElementById("modalSubtotal").innerText = "₹" + total;
  document.getElementById("modalGrandTotal").innerText = "₹" + total;

  if (count === 0) {
    listEl.innerHTML = `<p style="text-align:center;color:#888;padding:24px 0;">Your bag is empty 💔 Add some makeup!</p>`;
    return;
  }

  listEl.innerHTML = cart
    .map(
      (item) => `
      <div class="cart-item">
        <img src="${item.img}" alt="${item.name}">
        <div class="cart-item-info">
          <h4>${item.name}</h4>
          <span>₹${item.price} × ${item.qty} = ₹${item.price * item.qty}</span>
        </div>
        <div class="qty-controls">
          <button onclick="changeQty(${item.id}, -1)">−</button>
          <b>${item.qty}</b>
          <button onclick="changeQty(${item.id}, 1)">+</button>
        </div>
      </div>
    `
    )
    .join("");
}

// CHECKOUT & ORDER PLACEMENT
function openCheckoutModal() {
  if (!requireLogin()) return;
  const { count, total } = getCartTotals();
  if (count === 0) {
    showToast("⚠️ Your cart is empty! Add products first.");
    return;
  }
  document.getElementById("checkoutPayable").innerText = "₹" + total;
  document.getElementById("checkoutModal").style.display = "flex";
}

function placeOrder() {
  const name = document.getElementById("custName").value.trim();
  const phone = document.getElementById("custPhone").value.trim();
  const address = document.getElementById("custAddress").value.trim();
  const payMethod = document.getElementById("payMethod").value;

  if (!name || phone.length < 10 || !address) {
    showToast("❌ Please fill Name, 10-digit Phone & Address!");
    return;
  }

  const { total } = getCartTotals();
  lastOrderId = "BLUSH" + Math.floor(1000 + Math.random() * 9000);

  orders[lastOrderId] = {
    id: lastOrderId,
    status: "Order Confirmed & Preparing",
    step: 1,
    total: total,
    payment: payMethod,
    customer: name,
    items: cart.map((i) => `${i.name} (x${i.qty})`).join(", ")
  };
  localStorage.setItem("blush_orders", JSON.stringify(orders));
  fetch("https://blushverse-backend.onrender.com/api/orders", {method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify(orders[lastOrderId])}).catch(()=>{});

  document.getElementById("confId").innerText = lastOrderId;
  document.getElementById("confTotal").innerText = "₹" + total;
  document.getElementById("confPay").innerText = payMethod;

  closeModal("checkoutModal");
  document.getElementById("confirmModal").style.display = "flex";

  cart = [];
  saveCart();
}

function closeConfirmAndTrack() {
  closeModal("confirmModal");
  openTrackModal();
  document.getElementById("trackInput").value = lastOrderId;
  trackOrder();
}

// TRACK ORDER
function fillDemoOrder() {
  document.getElementById("trackInput").value = "BLUSH1234";
  trackOrder();
}

function trackOrder() {
  const id = document.getElementById("trackInput").value.trim().toUpperCase();
  const box = document.getElementById("trackResult");

  if (!id) {
    box.innerHTML = `<p style="color:#dc2626;text-align:center;font-size:13px;">Please enter an Order ID</p>`;
    return;
  }

  const order = orders[id];
  if (!order) {
    box.innerHTML = `<p style="color:#dc2626;text-align:center;font-size:13px;">❌ Order ID <b>${id}</b> not found. Try <b>BLUSH1234</b> or place an order first!</p>`;
    return;
  }

  const s = order.step;
  box.innerHTML = `
    <div class="track-card">
      <p style="text-align:center;margin-bottom:6px;">
        <b>Order ID: ${order.id}</b> | <span style="color:#16a34a;font-weight:700;">● ${order.status}</span>
      </p>
      <p style="text-align:center;font-size:12px;color:#555;margin-bottom:12px;">
        Items: ${order.items} • Paid: <b>₹${order.total}</b> (${order.payment})
      </p>
      <div class="track-step ${s >= 1 ? "done" : ""}">✅ <div><b>Order Confirmed</b><br><small>Your order has been placed</small></div></div>
      <div class="track-step ${s >= 2 ? "done" : ""}">📦 <div><b>Packed</b><br><small>Packed with love in Blushverse warehouse</small></div></div>
      <div class="track-step ${s >= 3 ? "done" : ""}">🚚 <div><b>Shipped - Out for Delivery</b><br><small>Your beauty package is on the way</small></div></div>
      <div class="track-step ${s >= 4 ? "done" : ""}">🏠 <div><b>Delivered</b><br><small>Expected in 2–3 Days</small></div></div>
    </div>
  `;
}
