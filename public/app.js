const CATEGORIES = [
  "All",
  "Drones",
  "Batteries",
  "Propellers",
  "Frames",
  "Cameras",
  "Controllers",
];
const ORDER_FLOW = [
  "Order Placed",
  "Packed",
  "Shipped / Transit",
  "Out for Delivery",
  "Delivered",
];

const state = {
  token: localStorage.getItem("af_token") || null,
  user: JSON.parse(localStorage.getItem("af_user") || "null"),
  products: [],
  orders: [],
  wishlistIds: [],
  compareIds: [],
  cart: JSON.parse(localStorage.getItem("af_cart") || "[]"),
  appliedCoupon: null,
  category: "All",
  snowEnabled: true,
};

const fmt = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");

function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2800);
}

async function api(url, opts = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(opts.headers || {}),
  };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(url, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

// ── VIEW ROUTING ─────────────────────────────────────────────
function switchView(name) {
  document
    .querySelectorAll(".view")
    .forEach((v) => v.classList.remove("active"));
  document
    .querySelectorAll(".nav-btn")
    .forEach((b) => b.classList.toggle("active", b.dataset.view === name));
  document.getElementById(`view-${name}`)?.classList.add("active");
  if (name === "catalog") loadProducts();
  if (name === "wishlist") loadWishlist();
  if (name === "sell") loadMyListings();
  if (name === "orders") loadMyOrders();
  if (name === "admin") loadAdminPanel();
}

document.querySelectorAll("[data-view]").forEach((el) => {
  el.addEventListener("click", () => switchView(el.dataset.view));
});

// ── MODALS ───────────────────────────────────────────────────
const openModal = (id) => document.getElementById(id).classList.add("open");
const closeModal = (id) => document.getElementById(id).classList.remove("open");
document
  .querySelectorAll("[data-close]")
  .forEach((btn) =>
    btn.addEventListener("click", () => closeModal(btn.dataset.close)),
  );

// ── AUTH UI ──────────────────────────────────────────────────
function syncAuthUI() {
  const btn = document.getElementById("authBtn");
  const adminNav = document.getElementById("navAdminBtn");
  if (state.user) {
    btn.textContent = `${state.user.name.split(" ")[0]} · Logout`;
    adminNav.style.display =
      state.user.role === "admin" ? "inline-block" : "none";
  } else {
    btn.textContent = "Sign In";
    adminNav.style.display = "none";
    state.wishlistIds = [];
  }
}

document.getElementById("authBtn").addEventListener("click", async () => {
  if (state.user) {
    state.token = null;
    state.user = null;
    state.appliedCoupon = null;
    localStorage.removeItem("af_token");
    localStorage.removeItem("af_user");
    syncAuthUI();
    switchView("catalog");
    toast("Logged out successfully.");
    return;
  }
  const { exists } = await api("/api/auth/admin-exists").catch(() => ({
    exists: true,
  }));
  document.getElementById("adminSetupTab").style.display = exists
    ? "none"
    : "inline-block";
  openModal("authModal");
});

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document
      .querySelectorAll(".tab-btn")
      .forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const tab = btn.dataset.tab;
    document.getElementById("customerAuthForm").style.display =
      tab === "customer" ? "block" : "none";
    document.getElementById("adminLoginForm").style.display =
      tab === "admin" ? "block" : "none";
    document.getElementById("adminSetupForm").style.display =
      tab === "setup" ? "block" : "none";
  });
});

async function saveSession(token, user) {
  state.token = token;
  state.user = user;
  localStorage.setItem("af_token", token);
  localStorage.setItem("af_user", JSON.stringify(user));
  syncAuthUI();
  await loadWishlistIds();
  closeModal("authModal");
  toast(`Welcome, ${user.name}!`);
  loadProducts();
}

document
  .getElementById("customerAuthForm")
  .addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const data = await api("/api/auth/customer", {
        method: "POST",
        body: JSON.stringify({
          name: document.getElementById("custName").value,
          email: document.getElementById("custEmail").value,
          password: document.getElementById("custPass").value,
        }),
      });
      await saveSession(data.token, data.user);
    } catch (err) {
      toast(err.message);
    }
  });

document
  .getElementById("adminLoginForm")
  .addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const data = await api("/api/auth/admin-login", {
        method: "POST",
        body: JSON.stringify({
          email: document.getElementById("admEmail").value,
          password: document.getElementById("admPass").value,
        }),
      });
      await saveSession(data.token, data.user);
      switchView("admin");
    } catch (err) {
      toast(err.message);
    }
  });

document
  .getElementById("adminSetupForm")
  .addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const data = await api("/api/auth/admin-setup", {
        method: "POST",
        body: JSON.stringify({
          name: document.getElementById("setupName").value,
          email: document.getElementById("setupEmail").value,
          password: document.getElementById("setupPass").value,
        }),
      });
      await saveSession(data.token, data.user);
      switchView("admin");
    } catch (err) {
      toast(err.message);
    }
  });

// ── COMPARE FEATURE ──────────────────────────────────────────
function syncCompareBtn() {
  const btn = document.getElementById("compareBarBtn");
  document.getElementById("compareCount").textContent = state.compareIds.length;
  btn.style.display = state.compareIds.length >= 2 ? "inline-block" : "none";
}

