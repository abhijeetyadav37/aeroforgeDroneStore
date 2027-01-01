require("dotenv").config();
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { Pool } = require("pg");

const app = express();
const PORT = process.env.PORT || 5000;
const LIVE = Boolean(process.env.RENDER) || process.env.NODE_ENV === "production";
if (LIVE && !process.env.JWT_SECRET) throw new Error("Set JWT_SECRET before going live");
const JWT_SECRET = process.env.JWT_SECRET || "aeroforge_dev_secret_key";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const ORDER_FLOW = [
  "Order Placed",
  "Packed",
  "Shipped / Transit",
  "Out for Delivery",
  "Delivered",
];
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

// Keep the process alive if an idle DB connection drops or a route throws
pool.on("error", (err) => console.error("Database pool error:", err.message));
const safe = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
for (const method of ["get", "post", "put", "patch", "delete"]) {
  const register = app[method].bind(app);
  app[method] = (route, ...handlers) =>
    handlers.length ? register(route, ...handlers.map(safe)) : register(route);
}

app.get("/healthz", (req, res) => res.send("ok"));
app.use((req, res, next) =>
  req.path.toLowerCase().endsWith(".sql") ? res.sendStatus(404) : next(),
);
app.set("trust proxy", 1);
// Slow down password guessing: 30 sign-in attempts per 15 minutes per visitor
const attempts = new Map();
setInterval(() => attempts.clear(), 15 * 60 * 1000).unref();
app.use("/api/auth", (req, res, next) => {
  if (req.method !== "POST") return next();
  const count = (attempts.get(req.ip) || 0) + 1;
  attempts.set(req.ip, count);
  if (count > 30) return res.status(429).json({ error: "Too many attempts. Try again in 15 minutes." });
  next();
});
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

function authenticate(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Authentication required" });
  }
  try {
    req.user = jwt.verify(header.slice(7), JWT_SECRET);
    return next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({ error: "Admin access required" });
  }
  return next();
}

function makeTrackingId() {
  return (
    "AF-" +
    crypto.randomBytes(3).toString("hex").toUpperCase() +
    "-" +
    Date.now().toString().slice(-4)
  );
}

function computeDiscount(coupon, subtotal) {
  if (subtotal < Number(coupon.min_order_amount || 0)) {
    throw new Error(
      `Minimum order of ₹${Number(coupon.min_order_amount).toLocaleString("en-IN")} required for ${coupon.code}`,
    );
  }
  let raw =
    coupon.discount_type === "percent"
      ? (subtotal * Number(coupon.discount_value)) / 100
      : Number(coupon.discount_value);
  return Math.min(subtotal, Math.round(raw * 100) / 100);
}

// ── AUTH ROUTES ──────────────────────────────────────────────
app.get("/api/auth/admin-exists", async (req, res) => {
  const { rows } = await pool.query(
    "SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin'",
  );
  res.json({ exists: rows[0].count > 0 });
});

app.post("/api/auth/admin-setup", async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password || password.length < 6) {
      return res
        .status(400)
        .json({
          error: "Name, email, and password (min 6 chars) are required",
        });
    }
    const existing = await pool.query(
      "SELECT id FROM users WHERE role = 'admin' LIMIT 1",
    );
    if (existing.rows.length > 0) {
      return res
        .status(403)
        .json({
          error: "Admin account is already locked. Only one admin is allowed.",
        });
    }
    const hash = await bcrypt.hash(password, 10);
    const { rows } = await pool.query(
      "INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'admin') RETURNING id, name, email, role",
      [name.trim(), email.trim().toLowerCase(), hash],
    );
    const user = rows[0];
    const token = jwt.sign(user, JWT_SECRET, { expiresIn: "7d" });
    res.status(201).json({ token, user });
  } catch (err) {
    if (err.code === "23505") {
      return res
        .status(403)
        .json({ error: "Admin already exists or email is already in use." });
    }
    res.status(500).json({ error: "Failed to create admin account" });
  }
});

