CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Users table: Enforces strictly ONE admin account at the database level
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(180) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Unique partial index guarantees NO SECOND ADMIN can ever be created
CREATE UNIQUE INDEX IF NOT EXISTS one_admin_only_idx ON users (role) WHERE role = 'admin';

-- Products & Spare Parts
CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  name VARCHAR(180) NOT NULL,
  category VARCHAR(50) NOT NULL CHECK (category IN ('Drones', 'Batteries', 'Propellers', 'Frames', 'Cameras', 'Controllers')),
  price NUMERIC(10,2) NOT NULL CHECK (price >= 0),
  sale_price NUMERIC(10,2) CHECK (sale_price >= 0),
  stock INT NOT NULL DEFAULT 0 CHECK (stock >= 0),
  condition VARCHAR(30) NOT NULL DEFAULT 'New' CHECK (condition IN ('New', 'Refurbished', 'Used')),
  short_spec VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  specs JSONB DEFAULT '{}'::jsonb,
  image_url TEXT NOT NULL,
  seller_id INT REFERENCES users(id) ON DELETE SET NULL,
  is_featured BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Orders
CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  tracking_id VARCHAR(40) UNIQUE NOT NULL,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  customer_name VARCHAR(120) NOT NULL,
  shipping_address TEXT NOT NULL,
  payment_method VARCHAR(50) NOT NULL DEFAULT 'Demo Card',
  total_amount NUMERIC(10,2) NOT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'Order Placed'
    CHECK (status IN ('Order Placed', 'Packed', 'Shipped / Transit', 'Out for Delivery', 'Delivered')),
  current_checkpoint VARCHAR(200) NOT NULL DEFAULT 'Order received at AeroForge Hub',
  estimated_delivery VARCHAR(80) NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Order Line Items
CREATE TABLE IF NOT EXISTS order_items (
  id SERIAL PRIMARY KEY,
  order_id INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INT REFERENCES products(id) ON DELETE SET NULL,
  product_name VARCHAR(180) NOT NULL,
  quantity INT NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(10,2) NOT NULL
);

-- Real-Time Tracking Events
CREATE TABLE IF NOT EXISTS tracking_events (
  id SERIAL PRIMARY KEY,
  order_id INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status VARCHAR(40) NOT NULL,
  checkpoint VARCHAR(200) NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
CREATE INDEX IF NOT EXISTS idx_orders_tracking_id ON orders(tracking_id);
CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders(user_id);