window.toggleCompare = (id) => {
  const idx = state.compareIds.indexOf(id);
  if (idx >= 0) state.compareIds.splice(idx, 1);
  else {
    if (state.compareIds.length >= 3)
      return toast("Compare up to 3 items at a time.");
    state.compareIds.push(id);
  }
  syncCompareBtn();
  loadProducts();
};

document.getElementById("compareBarBtn").addEventListener("click", () => {
  const items = state.products.filter((p) => state.compareIds.includes(p.id));
  if (items.length < 2) return;
  const specKeys = [
    ...new Set(
      items.flatMap((p) =>
        Object.keys(
          typeof p.specs === "string"
            ? JSON.parse(p.specs || "{}")
            : p.specs || {},
        ),
      ),
    ),
  ];
  document.getElementById("compareBody").innerHTML = `
    <table>
      <thead><tr><th>Feature</th>${items.map((i) => `<th>${i.name}</th>`).join("")}</tr></thead>
      <tbody>
        <tr><td><strong>Category</strong></td>${items.map((i) => `<td>${i.category}</td>`).join("")}</tr>
        <tr><td><strong>Price</strong></td>${items.map((i) => `<td><strong>${fmt(i.sale_price ?? i.price)}</strong></td>`).join("")}</tr>
        <tr><td><strong>Condition</strong></td>${items.map((i) => `<td>${i.condition}</td>`).join("")}</tr>
        <tr><td><strong>Stock</strong></td>${items.map((i) => `<td>${i.stock}</td>`).join("")}</tr>
        <tr><td><strong>Rating</strong></td>${items.map((i) => `<td>${i.review_count > 0 ? `★ ${i.avg_rating} (${i.review_count})` : "—"}</td>`).join("")}</tr>
        ${specKeys
          .map(
            (k) => `
          <tr><td><strong>${k}</strong></td>${items
            .map((i) => {
              const sp =
                typeof i.specs === "string"
                  ? JSON.parse(i.specs || "{}")
                  : i.specs || {};
              return `<td>${sp[k] || "—"}</td>`;
            })
            .join("")}</tr>
        `,
          )
          .join("")}
      </tbody>
    </table>
  `;
  openModal("compareModal");
});

// ── WISHLIST & RESTOCK ALERTS ────────────────────────────────
async function loadWishlistIds() {
  if (!state.token) {
    state.wishlistIds = [];
    return;
  }
  state.wishlistIds = await api("/api/wishlist/ids").catch(() => []);
}

window.toggleWishlist = async (productId) => {
  if (!state.user) {
    openModal("authModal");
    return toast("Sign in to save items to your wishlist.");
  }
  const { saved } = await api("/api/wishlist/toggle", {
    method: "POST",
    body: JSON.stringify({ productId }),
  });
  await loadWishlistIds();
  toast(saved ? "❤️ Added to Wishlist" : "Removed from Wishlist");
  if (document.getElementById("view-catalog").classList.contains("active"))
    loadProducts();
  if (document.getElementById("view-wishlist").classList.contains("active"))
    loadWishlist();
};

window.requestRestockAlert = async (productId) => {
  if (!state.user) {
    openModal("authModal");
    return toast("Sign in to set restock alerts.");
  }
  await api("/api/alerts", {
    method: "POST",
    body: JSON.stringify({ productId }),
  });
  toast("🔔 Restock alert set! You will be notified when stock returns.");
};

async function loadWishlist() {
  const grid = document.getElementById("wishlistGrid");
  if (!state.user) {
    grid.innerHTML = `<div class="card"><p class="muted">Please sign in to view your saved wishlist.</p></div>`;
    return;
  }
  const items = await api("/api/wishlist");
  if (!items.length) {
    grid.innerHTML = `<div class="card"><p class="muted">Your wishlist is empty.</p></div>`;
    return;
  }
  grid.innerHTML = items.map((p) => renderProductCard(p, true)).join("");
}

// ── CATALOG ──────────────────────────────────────────────────
function renderCategoryChips() {
  const wrap = document.getElementById("categoryChips");
  wrap.innerHTML = CATEGORIES.map(
    (c) =>
      `<button class="chip ${c === state.category ? "active" : ""}" data-cat="${c}">${c}</button>`,
  ).join("");
  wrap.querySelectorAll(".chip").forEach((b) =>
    b.addEventListener("click", () => {
      state.category = b.dataset.cat;
      renderCategoryChips();
      loadProducts();
    }),
  );
}