app.post("/api/auth/customer", async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (typeof password !== "string" || password.length < 8) {
      return res.status(400).json({ error: "Password of at least 8 characters is required" });
    }
    if (!email || !email.includes("@")) {
      return res.status(400).json({ error: "Valid email is required" });
    }
    const cleanEmail = email.trim().toLowerCase();
    const existing = await pool.query(
      "SELECT id, name, email, role, password_hash, has_password FROM users WHERE email = $1",
      [cleanEmail],
    );

    if (existing.rows.length > 0) {
      const user = existing.rows[0];
      if (user.role === "admin") {
        return res
          .status(403)
          .json({ error: "Use Admin Login for administrator accounts." });
      }
      if (user.has_password) {
        if (!(await bcrypt.compare(password, user.password_hash))) {
          return res.status(401).json({ error: "Wrong email or password" });
        }
      } else {
        // Account made before passwords existed: the first sign-in sets one
        await pool.query("UPDATE users SET password_hash = $1, has_password = true WHERE id = $2", [await bcrypt.hash(password, 10), user.id]);
      }
      delete user.password_hash;
      delete user.has_password;
      if (name && name.trim() && name.trim() !== user.name) {
        const updated = await pool.query(
          "UPDATE users SET name = $1 WHERE id = $2 RETURNING id, name, email, role",
          [name.trim(), user.id],
        );
        const token = jwt.sign(updated.rows[0], JWT_SECRET, {
          expiresIn: "7d",
        });
        return res.json({ token, user: updated.rows[0] });
      }
      const token = jwt.sign(user, JWT_SECRET, { expiresIn: "7d" });
      return res.json({ token, user });
    }

    if (!name || !name.trim()) {
      return res
        .status(400)
        .json({ error: "Name is required for new customers" });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const created = await pool.query(
      "INSERT INTO users (name, email, password_hash, role, has_password) VALUES ($1, $2, $3, 'customer', true) RETURNING id, name, email, role",
      [name.trim(), cleanEmail, passwordHash],
    );
    const user = created.rows[0];
    const token = jwt.sign(user, JWT_SECRET, { expiresIn: "7d" });
    res.status(201).json({ token, user });
  } catch {
    res.status(500).json({ error: "Customer login failed" });
  }
});

app.post("/api/auth/admin-login", async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }
    const { rows } = await pool.query(
      "SELECT id, name, email, password_hash, role FROM users WHERE email = $1 AND role = 'admin'",
      [email.trim().toLowerCase()],
    );
    if (
      !rows.length ||
      !(await bcrypt.compare(password, rows[0].password_hash))
    ) {
      return res.status(401).json({ error: "Invalid admin credentials" });
    }
    const user = {
      id: rows[0].id,
      name: rows[0].name,
      email: rows[0].email,
      role: rows[0].role,
    };
    const token = jwt.sign(user, JWT_SECRET, { expiresIn: "7d" });
    res.json({ token, user });
  } catch {
    res.status(500).json({ error: "Admin login failed" });
  }
});

app.get("/api/auth/me", authenticate, (req, res) =>
  res.json({ user: req.user }),
);

// ── PRODUCTS & BUY/SELL LISTINGS ─────────────────────────────
app.get("/api/products", async (req, res) => {
  try {
    const { category, search, condition } = req.query;
    const clauses = [];
    const params = [];

    if (category && category !== "All") {
      params.push(category);
      clauses.push(`p.category = $${params.length}`);
    }
    if (condition && condition !== "All") {
      params.push(condition);
      clauses.push(`p.condition = $${params.length}`);
    }
    if (search && search.trim()) {
      params.push(`%${search.trim().toLowerCase()}%`);
      clauses.push(
        `(LOWER(p.name) LIKE $${params.length} OR LOWER(p.short_spec) LIKE $${params.length} OR LOWER(p.category) LIKE $${params.length})`,
      );
    }

    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const { rows } = await pool.query(
      `SELECT p.*, u.name AS seller_name,
              COALESCE(ROUND(AVG(r.rating)::numeric, 1), 0) AS avg_rating,
              COUNT(DISTINCT r.id)::int AS review_count
       FROM products p
       LEFT JOIN users u ON p.seller_id = u.id
       LEFT JOIN reviews r ON r.product_id = p.id
       ${where}
       GROUP BY p.id, u.name
       ORDER BY p.is_featured DESC, p.created_at DESC`,
      params,
    );
    res.json(rows);
  } catch {
    res.status(500).json({ error: "Failed to load products" });
  }
});

