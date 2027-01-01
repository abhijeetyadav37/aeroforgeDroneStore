require('dotenv').config();
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const SEED_PRODUCTS = [
  {
    name: 'AeroForge Phantom X4 Pro 4K',
    category: 'Drones',
    price: 74999,
    sale_price: 59999,
    stock: 14,
    condition: 'New',
    short_spec: '4K/60fps Gimbal · 42 Min Flight · 12 km Range',
    description: 'Flagship folding aerial photography drone with omnidirectional obstacle sensing, 1-inch CMOS sensor, and low-noise carbon props engineered for creators.',
    specs: { Weight: '595g', FlightTime: '42 min', Range: '12 km', Camera: '4K 60fps HDR', WindResistance: 'Level 6' },
    image_url: 'https://images.unsplash.com/photo-1507582020474-9a35b7d455d9?auto=format&fit=crop&w=900&q=80',
    is_featured: true
  },
  {
    name: 'SkyVortex FPV Cinewhoop 3.5"',
    category: 'Drones',
    price: 42999,
    sale_price: 36499,
    stock: 9,
    condition: 'New',
    short_spec: 'Ducted Guards · O3 Digital HD · 160 km/h',
    description: 'Built for smooth indoor & outdoor cinematic dives. Reinforced carbon frame with quiet ducted propeller guards and ultra-low latency digital FPV.',
    specs: { Weight: '285g', FlightTime: '14 min', Motors: '2004 3100KV', Video: '4K/120fps O3', Battery: '6S LiPo' },
    image_url: 'https://images.unsplash.com/photo-1579829366248-204fe8413f31?auto=format&fit=crop&w=900&q=80',
    is_featured: true
  },
  {
    name: 'Nimbus Mini 249g Travel Drone',
    category: 'Drones',
    price: 32999,
    sale_price: 27999,
    stock: 22,
    condition: 'New',
    short_spec: 'Sub-250g · 3-Axis Gimbal · Auto Return-to-Home',
    description: 'Pocket-sized travel companion that skips heavy registration rules while delivering crisp stabilized 2.7K/4K footage and intelligent follow modes.',
    specs: { Weight: '249g', FlightTime: '31 min', Range: '8 km', Storage: 'microSD up to 256GB' },
    image_url: 'https://images.unsplash.com/photo-1473968512647-3e447244af8f?auto=format&fit=crop&w=900&q=80',
    is_featured: false
  },
  {
    name: 'VoltCore 6S 1500mAh 120C LiPo',
    category: 'Batteries',
    price: 4499,
    sale_price: 3699,
    stock: 40,
    condition: 'New',
    short_spec: '22.2V · XT60 Connector · High Discharge',
    description: 'Competition-grade lithium polymer flight pack delivering zero voltage sag during aggressive punch-outs and long freestyle sessions.',
    specs: { Capacity: '1500mAh', Voltage: '22.2V (6S)', Discharge: '120C', Plug: 'XT60', Weight: '248g' },
    image_url: 'https://images.unsplash.com/photo-1619642751034-765dfdf7c58e?auto=format&fit=crop&w=900&q=80',
    is_featured: true
  },
  {
    name: 'AeroCell Smart Flight Battery 4500mAh',
    category: 'Batteries',
    price: 8999,
    sale_price: 7499,
    stock: 18,
    condition: 'New',
    short_spec: '4S Li-Ion · LED Charge Gauge · Auto-Discharge',
    description: 'Intelligent flight battery with built-in BMS protection, temperature monitoring, and self-discharge storage mode for extended cycle life.',
    specs: { Capacity: '4500mAh', Voltage: '15.2V (4S)', Cycles: '300+', ChargeTime: '55 min' },
    image_url: 'https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=900&q=80',
    is_featured: false
  },
  {
    name: 'StealthBlade Carbon Props (4 Pairs)',
    category: 'Propellers',
    price: 2199,
    sale_price: 1699,
    stock: 65,
    condition: 'New',
    short_spec: '51466 Tri-Blade · Low Noise · Quick-Balance',
    description: 'Precision-molded polycarbonate and carbon-infused tri-blade propellers engineered for instant grip, lower amp draw, and reduced flight noise.',
    specs: { Size: '5.1 inch', Pitch: '4.66', Hub: '5mm M5', Material: 'Carbon Composite', Pack: '4 CW + 4 CCW' },
    image_url: 'https://images.unsplash.com/photo-1527977966376-1c8408f9f108?auto=format&fit=crop&w=900&q=80',
    is_featured: false
  },
  {
    name: 'Apex 5" Freestyle Carbon Frame',
    category: 'Frames',
    price: 6499,
    sale_price: 5499,
    stock: 16,
    condition: 'New',
    short_spec: 'T700 5mm Arms · Deadcat Geometry · TPU Mounts',
    description: 'Stiff aerospace-grade T700 carbon fiber frame designed with replaceable 5mm arms and vibration-isolated flight controller mounting.',
    specs: { Wheelbase: '225mm', ArmThickness: '5mm', TopPlate: '2mm', Weight: '124g', Stack: '30.5x30.5 / 20x20' },
    image_url: 'https://images.unsplash.com/photo-1517976487492-5750f3195933?auto=format&fit=crop&w=900&q=80',
    is_featured: false
  },
  {
    name: 'MicroBee 2.5" Aluminum Frame Kit',
    category: 'Frames',
    price: 3899,
    sale_price: 3199,
    stock: 11,
    condition: 'Refurbished',
    short_spec: 'CNC Anodized · Crash Resistant · Lightweight',
    description: 'Inspected and certified lightweight frame kit ideal for backyard racers and compact micro builds.',
    specs: { Wheelbase: '115mm', Material: '7075 Alloy + Carbon', Weight: '42g' },
    image_url: 'https://images.unsplash.com/photo-1508614589041-895b88991e3e?auto=format&fit=crop&w=900&q=80',
    is_featured: false
  },
  {
    name: 'CineEye 4K 3-Axis Gimbal Camera',
    category: 'Cameras',
    price: 18999,
    sale_price: 15999,
    stock: 8,
    condition: 'New',
    short_spec: '1/1.3" Sensor · 10-Bit D-Log · Night Mode',
    description: 'Broadcast-ready aerial gimbal module featuring mechanical stabilization, crisp dynamic range, and dual native ISO for low-light shoots.',
    specs: { Resolution: '4K/60fps', FOV: '82.1°', Bitrate: '150 Mbps', Gimbal: '3-Axis Brushless' },
    image_url: 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=900&q=80',
    is_featured: true
  },
  {
    name: 'FPV Starlight Low-Light Micro Cam',
    category: 'Cameras',
    price: 3499,
    sale_price: 2999,
    stock: 25,
    condition: 'New',
    short_spec: '1200TVL · 0.0001 Lux · 160° Wide Angle',
    description: 'Crystal-clear analog/hybrid micro FPV camera tuned for dawn, dusk, and indoor warehouse flights.',
    specs: { Sensor: '1/1.8" CMOS', Latency: '2ms', Lens: '2.1mm', Weight: '6.8g' },
    image_url: 'https://images.unsplash.com/photo-1502920917128-1aa500764cbd?auto=format&fit=crop&w=900&q=80',
    is_featured: false
  },
  {
    name: 'RadioPulse ELRS 2.4GHz Controller',
    category: 'Controllers',
    price: 11499,
    sale_price: 9499,
    stock: 19,
    condition: 'New',
    short_spec: 'Hall-Effect Gimbals · EdgeTX · 1000Hz Link',
    description: 'Ergonomic open-source radio transmitter with silky Hall-effect gimbals, built-in ExpressLRS 2.4GHz RF module, and USB-C fast charging.',
    specs: { Firmware: 'EdgeTX', Protocol: 'ELRS 2.4GHz', Output: '1W Max', Battery: '2x 18650 (not included)' },
    image_url: 'https://images.unsplash.com/photo-1593642632559-0c6d3fc62b89?auto=format&fit=crop&w=900&q=80',
    is_featured: true
  },
  {
    name: 'ProStick Telemetry Smart Remote',
    category: 'Controllers',
    price: 14999,
    sale_price: 12999,
    stock: 7,
    condition: 'New',
    short_spec: '5.5" Bright Screen · Dual-Band · HDMI Out',
    description: 'All-in-one ground controller with an integrated daylight-readable screen, custom macro switches, and 4-hour battery endurance.',
    specs: { Screen: '5.5" 1000-nit', Range: '10 km', Ports: 'HDMI, USB-C, microSD', Weight: '520g' },
    image_url: 'https://images.unsplash.com/photo-1527443224154-c4a3942d3acf?auto=format&fit=crop&w=900&q=80',
    is_featured: false
  }
];