function renderProductCard(p, isWishlistView = false) {
  const hasSale = p.sale_price && Number(p.sale_price) < Number(p.price);
  const pct = hasSale ? Math.round((1 - p.sale_price / p.price) * 100) : 0;
  const isSaved = state.wishlistIds.includes(p.id);
  const isCompared = state.compareIds.includes(p.id);
  const ratingText =
    p.review_count > 0
      ? `★ ${p.avg_rating} (${p.review_count})`
      : "☆ No ratings yet";
  return `
    <article class="product-card">
      <div class="prod-img-wrap" onclick="openProductDetail(${p.id})">
        <img src="${p.image_url}" alt="${p.name}" loading="lazy" />
        ${hasSale ? `<span class="sale-tag">🎆 ${pct}% OFF</span>` : ""}
        <span class="cond-tag">${p.condition}</span>
      </div>
      <div class="prod-body">
        <span class="prod-cat">${p.category}</span>
        <h3 class="prod-title" onclick="openProductDetail(${p.id})">${p.name}</h3>
        <div class="prod-rating">${ratingText}</div>
        <p class="prod-spec">${p.short_spec}</p>
        <div class="prod-price-row">
          <span class="price-now">${fmt(hasSale ? p.sale_price : p.price)}</span>
          ${hasSale ? `<span class="price-old">${fmt(p.price)}</span>` : ""}
        </div>
        <span class="stock-pill ${p.stock === 0 ? "out" : ""}">
          ${p.stock > 0 ? `In Stock (${p.stock})` : "Out of Stock"}
        </span>
        <div class="prod-actions">
          ${
            p.stock > 0
              ? `<button class="btn btn-primary" onclick="addToCart(${p.id})">Add to Cart</button>`
              : `<button class="btn btn-outline" style="flex:1;" onclick="requestRestockAlert(${p.id})">🔔 Notify Me</button>`
          }
          <button class="btn btn-outline wish-btn ${isSaved ? "saved" : ""}" onclick="toggleWishlist(${p.id})">${isWishlistView ? "Remove" : isSaved ? "♥" : "♡"}</button>
          <button class="btn btn-outline" title="Compare" onclick="toggleCompare(${p.id})">${isCompared ? "✓" : "⚖️"}</button>
        </div>
      </div>
    </article>
  `;
}

async function loadProducts() {
  const search = document.getElementById("searchInput").value;
  const condition = document.getElementById("conditionFilter").value;
  const qs = new URLSearchParams({
    category: state.category,
    condition,
    search,
  });
  state.products = await api(`/api/products?${qs}`);
  const grid = document.getElementById("catalogGrid");
  if (!state.products.length) {
    grid.innerHTML = `<div class="card"><p class="muted">No drones or parts matched your filter.</p></div>`;
    return;
  }
  grid.innerHTML = state.products
    .map((p) => renderProductCard(p, false))
    .join("");
}

document.getElementById("searchInput").addEventListener("input", loadProducts);
document
  .getElementById("conditionFilter")
  .addEventListener("change", loadProducts);

window.openProductDetail = async (id) => {
  const [p, reviews] = await Promise.all([
    api(`/api/products/${id}`),
    api(`/api/products/${id}/reviews`),
  ]);
  const hasSale = p.sale_price && Number(p.sale_price) < Number(p.price);
  const specsObj =
    typeof p.specs === "string" ? JSON.parse(p.specs || "{}") : p.specs || {};
  const specRows = Object.entries(specsObj)
    .map(([k, v]) => `<tr><td><strong>${k}</strong></td><td>${v}</td></tr>`)
    .join("");
  const reviewHtml = reviews.length
    ? reviews
        .map(
          (r) =>
            `<div class="review-item"><strong>${r.author_name}</strong> · <span style="color:#d97706;">${"★".repeat(r.rating)}</span><p class="muted" style="margin:0.2rem 0 0;">${r.comment || "Verified purchase."}</p></div>`,
        )
        .join("")
    : `<p class="muted">No verified reviews yet.</p>`;

  document.getElementById("productModalBody").innerHTML = `
    <div class="detail-grid">
      <img src="${p.image_url}" alt="${p.name}" />
      <div>
        <span class="prod-cat">${p.category} · ${p.condition}</span>
        <h2 style="margin:0.35rem 0;">${p.name}</h2>
        <div class="prod-rating" style="margin-bottom:0.5rem;">${p.review_count > 0 ? `★ ${p.avg_rating} (${p.review_count} verified reviews)` : "☆ No ratings yet"}</div>
        <div class="prod-price-row" style="margin-bottom:0.75rem;">
          <span class="price-now" style="font-size:1.5rem;">${fmt(hasSale ? p.sale_price : p.price)}</span>
          ${hasSale ? `<span class="price-old">${fmt(p.price)}</span>` : ""}
        </div>
        <p class="muted">${p.description}</p>
        <p style="font-size:0.85rem; margin-bottom:0.5rem;"><strong>Sold by:</strong> ${p.seller_name || "AeroForge Official"} · <strong>Stock:</strong> ${p.stock}</p>
        ${specRows ? `<table class="spec-table">${specRows}</table>` : ""}
        <button class="btn btn-christmas btn-block" ${p.stock === 0 ? "disabled" : ""} onclick="addToCart(${p.id}); closeModal('productModal');">
          ${p.stock === 0 ? "Out of Stock" : "Add to Cart — Fast Tracked Delivery"}
        </button>
      </div>
    </div>
    <div class="review-box"><h4>Verified Buyer Reviews</h4>${reviewHtml}</div>
  `;
  openModal("productModal");
};

// ── CART, COUPONS & CHECKOUT ─────────────────────────────────
function saveCart() {
  localStorage.setItem("af_cart", JSON.stringify(state.cart));
  document.getElementById("cartCount").textContent = state.cart.reduce(
    (s, i) => s + i.qty,
    0,
  );
}