app.get("/api/products/:id", async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT p.*, u.name AS seller_name,
              COALESCE(ROUND(AVG(r.rating)::numeric, 1), 0) AS avg_rating,
              COUNT(DISTINCT r.id)::int AS review_count
       FROM products p
       LEFT JOIN users u ON p.seller_id = u.id
       LEFT JOIN reviews r ON r.product_id = p.id
       WHERE p.id = $1
       GROUP BY p.id, u.name`,
      [req.params.id],
    );
    if (!rows.length)
      return res.status(404).json({ error: "Product not found" });
    res.json(rows[0]);
  } catch {
    res.status(500).json({ error: "Failed to load product" });
  }
});

app.get("/api/products/:id/reviews", async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT r.rating, r.comment, r.created_at, u.name AS author_name
       FROM reviews r
       JOIN users u ON u.id = r.user_id
       WHERE r.product_id = $1
       ORDER BY r.created_at DESC`,
      [req.params.id],
    );
    res.json(rows);
  } catch {
    res.status(500).json({ error: "Failed to load reviews" });
  }
});

app.post("/api/products", authenticate, async (req, res) => {
  try {
    const {
      name,
      category,
      price,
      sale_price,
      stock,
      condition,
      short_spec,
      description,
      image_url,
      specs,
    } = req.body;
    if (!name || !category || price == null || stock == null) {
      return res
        .status(400)
        .json({ error: "Name, category, price, and stock are required" });
    }
    const { rows } = await pool.query(
      `INSERT INTO products (name, category, price, sale_price, stock, condition, short_spec, description, specs, image_url, seller_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [
        name.trim(),
        category,
        Number(price),
        sale_price ? Number(sale_price) : null,
        Number(stock),
        condition || "New",
        (short_spec || "High-performance drone hardware").trim(),
        (description || "Listed via AeroForge Marketplace.").trim(),
        JSON.stringify(specs || {}),
        image_url ||
          "https://images.unsplash.com/photo-1473968512647-3e447244af8f?auto=format&fit=crop&w=900&q=80",
        req.user.id,
      ],
    );
    res.status(201).json(rows[0]);
  } catch {
    res.status(500).json({ error: "Failed to create listing" });
  }
});

app.put("/api/products/:id", authenticate, async (req, res) => {
  try {
    const { rows: existing } = await pool.query(
      "SELECT * FROM products WHERE id = $1",
      [req.params.id],
    );
    if (!existing.length)
      return res.status(404).json({ error: "Product not found" });
    const product = existing[0];
    if (req.user.role !== "admin" && product.seller_id !== req.user.id) {
      return res
        .status(403)
        .json({ error: "Not authorized to edit this listing" });
    }
    const {
      name,
      category,
      price,
      sale_price,
      stock,
      condition,
      short_spec,
      description,
      image_url,
    } = req.body;
    const nextStock = stock != null ? Number(stock) : product.stock;
    const { rows } = await pool.query(
      `UPDATE products
       SET name=$1, category=$2, price=$3, sale_price=$4, stock=$5, condition=$6, short_spec=$7, description=$8, image_url=$9
       WHERE id=$10 RETURNING *`,
      [
        name ?? product.name,
        category ?? product.category,
        price != null ? Number(price) : product.price,
        sale_price === ""
          ? null
          : sale_price != null
            ? Number(sale_price)
            : product.sale_price,
        nextStock,
        condition ?? product.condition,
        short_spec ?? product.short_spec,
        description ?? product.description,
        image_url ?? product.image_url,
        req.params.id,
      ],
    );

    if (Number(product.stock) === 0 && nextStock > 0) {
      await pool.query(
        "UPDATE stock_alerts SET notified = TRUE WHERE product_id = $1 AND notified = FALSE",
        [req.params.id],
      );
    }
    res.json(rows[0]);
  } catch {
    res.status(500).json({ error: "Failed to update product" });
  }
});

app.delete("/api/products/:id", authenticate, async (req, res) => {
  try {
    const { rows: existing } = await pool.query(
      "SELECT seller_id FROM products WHERE id = $1",
      [req.params.id],
    );
    if (!existing.length)
      return res.status(404).json({ error: "Product not found" });
    if (req.user.role !== "admin" && existing[0].seller_id !== req.user.id) {
      return res
        .status(403)
        .json({ error: "Not authorized to delete this listing" });
    }
    await pool.query("DELETE FROM products WHERE id = $1", [req.params.id]);
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: "Failed to delete product" });
  }
});

// ── STOCK RESTOCK ALERTS ─────────────────────────────────────
app.get("/api/alerts/mine", authenticate, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT sa.id, sa.product_id, sa.notified, p.name, p.stock
     FROM stock_alerts sa
     JOIN products p ON p.id = sa.product_id
     WHERE sa.user_id = $1
     ORDER BY sa.created_at DESC`,
    [req.user.id],
  );
  res.json(rows);
});

app.post("/api/alerts", authenticate, async (req, res) => {
  const { productId } = req.body;
  const { rows } = await pool.query(
    `INSERT INTO stock_alerts (user_id, product_id, notified)
     VALUES ($1, $2, FALSE)
     ON CONFLICT (user_id, product_id) DO UPDATE SET notified = FALSE
     RETURNING *`,
    [req.user.id, productId],
  );
  res.status(201).json(rows[0]);
});

// ── WISHLIST ─────────────────────────────────────────────────
app.get("/api/wishlist/ids", authenticate, async (req, res) => {
  const { rows } = await pool.query(
    "SELECT product_id FROM wishlists WHERE user_id = $1",
    [req.user.id],
  );
  res.json(rows.map((r) => r.product_id));
});

app.get("/api/wishlist", authenticate, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT p.*,
            COALESCE(ROUND(AVG(r.rating)::numeric, 1), 0) AS avg_rating,
            COUNT(DISTINCT r.id)::int AS review_count
     FROM wishlists w
     JOIN products p ON p.id = w.product_id
     LEFT JOIN reviews r ON r.product_id = p.id
     WHERE w.user_id = $1
     GROUP BY p.id, w.created_at
     ORDER BY w.created_at DESC`,
    [req.user.id],
  );
  res.json(rows);
});

app.post("/api/wishlist/toggle", authenticate, async (req, res) => {
  const { productId } = req.body;
  const existing = await pool.query(
    "SELECT id FROM wishlists WHERE user_id = $1 AND product_id = $2",
    [req.user.id, productId],
  );
  if (existing.rows.length) {
    await pool.query("DELETE FROM wishlists WHERE id = $1", [
      existing.rows[0].id,
    ]);
    return res.json({ saved: false });
  }
  await pool.query(
    "INSERT INTO wishlists (user_id, product_id) VALUES ($1, $2)",
    [req.user.id, productId],
  );
  res.json({ saved: true });
});

// ── COUPON VALIDATION (CUSTOMER) ─────────────────────────────
app.post("/api/coupons/validate", authenticate, async (req, res) => {
  try {
    const code = String(req.body.code || "")
      .trim()
      .toUpperCase();
    const subtotal = Number(req.body.subtotal || 0);
    if (!code) return res.status(400).json({ error: "Enter a coupon code" });

    const { rows } = await pool.query(
      "SELECT * FROM coupons WHERE UPPER(code) = $1",
      [code],
    );
    if (!rows.length)
      return res.status(404).json({ error: "Coupon code does not exist" });

    const c = rows[0];
    if (!c.is_active)
      return res
        .status(400)
        .json({ error: "Coupon code is currently inactive" });
    if (c.used_count >= c.max_uses)
      return res.status(400).json({ error: "Coupon usage limit reached" });

    const discount = computeDiscount(c, subtotal);
    res.json({
      code: c.code,
      discount_type: c.discount_type,
      discount_value: Number(c.discount_value),
      discount_amount: discount,
      final_total: Math.max(0, subtotal - discount),
    });
  } catch (err) {
    res.status(400).json({ error: err.message || "Invalid coupon" });
  }
});

// ── ORDERS & CHECKOUT ────────────────────────────────────────
app.post("/api/orders", authenticate, async (req, res) => {
  const client = await pool.connect();
  try {
    const { items, shipping_address, payment_method, coupon_code } = req.body;
    if (!Array.isArray(items) || !items.length)
      return res.status(400).json({ error: "Cart is empty" });
    if (!shipping_address || !shipping_address.trim())
      return res.status(400).json({ error: "Shipping address is required" });

    await client.query("BEGIN");
    let subtotal = 0;
    const resolvedItems = [];

    for (const item of items) {
      const { rows } = await client.query(
        "SELECT * FROM products WHERE id = $1 FOR UPDATE",
        [item.productId],
      );
      if (!rows.length) throw new Error("One of the items no longer exists");
      const prod = rows[0];
      if (prod.stock < item.quantity) {
        throw new Error(
          `Insufficient stock for ${prod.name} (Available: ${prod.stock})`,
        );
      }
      const unitPrice = Number(prod.sale_price ?? prod.price);
      subtotal += unitPrice * item.quantity;
      resolvedItems.push({ prod, qty: item.quantity, unitPrice });
      await client.query(
        "UPDATE products SET stock = stock - $1 WHERE id = $2",
        [item.quantity, prod.id],
      );
    }

    let appliedCode = null;
    let discountAmount = 0;
    if (coupon_code && String(coupon_code).trim()) {
      const cleanCode = String(coupon_code).trim().toUpperCase();
      const cRes = await client.query(
        "SELECT * FROM coupons WHERE UPPER(code) = $1 FOR UPDATE",
        [cleanCode],
      );
      if (!cRes.rows.length) throw new Error("Invalid coupon code");
      const c = cRes.rows[0];
      if (!c.is_active) throw new Error("Coupon code is inactive");
      if (c.used_count >= c.max_uses)
        throw new Error("Coupon usage limit reached");
      discountAmount = computeDiscount(c, subtotal);
      appliedCode = c.code;
      await client.query(
        "UPDATE coupons SET used_count = used_count + 1 WHERE id = $1",
        [c.id],
      );
    }

    const totalAmount = Math.max(0, subtotal - discountAmount);
    const trackingId = makeTrackingId();
    const eta = new Date(
      Date.now() + 3 * 24 * 60 * 60 * 1000,
    ).toLocaleDateString("en-IN", {
      weekday: "short",
      month: "short",
      day: "numeric",
    });

    const orderRes = await client.query(
      `INSERT INTO orders (tracking_id, user_id, customer_name, shipping_address, payment_method, coupon_code, discount_amount, total_amount, status, current_checkpoint, estimated_delivery)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'Order Placed','Order verified at AeroForge Fulfillment Center',$9)
       RETURNING *`,
      [
        trackingId,
        req.user.id,
        req.user.name,
        shipping_address.trim(),
        payment_method || "Demo Card",
        appliedCode,
        discountAmount,
        totalAmount,
        eta,
      ],
    );
    const order = orderRes.rows[0];

    for (const r of resolvedItems) {
      await client.query(
        "INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price) VALUES ($1,$2,$3,$4,$5)",
        [order.id, r.prod.id, r.prod.name, r.qty, r.unitPrice],
      );
    }

    await client.query(
      "INSERT INTO tracking_events (order_id, status, checkpoint, note) VALUES ($1,$2,$3,$4)",
      [
        order.id,
        "Order Placed",
        "Order verified at AeroForge Fulfillment Center",
        "Payment confirmed (Demo) & queued for inspection.",
      ],
    );

    await client.query("COMMIT");
    res.status(201).json(order);
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(400).json({ error: err.message || "Order failed" });
  } finally {
    client.release();
  }
});

app.get("/api/orders/mine", authenticate, async (req, res) => {
  try {
    const { rows: orders } = await pool.query(
      "SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC",
      [req.user.id],
    );
    for (const o of orders) {
      const itemsRes = await pool.query(
        `SELECT oi.*,
                p.image_url,
                rv.rating AS user_rating,
                rv.comment AS user_comment,
                rr.status AS return_status,
                rr.reason AS return_reason
         FROM order_items oi
         LEFT JOIN products p ON p.id = oi.product_id
         LEFT JOIN reviews rv ON rv.order_id = oi.order_id AND rv.product_id = oi.product_id AND rv.user_id = $2
         LEFT JOIN return_requests rr ON rr.order_item_id = oi.id
         WHERE oi.order_id = $1`,
        [o.id, req.user.id],
      );
      o.items = itemsRes.rows;

      const deliveredAt = o.delivered_at
        ? new Date(o.delivered_at).getTime()
        : null;
      const elapsed = deliveredAt ? Date.now() - deliveredAt : null;
      o.return_eligible =
        o.status === "Delivered" &&
        deliveredAt !== null &&
        elapsed <= SEVEN_DAYS_MS;
      o.return_days_left = o.return_eligible
        ? Math.max(
            0,
            Math.ceil((SEVEN_DAYS_MS - elapsed) / (24 * 60 * 60 * 1000)),
          )
        : 0;
    }
    res.json(orders);
  } catch {
    res.status(500).json({ error: "Failed to load orders" });
  }
});

// ── REVIEWS & 7-DAY RETURNS ──────────────────────────────────
app.post("/api/reviews", authenticate, async (req, res) => {
  try {
    const { orderId, productId, rating, comment } = req.body;
    const r = Number(rating);
    if (!orderId || !productId || r < 1 || r > 5) {
      return res
        .status(400)
        .json({ error: "Valid order, product, and rating (1-5) are required" });
    }
    const orderCheck = await pool.query(
      "SELECT status FROM orders WHERE id = $1 AND user_id = $2",
      [orderId, req.user.id],
    );
    if (!orderCheck.rows.length || orderCheck.rows[0].status !== "Delivered") {
      return res
        .status(403)
        .json({
          error: "You can only rate items after the order is delivered",
        });
    }
    const { rows } = await pool.query(
      `INSERT INTO reviews (user_id, order_id, product_id, rating, comment)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, order_id, product_id)
       DO UPDATE SET rating = EXCLUDED.rating, comment = EXCLUDED.comment
       RETURNING *`,
      [req.user.id, orderId, productId, r, (comment || "").trim()],
    );
    res.status(201).json(rows[0]);
  } catch {
    res.status(500).json({ error: "Failed to save review" });
  }
});

app.post("/api/returns", authenticate, async (req, res) => {
  try {
    const { orderId, orderItemId, reason } = req.body;
    if (!orderId || !orderItemId || !reason || !reason.trim()) {
      return res
        .status(400)
        .json({ error: "Please provide a reason for the return" });
    }
    const { rows } = await pool.query(
      "SELECT status, delivered_at FROM orders WHERE id = $1 AND user_id = $2",
      [orderId, req.user.id],
    );
    if (!rows.length) return res.status(404).json({ error: "Order not found" });
    const order = rows[0];
    if (order.status !== "Delivered" || !order.delivered_at) {
      return res
        .status(400)
        .json({ error: "Only delivered orders can be returned" });
    }
    const elapsed = Date.now() - new Date(order.delivered_at).getTime();
    if (elapsed > SEVEN_DAYS_MS) {
      return res
        .status(400)
        .json({ error: "Return window expired (7 days from delivery)" });
    }
    const inserted = await pool.query(
      `INSERT INTO return_requests (order_id, order_item_id, user_id, reason)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [orderId, orderItemId, req.user.id, reason.trim()],
    );
    res.status(201).json(inserted.rows[0]);
  } catch (err) {
    if (err.code === "23505")
      return res
        .status(409)
        .json({ error: "Return already requested for this item" });
    res.status(500).json({ error: "Failed to submit return request" });
  }
});