async function runSeed() {
  try {
    const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    await pool.query(schema);
    for (const file of ['migration_v2.sql', 'public/migration_v3.sql']) {
      await pool.query(fs.readFileSync(path.join(__dirname, file), 'utf8'));
    }
    console.log('✅ Schema applied.');

    const adminEmail = (process.env.ADMIN_EMAIL || 'admin@aeroforge.com').toLowerCase();
    const adminName = process.env.ADMIN_NAME || 'AeroForge Admin';
    if ((process.env.RENDER || process.env.NODE_ENV === 'production') && !process.env.ADMIN_PASSWORD) {
      const { rows } = await pool.query("SELECT 1 FROM users WHERE role = 'admin'");
      if (!rows.length) throw new Error('Set ADMIN_PASSWORD before the first live deploy');
    }
    const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@2026!';

    const existingAdmin = await pool.query("SELECT id, email FROM users WHERE role = 'admin' LIMIT 1");
    let adminId;
    if (existingAdmin.rows.length === 0) {
      const hash = await bcrypt.hash(adminPassword, 10);
      const inserted = await pool.query(
        "INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'admin') RETURNING id",
        [adminName, adminEmail, hash]
      );
      adminId = inserted.rows[0].id;
      console.log(`🔒 Single Admin created: ${adminEmail}`);
    } else {
      adminId = existingAdmin.rows[0].id;
      console.log(`🔒 Admin already locked (${existingAdmin.rows[0].email}). Skipping duplicate.`);
    }

    const { rows: prodCount } = await pool.query('SELECT COUNT(*)::int AS count FROM products');
    if (prodCount[0].count === 0) {
      for (const p of SEED_PRODUCTS) {
        await pool.query(
          `INSERT INTO products
            (name, category, price, sale_price, stock, condition, short_spec, description, specs, image_url, seller_id, is_featured)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [p.name, p.category, p.price, p.sale_price, p.stock, p.condition, p.short_spec, p.description, JSON.stringify(p.specs), p.image_url, adminId, p.is_featured]
        );
      }
      console.log(`✅ Seeded ${SEED_PRODUCTS.length} drones & spare parts.`);
    } else {
      console.log(`ℹ️  Products already exist (${prodCount[0].count}). Skipping seed.`);
    }
  } catch (err) {
    console.error('❌ Seed error:', err);
  } finally {
    await pool.end();
  }
}

runSeed();