window.addToCart = (productId) => {
  const prod = state.products.find((p) => p.id === productId);
  if (!prod) return;
  const existing = state.cart.find((i) => i.productId === productId);
  if (existing) {
    if (existing.qty >= prod.stock)
      return toast("Max available stock reached.");
    existing.qty += 1;
  } else {
    state.cart.push({
      productId,
      name: prod.name,
      price: Number(prod.sale_price ?? prod.price),
      qty: 1,
    });
  }
  state.appliedCoupon = null;
  saveCart();
  toast(`Added ${prod.name} to cart.`);
};

function renderCart() {
  const wrap = document.getElementById("cartItemsWrap");
  const sum = document.getElementById("cartSummary");
  const form = document.getElementById("checkoutForm");
  const couponBox = document.getElementById("couponBox");
  const couponMsg = document.getElementById("couponMsg");

  if (!state.cart.length) {
    wrap.innerHTML = `<p class="muted">Your cart is empty.</p>`;
    sum.innerHTML = "";
    form.style.display = "none";
    couponBox.style.display = "none";
    couponMsg.textContent = "";
    return;
  }

  wrap.innerHTML = state.cart
    .map(
      (item, idx) => `
    <div class="cart-row">
      <div><strong>${item.name}</strong><div class="muted" style="margin:0;">${fmt(item.price)} each</div></div>
      <div class="qty-ctrl">
        <button onclick="updateCartQty(${idx}, -1)">-</button>
        <span>${item.qty}</span>
        <button onclick="updateCartQty(${idx}, 1)">+</button>
      </div>
    </div>
  `,
    )
    .join("");

  const subtotal = state.cart.reduce((s, i) => s + i.price * i.qty, 0);
  const discount = state.appliedCoupon
    ? Number(state.appliedCoupon.discount_amount || 0)
    : 0;
  const finalTotal = Math.max(0, subtotal - discount);

  couponBox.style.display = "flex";
  couponMsg.innerHTML = state.appliedCoupon
    ? `✅ Coupon <strong>${state.appliedCoupon.code}</strong> applied (-${fmt(discount)})`
    : "";

  sum.innerHTML = `
    <div style="width:100%;">
      <div style="display:flex; justify-content:space-between; font-size:0.9rem; font-weight:500;"><span>Subtotal</span><span>${fmt(subtotal)}</span></div>
      ${discount > 0 ? `<div style="display:flex; justify-content:space-between; font-size:0.9rem; color:#15803d;"><span>Discount (${state.appliedCoupon.code})</span><span>-${fmt(discount)}</span></div>` : ""}
      <div style="display:flex; justify-content:space-between; margin-top:0.35rem;"><span>Total</span><span>${fmt(finalTotal)}</span></div>
    </div>
  `;
  form.style.display = "block";
}

document
  .getElementById("applyCouponBtn")
  .addEventListener("click", async () => {
    if (!state.user) {
      openModal("cartModal");
      openModal("authModal");
      return toast("Sign in to apply a coupon.");
    }
    const code = document.getElementById("couponInput").value.trim();
    const subtotal = state.cart.reduce((s, i) => s + i.price * i.qty, 0);
    try {
      state.appliedCoupon = await api("/api/coupons/validate", {
        method: "POST",
        body: JSON.stringify({ code, subtotal }),
      });
      renderCart();
      toast(`Coupon ${state.appliedCoupon.code} applied!`);
    } catch (err) {
      state.appliedCoupon = null;
      renderCart();
      toast(err.message);
    }
  });

window.updateCartQty = (idx, delta) => {
  state.cart[idx].qty += delta;
  if (state.cart[idx].qty <= 0) state.cart.splice(idx, 1);
  state.appliedCoupon = null;
  saveCart();
  renderCart();
};

document.getElementById("cartBtn").addEventListener("click", () => {
  renderCart();
  openModal("cartModal");
});

document
  .getElementById("checkoutForm")
  .addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.user) {
      closeModal("cartModal");
      openModal("authModal");
      return toast("Please sign in first.");
    }
    try {
      const order = await api("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          items: state.cart.map((i) => ({
            productId: i.productId,
            quantity: i.qty,
          })),
          shipping_address: document.getElementById("shipAddress").value,
          payment_method: document.getElementById("payMethod").value,
          coupon_code: state.appliedCoupon?.code || null,
        }),
      });
      state.cart = [];
      state.appliedCoupon = null;
      saveCart();
      closeModal("cartModal");
      toast(`Order placed! Tracking ID: ${order.tracking_id}`);
      document.getElementById("trackInput").value = order.tracking_id;
      switchView("track");
      lookupTracking(order.tracking_id);
    } catch (err) {
      toast(err.message);
    }
  });