// ── REAL-TIME TRACKING ───────────────────────────────────────
app.get("/api/track/:trackingId", async (req, res) => {
  try {
    const tid = req.params.trackingId.trim().toUpperCase();
    const { rows } = await pool.query(
      "SELECT * FROM orders WHERE UPPER(tracking_id) = $1",
      [tid],
    );
    if (!rows.length)
      return res.status(404).json({ error: "Tracking ID not found" });

    const order = rows[0];
    const [eventsRes, itemsRes] = await Promise.all([
      pool.query(
        "SELECT * FROM tracking_events WHERE order_id = $1 ORDER BY created_at DESC",
        [order.id],
      ),
      pool.query("SELECT * FROM order_items WHERE order_id = $1", [order.id]),
    ]);
    res.json({
      order,
      events: eventsRes.rows,
      items: itemsRes.rows,
      flow: ORDER_FLOW,
    });
  } catch {
    res.status(500).json({ error: "Tracking lookup failed" });
  }
});

// ── ADMIN ROUTES (STATS, ORDERS, RETURNS, COUPONS) ───────────
app.get("/api/admin/stats", authenticate, requireAdmin, async (req, res) => {
  const [sales, orders, lowStock, products, returns, coupons] =
    await Promise.all([
      pool.query(
        "SELECT COALESCE(SUM(total_amount),0)::numeric AS revenue FROM orders",
      ),
      pool.query(
        "SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status <> 'Delivered')::int AS active FROM orders",
      ),
      pool.query(
        "SELECT COUNT(*)::int AS count FROM products WHERE stock <= 10",
      ),
      pool.query("SELECT COUNT(*)::int AS count FROM products"),
      pool.query(
        "SELECT COUNT(*)::int AS count FROM return_requests WHERE status = 'Requested'",
      ),
      pool.query(
        "SELECT COUNT(*)::int AS count FROM coupons WHERE is_active = TRUE",
      ),
    ]);
  res.json({
    revenue: Number(sales.rows[0].revenue),
    totalOrders: orders.rows[0].total,
    activeOrders: orders.rows[0].active,
    lowStock: lowStock.rows[0].count,
    totalProducts: products.rows[0].count,
    pendingReturns: returns.rows[0].count,
    activeCoupons: coupons.rows[0].count,
  });
});