// ── BUY & SELL LISTINGS ──────────────────────────────────────
async function loadMyListings() {
  const all = await api("/api/products");
  const rows =
    state.user?.role === "admin"
      ? all
      : all.filter((p) => state.user && p.seller_id === state.user.id);
  const wrap = document.getElementById("myListingsWrap");
  if (!state.user) {
    wrap.innerHTML = `<p class="muted">Sign in to publish, edit, or delete your listings.</p>`;
    return;
  }
  if (!rows.length) {
    wrap.innerHTML = `<p class="muted">You have no active listings yet.</p>`;
    return;
  }
  wrap.innerHTML = `
    <table>
      <thead><tr><th>Item</th><th>Price</th><th>Stock</th><th>Actions</th></tr></thead>
      <tbody>
        ${rows
          .map(
            (p) => `
          <tr>
            <td><strong>${p.name}</strong><br><small class="muted">${p.category} · ${p.condition}</small></td>
            <td>${fmt(p.sale_price ?? p.price)}</td>
            <td>${p.stock}</td>
            <td>
              <button class="btn btn-outline" onclick='editListing(${JSON.stringify(p).replace(/'/g, "&apos;")})'>Edit</button>
              <button class="btn btn-danger" onclick="deleteListing(${p.id})">Delete</button>
            </td>
          </tr>
        `,
          )
          .join("")}
      </tbody>
    </table>
  `;
}

window.editListing = (p) => {
  document.getElementById("listingFormTitle").textContent = "Edit Listing";
  document.getElementById("editProductId").value = p.id;
  document.getElementById("pName").value = p.name;
  document.getElementById("pCategory").value = p.category;
  document.getElementById("pCondition").value = p.condition;
  document.getElementById("pPrice").value = p.price;
  document.getElementById("pSalePrice").value = p.sale_price || "";
  document.getElementById("pStock").value = p.stock;
  document.getElementById("pSpec").value = p.short_spec;
  document.getElementById("pImage").value = p.image_url;
  document.getElementById("pDesc").value = p.description;
  document.getElementById("cancelEditBtn").style.display = "inline-block";
  document.getElementById("saveListingBtn").textContent = "Save Changes";
};

document.getElementById("cancelEditBtn").addEventListener("click", () => {
  document.getElementById("listingForm").reset();
  document.getElementById("editProductId").value = "";
  document.getElementById("listingFormTitle").textContent =
    "Create New Listing";
  document.getElementById("cancelEditBtn").style.display = "none";
  document.getElementById("saveListingBtn").textContent = "Publish Listing";
});

document.getElementById("listingForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) {
    openModal("authModal");
    return toast("Please sign in first.");
  }
  const id = document.getElementById("editProductId").value;
  const payload = {
    name: document.getElementById("pName").value,
    category: document.getElementById("pCategory").value,
    condition: document.getElementById("pCondition").value,
    price: document.getElementById("pPrice").value,
    sale_price: document.getElementById("pSalePrice").value || null,
    stock: document.getElementById("pStock").value,
    short_spec: document.getElementById("pSpec").value,
    image_url: document.getElementById("pImage").value,
    description: document.getElementById("pDesc").value,
  };
  try {
    if (id) {
      await api(`/api/products/${id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      toast("Listing updated!");
    } else {
      await api("/api/products", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      toast("New listing published!");
    }
    document.getElementById("cancelEditBtn").click();
    loadMyListings();
  } catch (err) {
    toast(err.message);
  }
});

window.deleteListing = async (id) => {
  if (!confirm("Delete this listing permanently?")) return;
  await api(`/api/products/${id}`, { method: "DELETE" });
  toast("Listing deleted.");
  loadMyListings();
};

// ── MY ORDERS + INVOICE + RATINGS + 7-DAY RETURNS ────────────
async function loadMyOrders() {
  const wrap = document.getElementById("ordersList");
  if (!state.user) {
    wrap.innerHTML = `<div class="card"><p class="muted">Please sign in to view your orders.</p></div>`;
    return;
  }
  state.orders = await api("/api/orders/mine");
  if (!state.orders.length) {
    wrap.innerHTML = `<div class="card"><p class="muted">You haven't placed any orders yet.</p></div>`;
    return;
  }
  wrap.innerHTML = state.orders
    .map(
      (o) => `
    <div class="card" style="margin-bottom:1rem;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.75rem; margin-bottom:0.75rem;">
        <div>
          <strong>Tracking ID: <code>${o.tracking_id}</code></strong> · <span class="stock-pill">${o.status}</span>
          <div class="muted" style="margin:0.15rem 0;">
            Total: <strong>${fmt(o.total_amount)}</strong>
            ${o.coupon_code ? ` · Coupon <code>${o.coupon_code}</code> (-${fmt(o.discount_amount)})` : ""}
            · ETA: ${o.estimated_delivery}
          </div>
        </div>
        <div style="display:flex; gap:0.45rem;">
          <button class="btn btn-outline" onclick="openInvoice(${o.id})">Invoice</button>
          <button class="btn btn-primary" onclick="openTrackingFromOrder('${o.tracking_id}')">Track Live →</button>
        </div>
      </div>
      ${o.items
        .map((i) => {
          const safeName = (i.product_name || "").replace(/'/g, "");
          const safeComment = (i.user_comment || "").replace(/'/g, "");
          return `
          <div class="cart-row">
            <div>
              <strong>${i.quantity}× ${i.product_name}</strong>
              <div class="muted" style="margin:0;">${fmt(i.unit_price)} each
                ${i.user_rating ? ` · Your rating: <span style="color:#d97706;">${"★".repeat(i.user_rating)}</span>` : ""}
                ${i.return_status ? ` · Return: <strong>${i.return_status}</strong>` : ""}
              </div>
            </div>
            <div style="display:flex; gap:0.4rem; flex-wrap:wrap;">
              ${o.status === "Delivered" ? `<button class="btn btn-outline" onclick="openRateModal(${o.id}, ${i.product_id}, '${safeName}', ${i.user_rating || 5}, '${safeComment}')">${i.user_rating ? "Edit Rating" : "★ Rate Item"}</button>` : ""}
              ${o.return_eligible && !i.return_status ? `<button class="btn btn-danger" onclick="openReturnModal(${o.id}, ${i.id}, '${safeName}', ${o.return_days_left})">Return (${o.return_days_left}d left)</button>` : o.status === "Delivered" && !i.return_status ? `<span class="muted" style="font-size:0.78rem;">Return window closed</span>` : ""}
            </div>
          </div>
        `;
        })
        .join("")}
    </div>
  `,
    )
    .join("");
}

window.openInvoice = (orderId) => {
  const o = state.orders.find((x) => x.id === orderId);
  if (!o) return;
  document.getElementById("invoiceBody").innerHTML = `
    <div style="display:flex; justify-content:space-between; border-bottom:1px solid var(--border); padding-bottom:0.75rem; margin-bottom:1rem;">
      <div><h2>AeroForge Tax Invoice (Demo)</h2><small class="muted">Tracking ID: <code>${o.tracking_id}</code></small></div>
      <div style="text-align:right;"><strong>${o.status}</strong><br><small class="muted">${new Date(o.created_at).toLocaleDateString("en-IN")}</small></div>
    </div>
    <p class="muted"><strong>Billed To:</strong> ${o.customer_name} · ${o.shipping_address}</p>
    <table>
      <thead><tr><th>Item</th><th>Qty</th><th>Unit</th><th>Subtotal</th></tr></thead>
      <tbody>
        ${o.items.map((i) => `<tr><td>${i.product_name}</td><td>${i.quantity}</td><td>${fmt(i.unit_price)}</td><td>${fmt(i.quantity * i.unit_price)}</td></tr>`).join("")}
      </tbody>
    </table>
    <div style="margin-top:1rem; text-align:right;">
      ${o.coupon_code ? `<div>Coupon (<code>${o.coupon_code}</code>): -${fmt(o.discount_amount)}</div>` : ""}
      <div style="font-size:1.25rem;"><strong>Grand Total: ${fmt(o.total_amount)}</strong></div>
    </div>
  `;
  openModal("invoiceModal");
};

window.openRateModal = (
  orderId,
  productId,
  productName,
  existingRating = 5,
  existingComment = "",
) => {
  document.getElementById("itemActionBody").innerHTML = `
    <h3>Rate ${productName}</h3>
    <form id="rateForm">
      <label>Star Rating
        <select id="rvRating">
          ${[5, 4, 3, 2, 1].map((n) => `<option value="${n}" ${n == existingRating ? "selected" : ""}>${"★".repeat(n)}${"☆".repeat(5 - n)} (${n}/5)</option>`).join("")}
        </select>
      </label>
      <label>Review Comment <textarea id="rvComment" rows="3">${existingComment}</textarea></label>
      <button type="submit" class="btn btn-primary btn-block">Submit Rating</button>
    </form>
  `;
  document.getElementById("rateForm").onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api("/api/reviews", {
        method: "POST",
        body: JSON.stringify({
          orderId,
          productId,
          rating: Number(document.getElementById("rvRating").value),
          comment: document.getElementById("rvComment").value,
        }),
      });
      closeModal("itemActionModal");
      toast("Rating saved!");
      loadMyOrders();
    } catch (err) {
      toast(err.message);
    }
  };
  openModal("itemActionModal");
};

window.openReturnModal = (orderId, orderItemId, productName, daysLeft) => {
  document.getElementById("itemActionBody").innerHTML = `
    <h3>Request Return</h3>
    <p class="muted"><strong>${productName}</strong> · ${daysLeft} day(s) left in your 7-day return window.</p>
    <form id="returnForm">
      <label>Reason <textarea id="retReason" rows="3" required></textarea></label>
      <button type="submit" class="btn btn-christmas btn-block">Submit Return Request</button>
    </form>
  `;
  document.getElementById("returnForm").onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api("/api/returns", {
        method: "POST",
        body: JSON.stringify({
          orderId,
          orderItemId,
          reason: document.getElementById("retReason").value,
        }),
      });
      closeModal("itemActionModal");
      toast("Return request submitted!");
      loadMyOrders();
    } catch (err) {
      toast(err.message);
    }
  };
  openModal("itemActionModal");
};

window.openTrackingFromOrder = (tid) => {
  document.getElementById("trackInput").value = tid;
  switchView("track");
  lookupTracking(tid);
};