app.get("/api/admin/orders", authenticate, requireAdmin, async (req, res) => {
  const { rows } = await pool.query(
    "SELECT * FROM orders ORDER BY created_at DESC",
  );
  for (const o of rows) {
    const itemsRes = await pool.query(
      "SELECT * FROM order_items WHERE order_id = $1",
      [o.id],
    );
    o.items = itemsRes.rows;
  }
  res.json(rows);
});

app.patch(
  "/api/admin/orders/:id/status",
  authenticate,
  requireAdmin,
  async (req, res) => {
    const client = await pool.connect();
    try {
      const { status, checkpoint, note } = req.body;
      if (!ORDER_FLOW.includes(status))
        return res.status(400).json({ error: "Invalid status stage" });

      const defaultCheckpoints = {
        "Order Placed": "Order verified at AeroForge Fulfillment Center",
        Packed: "Anti-static foam packed & quality sealed",
        "Shipped / Transit": "Dispatched via Express Air Cargo Hub",
        "Out for Delivery": "Assigned to local courier — arriving today",
        Delivered: "Delivered & signed at destination",
      };
      const cp =
        (checkpoint && checkpoint.trim()) || defaultCheckpoints[status];

      await client.query("BEGIN");
      const updated = await client.query(
        `UPDATE orders
       SET status = $1,
           current_checkpoint = $2,
           delivered_at = CASE WHEN $1 = 'Delivered' THEN COALESCE(delivered_at, NOW()) ELSE delivered_at END,
           updated_at = NOW()
       WHERE id = $3 RETURNING *`,
        [status, cp, req.params.id],
      );
      if (!updated.rows.length) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Order not found" });
      }
      await client.query(
        "INSERT INTO tracking_events (order_id, status, checkpoint, note) VALUES ($1,$2,$3,$4)",
        [
          req.params.id,
          status,
          cp,
          note || `Status updated by ${req.user.name}`,
        ],
      );
      await client.query("COMMIT");
      res.json(updated.rows[0]);
    } catch {
      await client.query("ROLLBACK");
      res.status(500).json({ error: "Failed to update status" });
    } finally {
      client.release();
    }
  },
);