// ── REAL-TIME TRACKING ───────────────────────────────────────
async function lookupTracking(tid) {
  const resEl = document.getElementById("trackResult");
  if (!tid) return;
  try {
    const { order, events, items } = await api(
      `/api/track/${encodeURIComponent(tid)}`,
    );
    const curIdx = ORDER_FLOW.indexOf(order.status);
    resEl.innerHTML = `
      <div class="card">
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:1rem;">
          <div><h3>Tracking <code>${order.tracking_id}</code></h3><p class="muted" style="margin:0;">Checkpoint: <strong>${order.current_checkpoint}</strong></p></div>
          <div style="text-align:right;"><strong>ETA: ${order.estimated_delivery}</strong><br><small class="muted">Recipient: ${order.customer_name}</small></div>
        </div>
        <div class="stepper">${ORDER_FLOW.map((stage, i) => `<div class="step ${i < curIdx ? "done" : i === curIdx ? "current" : ""}">${i + 1}. ${stage}</div>`).join("")}</div>
        <div class="timeline">${events.map((ev) => `<div class="tl-item"><strong>${ev.status} — ${ev.checkpoint}</strong><small>${new Date(ev.created_at).toLocaleString("en-IN")} · ${ev.note || ""}</small></div>`).join("")}</div>
        <p class="muted" style="margin-top:1rem;"><strong>Items:</strong> ${items.map((i) => `${i.quantity}× ${i.product_name}`).join(", ")}</p>
      </div>
    `;
  } catch (err) {
    resEl.innerHTML = `<div class="card"><p class="muted">❌ ${err.message}</p></div>`;
  }
}
document
  .getElementById("trackSearchBtn")
  .addEventListener("click", () =>
    lookupTracking(document.getElementById("trackInput").value.trim()),
  );

// ── ADMIN PANEL (COUPONS + ORDERS + RETURNS + INVENTORY) ─────
document.getElementById("couponForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api("/api/admin/coupons", {
      method: "POST",
      body: JSON.stringify({
        code: document.getElementById("cCode").value.trim().toUpperCase(),
        discount_type: document.getElementById("cType").value,
        discount_value: Number(document.getElementById("cValue").value),
        min_order_amount: Number(document.getElementById("cMin").value || 0),
        max_uses: Number(document.getElementById("cMaxUses").value || 100),
      }),
    });
    e.target.reset();
    toast("Coupon created!");
    loadAdminPanel();
  } catch (err) {
    toast(err.message);
  }
});

async function loadAdminPanel() {
  if (!state.user || state.user.role !== "admin") return;
  const [stats, coupons, orders, returns, products] = await Promise.all([
    api("/api/admin/stats"),
    api("/api/admin/coupons"),
    api("/api/admin/orders"),
    api("/api/admin/returns"),
    api("/api/products"),
  ]);

  document.getElementById("adminStats").innerHTML = `
    <div class="stat-card"><small>Total Sales</small><h3>${fmt(stats.revenue)}</h3></div>
    <div class="stat-card"><small>Total Orders</small><h3>${stats.totalOrders}</h3></div>
    <div class="stat-card"><small>Active Shipments</small><h3>${stats.activeOrders}</h3></div>
    <div class="stat-card"><small>Active Coupons</small><h3>${stats.activeCoupons}</h3></div>
    <div class="stat-card"><small>Pending Returns</small><h3>${stats.pendingReturns}</h3></div>
    <div class="stat-card"><small>Low Stock (≤10)</small><h3>${stats.lowStock}</h3></div>
  `;

  document.getElementById("adminCouponsWrap").innerHTML = coupons.length
    ? `
    <table>
      <thead><tr><th>Code</th><th>Discount</th><th>Min Order</th><th>Uses</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>
        ${coupons
          .map(
            (c) => `
          <tr>
            <td><code>${c.code}</code></td>
            <td>${c.discount_type === "percent" ? `${c.discount_value}%` : fmt(c.discount_value)}</td>
            <td>${fmt(c.min_order_amount)}</td>
            <td>${c.used_count} / ${c.max_uses}</td>
            <td>${c.is_active ? '<span class="stock-pill">Active</span>' : '<span class="stock-pill out">Paused</span>'}</td>
            <td>
              <button class="btn btn-outline" onclick="toggleCoupon(${c.id})">${c.is_active ? "Pause" : "Enable"}</button>
              <button class="btn btn-danger" onclick="deleteCoupon(${c.id})">Delete</button>
            </td>
          </tr>
        `,
          )
          .join("")}
      </tbody>
    </table>
  `
    : `<p class="muted">No coupons created yet.</p>`;

  document.getElementById("adminOrdersWrap").innerHTML = orders.length
    ? `
    <table>
      <thead><tr><th>Tracking ID</th><th>Customer</th><th>Total</th><th>Status</th><th>Update Delivery Stage</th></tr></thead>
      <tbody>
        ${orders
          .map(
            (o) => `
          <tr>
            <td><code>${o.tracking_id}</code></td>
            <td>${o.customer_name}</td>
            <td>${fmt(o.total_amount)}</td>
            <td><strong>${o.status}</strong></td>
            <td>
              <select id="st-${o.id}">${ORDER_FLOW.map((s) => `<option ${s === o.status ? "selected" : ""}>${s}</option>`).join("")}</select>
              <button class="btn btn-primary" onclick="updateOrderStatus(${o.id})">Push Update</button>
            </td>
          </tr>
        `,
          )
          .join("")}
      </tbody>
    </table>
  `
    : `<p class="muted">No orders yet.</p>`;

  document.getElementById("adminReturnsWrap").innerHTML = returns.length
    ? `
    <table>
      <thead><tr><th>Tracking ID</th><th>Customer</th><th>Item</th><th>Reason</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>
        ${returns
          .map(
            (r) => `
          <tr>
            <td><code>${r.tracking_id}</code></td>
            <td>${r.customer_name}</td>
            <td>${r.product_name}</td>
            <td>${r.reason}</td>
            <td><strong>${r.status}</strong></td>
            <td>
              <select id="ret-${r.id}">${["Requested", "Approved", "Rejected", "Refunded"].map((s) => `<option ${s === r.status ? "selected" : ""}>${s}</option>`).join("")}</select>
              <button class="btn btn-outline" onclick="updateReturnStatus(${r.id})">Save</button>
            </td>
          </tr>
        `,
          )
          .join("")}
      </tbody>
    </table>
  `
    : `<p class="muted">No return requests yet.</p>`;

  document.getElementById("adminInventoryWrap").innerHTML = `
    <table>
      <thead><tr><th>Product</th><th>Category</th><th>Price</th><th>Stock</th><th>Action</th></tr></thead>
      <tbody>
        ${products
          .map(
            (p) => `
          <tr>
            <td><strong>${p.name}</strong></td>
            <td>${p.category}</td>
            <td>${fmt(p.sale_price ?? p.price)}</td>
            <td>
              <input id="stk-${p.id}" type="number" min="0" value="${p.stock}" style="width:72px;" />
              <button class="btn btn-outline" onclick="updateStock(${p.id})">Save</button>
            </td>
            <td><button class="btn btn-danger" onclick="adminDeleteProduct(${p.id})">Remove</button></td>
          </tr>
        `,
          )
          .join("")}
      </tbody>
    </table>
  `;
}

window.toggleCoupon = async (id) => {
  await api(`/api/admin/coupons/${id}/toggle`, { method: "PATCH" });
  toast("Coupon status updated.");
  loadAdminPanel();
};
window.deleteCoupon = async (id) => {
  if (!confirm("Delete this coupon code?")) return;
  await api(`/api/admin/coupons/${id}`, { method: "DELETE" });
  toast("Coupon deleted.");
  loadAdminPanel();
};
window.updateOrderStatus = async (orderId) => {
  const status = document.getElementById(`st-${orderId}`).value;
  await api(`/api/admin/orders/${orderId}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
  toast(`Order updated to "${status}"!`);
  loadAdminPanel();
};
window.updateReturnStatus = async (id) => {
  const status = document.getElementById(`ret-${id}`).value;
  await api(`/api/admin/returns/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
  toast(`Return marked as "${status}".`);
  loadAdminPanel();
};
window.updateStock = async (id) => {
  const stock = Number(document.getElementById(`stk-${id}`).value);
  await api(`/api/products/${id}`, {
    method: "PUT",
    body: JSON.stringify({ stock }),
  });
  toast("Stock updated!");
  loadAdminPanel();
};
window.adminDeleteProduct = async (id) => {
  if (!confirm("Remove this item from store inventory?")) return;
  await api(`/api/products/${id}`, { method: "DELETE" });
  toast("Item removed.");
  loadAdminPanel();
};

// ── CHRISTMAS SNOWFALL EFFECT ────────────────────────────────
const snowCanvas = document.getElementById("snowCanvas");
const ctx = snowCanvas.getContext("2d");
let flakes = [];
function resizeSnow() {
  snowCanvas.width = window.innerWidth;
  snowCanvas.height = window.innerHeight;
}
window.addEventListener("resize", resizeSnow);
resizeSnow();
for (let i = 0; i < 65; i++)
  flakes.push({
    x: Math.random() * snowCanvas.width,
    y: Math.random() * snowCanvas.height,
    r: Math.random() * 2.8 + 1,
    d: Math.random() * 0.8 + 0.35,
  });
function drawSnow() {
  ctx.clearRect(0, 0, snowCanvas.width, snowCanvas.height);
  if (state.snowEnabled) {
    ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
    ctx.beginPath();
    for (const f of flakes) {
      ctx.moveTo(f.x, f.y);
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      f.y += f.d;
      f.x += Math.sin(f.y * 0.01) * 0.4;
      if (f.y > snowCanvas.height) {
        f.y = -5;
        f.x = Math.random() * snowCanvas.width;
      }
    }
    ctx.fill();
  }
  requestAnimationFrame(drawSnow);
}
drawSnow();
document.getElementById("toggleSnowBtn").addEventListener("click", (e) => {
  state.snowEnabled = !state.snowEnabled;
  e.target.textContent = state.snowEnabled ? "❄️ Snow: ON" : "❄️ Snow: OFF";
});

// ── INIT ─────────────────────────────────────────────────────
(async function init() {
  syncAuthUI();
  renderCategoryChips();
  saveCart();
  syncCompareBtn();
  await loadWishlistIds();
  await loadProducts();
})();