app.get("/api/admin/returns", authenticate, requireAdmin, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT rr.*, o.tracking_id, oi.product_name, u.name AS customer_name
     FROM return_requests rr
     JOIN orders o ON o.id = rr.order_id
     JOIN order_items oi ON oi.id = rr.order_item_id
     JOIN users u ON u.id = rr.user_id
     ORDER BY rr.created_at DESC`,
  );
  res.json(rows);
});

app.patch(
  "/api/admin/returns/:id",
  authenticate,
  requireAdmin,
  async (req, res) => {
    const { status } = req.body;
    const { rows } = await pool.query(
      "UPDATE return_requests SET status = $1 WHERE id = $2 RETURNING *",
      [status, req.params.id],
    );
    res.json(rows[0]);
  },
);

// Admin-only Coupon CRUD (Create, Toggle, Delete)
app.get("/api/admin/coupons", authenticate, requireAdmin, async (req, res) => {
  const { rows } = await pool.query(
    "SELECT * FROM coupons ORDER BY created_at DESC",
  );
  res.json(rows);
});

app.post("/api/admin/coupons", authenticate, requireAdmin, async (req, res) => {
  try {
    const code = String(req.body.code || "")
      .trim()
      .toUpperCase()
      .replace(/\s+/g, "");
    const discount_type =
      req.body.discount_type === "flat" ? "flat" : "percent";
    const discount_value = Number(req.body.discount_value);
    const min_order_amount = Number(req.body.min_order_amount || 0);
    const max_uses = Number(req.body.max_uses || 100);

    if (!code || discount_value <= 0) {
      return res
        .status(400)
        .json({
          error: "Coupon code and positive discount value are required",
        });
    }
    if (discount_type === "percent" && discount_value > 90) {
      return res
        .status(400)
        .json({ error: "Percentage discount cannot exceed 90%" });
    }

    const { rows } = await pool.query(
      `INSERT INTO coupons (code, discount_type, discount_value, min_order_amount, max_uses, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [
        code,
        discount_type,
        discount_value,
        min_order_amount,
        max_uses,
        req.user.id,
      ],
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    if (err.code === "23505")
      return res.status(409).json({ error: "Coupon code already exists" });
    res.status(500).json({ error: "Failed to create coupon" });
  }
});

app.patch(
  "/api/admin/coupons/:id/toggle",
  authenticate,
  requireAdmin,
  async (req, res) => {
    const { rows } = await pool.query(
      "UPDATE coupons SET is_active = NOT is_active WHERE id = $1 RETURNING *",
      [req.params.id],
    );
    if (!rows.length)
      return res.status(404).json({ error: "Coupon not found" });
    res.json(rows[0]);
  },
);

app.delete(
  "/api/admin/coupons/:id",
  authenticate,
  requireAdmin,
  async (req, res) => {
    const { rowCount } = await pool.query("DELETE FROM coupons WHERE id = $1", [
      req.params.id,
    ]);
    if (!rowCount) return res.status(404).json({ error: "Coupon not found" });
    res.json({ deleted: true });
  },
);

app.get("*", (req, res) =>
  res.sendFile(path.join(__dirname, "public", "index.html")),
);

app.use((err, req, res, next) => {
  console.error(err.message);
  if (res.headersSent) return next(err);
  const status = err.status || 500;
  res.status(status).json({ error: status < 500 ? "Invalid request" : "Something went wrong" });
});

pool
  .query("ALTER TABLE users ADD COLUMN IF NOT EXISTS has_password BOOLEAN NOT NULL DEFAULT false")
  .catch((err) => console.error("Password column setup failed:", err.message));

app.listen(PORT, () =>
  console.log(`🚁 AeroForge running at http://localhost:${PORT}`),
);
