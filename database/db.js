import { DatabaseSync } from "node:sqlite";

export const VALID_ORDER_STATUSES = ["new", "confirmed", "delivered", "canceled"];

export const ORDER_STATUS_TRANSITIONS = {
  new: ["confirmed", "canceled"],
  confirmed: ["delivered", "canceled"],
  delivered: [],
  canceled: [],
};

const ALLOWED_PRODUCT_FIELDS = new Set([
  "name",
  "price",
  "description",
  "photo_id",
  "category_id",
]);

export class Database {
  constructor(dbPath) {
    this.dbPath = dbPath;
    this.conn = null;
  }

  connect() {
    if (this.conn) return;
    this.conn = new DatabaseSync(this.dbPath);
    this.conn.exec("PRAGMA foreign_keys = ON;");
    this.initDb();
  }

  close() {
    if (this.conn) {
      this.conn.close();
      this.conn = null;
    }
  }

  initDb() {
    this.conn.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telegram_id INTEGER NOT NULL UNIQUE,
        full_name TEXT NOT NULL,
        username TEXT,
        phone TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE TABLE IF NOT EXISTS categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        price INTEGER NOT NULL CHECK (price >= 0),
        description TEXT NOT NULL,
        photo_id TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS cart_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        product_id INTEGER NOT NULL,
        quantity INTEGER NOT NULL CHECK (quantity > 0),
        UNIQUE (user_id, product_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        customer_name TEXT NOT NULL,
        phone TEXT NOT NULL,
        address TEXT NOT NULL,
        total_amount INTEGER NOT NULL CHECK (total_amount >= 0),
        status TEXT NOT NULL DEFAULT 'new'
          CHECK (status IN ('new', 'confirmed', 'delivered', 'canceled')),
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS order_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL,
        product_id INTEGER,
        product_name TEXT NOT NULL,
        unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
        quantity INTEGER NOT NULL CHECK (quantity > 0),
        FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
      );
    `);
  }

  // -------------------- USERS --------------------

  upsertUser(telegramId, fullName, username = null) {
    this.conn
      .prepare(
        `
        INSERT INTO users (telegram_id, full_name, username)
        VALUES (?, ?, ?)
        ON CONFLICT(telegram_id) DO UPDATE SET
          full_name = excluded.full_name,
          username = excluded.username
        `
      )
      .run(telegramId, fullName, username);

    return this.getUserByTelegramId(telegramId);
  }

  getUserByTelegramId(telegramId) {
    return (
      this.conn
        .prepare("SELECT * FROM users WHERE telegram_id = ?")
        .get(telegramId) || null
    );
  }

  getAllRealTelegramIds() {
    return this.conn
      .prepare("SELECT telegram_id FROM users WHERE telegram_id != 999000999")
      .all()
      .map((r) => Number(r.telegram_id));
  }

  // -------------------- CATEGORIES --------------------

  getCategories() {
    return this.conn
      .prepare(
        `
        SELECT c.id, c.name, c.created_at, COUNT(p.id) AS product_count
        FROM categories c
        LEFT JOIN products p ON p.category_id = c.id
        GROUP BY c.id
        ORDER BY c.id ASC
        `
      )
      .all();
  }

  getCategory(categoryId) {
    return (
      this.conn
        .prepare("SELECT * FROM categories WHERE id = ?")
        .get(categoryId) || null
    );
  }

  addCategory(name) {
    const cleaned = String(name || "").trim();
    if (!cleaned) {
      throw new Error("Kategoriya nomi bo'sh bo'lishi mumkin emas.");
    }
    try {
      const info = this.conn
        .prepare("INSERT INTO categories (name) VALUES (?)")
        .run(cleaned);
      return Number(info.lastInsertRowid);
    } catch (err) {
      if (String(err?.message || "").toLowerCase().includes("unique")) {
        throw new Error("Bunday nomli kategoriya allaqachon mavjud.");
      }
      throw err;
    }
  }

  deleteCategory(categoryId) {
    const info = this.conn
      .prepare("DELETE FROM categories WHERE id = ?")
      .run(categoryId);
    return info.changes > 0;
  }

  // -------------------- PRODUCTS --------------------

  getProductsByCategory(categoryId) {
    return this.conn
      .prepare(
        `
        SELECT p.*, c.name AS category_name
        FROM products p
        JOIN categories c ON c.id = p.category_id
        WHERE p.category_id = ?
        ORDER BY p.id ASC
        `
      )
      .all(categoryId);
  }

  getAllProducts() {
    return this.conn
      .prepare(
        `
        SELECT p.*, c.name AS category_name
        FROM products p
        JOIN categories c ON c.id = p.category_id
        ORDER BY p.id DESC
        `
      )
      .all();
  }

  seedSampleDataIfEmpty() {
    const catCount = this.conn
      .prepare("SELECT COUNT(*) AS cnt FROM categories")
      .get().cnt;
    const prodCount = this.conn
      .prepare("SELECT COUNT(*) AS cnt FROM products")
      .get().cnt;
    const orderCount = this.conn
      .prepare("SELECT COUNT(*) AS cnt FROM orders")
      .get().cnt;

    if (catCount > 0 || prodCount > 0 || orderCount > 0) {
      return false;
    }

    this.conn.exec("BEGIN");
    try {
      const sportId = this.addCategory("Sport");
      const elecId = this.addCategory("Elektronika");
      const clothesId = this.addCategory("Kiyimlar");
      const accId = this.addCategory("Aksessuarlar");

      this.addProduct({
        categoryId: sportId,
        name: "Fitnes rezinalari",
        price: 79000,
        description:
          "3 xil qarshilik darajasidagi mustahkam mato va lateks fitnes rezinalari to'plami.",
        photoId: "/assets/fitness_bands.svg",
      });
      this.addProduct({
        categoryId: sportId,
        name: "Sport butilka 1L",
        price: 59000,
        description:
          "1 litr hajmli, issiq va sovuqni saqlovchi zamonaviy sport suv idishi.",
        photoId: "/assets/sport_bottle.svg",
      });
      this.addProduct({
        categoryId: elecId,
        name: "iPhone 15 Pro 256GB",
        price: 13500000,
        description:
          "Titan korpus, A17 Pro chip, 120Hz Super Retina XDR displey, 48MP kamera.",
        photoId: "/assets/smartphone.jpg",
      });
      this.addProduct({
        categoryId: elecId,
        name: "AirPods Pro 2 (USB-C)",
        price: 2950000,
        description:
          "Faol shovqinni kamaytirish (ANC), MagSafe quvvatlash g'ilofi.",
        photoId: "/assets/earbuds.jpg",
      });
      this.addProduct({
        categoryId: clothesId,
        name: "Oversize futbolka",
        price: 149000,
        description:
          "100% tabiiy qalin paxta mato, qulay va zamonaviy kundalik uslub.",
        photoId: "/assets/tshirt.jpg",
      });
      this.addProduct({
        categoryId: accId,
        name: "Smart Watch Series 9",
        price: 4900000,
        description:
          "Always-On Retina ekran, yurak urishi va sport rejimlari nazorati.",
        photoId: "/assets/smartwatch.jpg",
      });

      this.conn.exec("COMMIT");
      return true;
    } catch (err) {
      this.conn.exec("ROLLBACK");
      throw err;
    }
  }

  getProduct(productId) {
    return (
      this.conn
        .prepare(
          `
          SELECT p.*, c.name AS category_name
          FROM products p
          JOIN categories c ON c.id = p.category_id
          WHERE p.id = ?
          `
        )
        .get(productId) || null
    );
  }

  addProduct({ categoryId, name, price, description, photoId = null }) {
    const info = this.conn
      .prepare(
        `
        INSERT INTO products (category_id, name, price, description, photo_id)
        VALUES (?, ?, ?, ?, ?)
        `
      )
      .run(
        categoryId,
        String(name).trim(),
        price,
        String(description).trim(),
        photoId
      );
    return Number(info.lastInsertRowid);
  }

  updateProductField(productId, field, value) {
    if (!ALLOWED_PRODUCT_FIELDS.has(field)) {
      throw new Error(`Ruxsat etilmagan maydon: ${field}`);
    }
    const info = this.conn
      .prepare(`UPDATE products SET ${field} = ? WHERE id = ?`)
      .run(value, productId);
    return info.changes > 0;
  }

  deleteProduct(productId) {
    const info = this.conn
      .prepare("DELETE FROM products WHERE id = ?")
      .run(productId);
    return info.changes > 0;
  }

  // -------------------- CART --------------------

  addToCart(telegramId, productId, quantity = 1) {
    if (quantity <= 0) {
      throw new Error("Miqdor 1 dan kam bo'lishi mumkin emas.");
    }
    const user = this.getUserByTelegramId(telegramId);
    if (!user) {
      throw new Error("Foydalanuvchi topilmadi.");
    }
    this.conn
      .prepare(
        `
        INSERT INTO cart_items (user_id, product_id, quantity)
        VALUES (?, ?, ?)
        ON CONFLICT(user_id, product_id) DO UPDATE SET
          quantity = cart_items.quantity + excluded.quantity
        `
      )
      .run(user.id, productId, quantity);
  }

  getCartItems(telegramId) {
    return this.conn
      .prepare(
        `
        SELECT
          ci.id AS cart_item_id,
          ci.quantity,
          p.id AS product_id,
          p.name,
          p.price,
          (ci.quantity * p.price) AS line_total
        FROM cart_items ci
        JOIN users u ON u.id = ci.user_id
        JOIN products p ON p.id = ci.product_id
        WHERE u.telegram_id = ?
        ORDER BY ci.id ASC
        `
      )
      .all(telegramId);
  }

  updateCartItemDelta(telegramId, productId, delta) {
    const user = this.getUserByTelegramId(telegramId);
    if (!user) return 0;

    const row = this.conn
      .prepare("SELECT id, quantity FROM cart_items WHERE user_id = ? AND product_id = ?")
      .get(user.id, productId);
    if (!row) return 0;

    const newQty = Number(row.quantity) + delta;
    if (newQty <= 0) {
      this.conn.prepare("DELETE FROM cart_items WHERE id = ?").run(row.id);
      return 0;
    }

    this.conn
      .prepare("UPDATE cart_items SET quantity = ? WHERE id = ?")
      .run(newQty, row.id);
    return newQty;
  }

  removeCartItem(telegramId, productId) {
    const user = this.getUserByTelegramId(telegramId);
    if (!user) return false;

    const info = this.conn
      .prepare("DELETE FROM cart_items WHERE user_id = ? AND product_id = ?")
      .run(user.id, productId);
    return info.changes > 0;
  }

  clearCart(telegramId) {
    const user = this.getUserByTelegramId(telegramId);
    if (!user) return;
    this.conn.prepare("DELETE FROM cart_items WHERE user_id = ?").run(user.id);
  }

  // -------------------- ORDERS --------------------

  createOrderFromCart({ telegramId, customerName, phone, address }) {
    const user = this.getUserByTelegramId(telegramId);
    if (!user) {
      throw new Error("Foydalanuvchi topilmadi.");
    }

    const cartItems = this.getCartItems(telegramId);
    if (cartItems.length === 0) {
      throw new Error("Savat bo'sh.");
    }

    const totalAmount = cartItems.reduce(
      (sum, item) => sum + Number(item.line_total),
      0
    );

    let orderId;
    this.conn.exec("BEGIN");
    try {
      const orderInfo = this.conn
        .prepare(
          `
          INSERT INTO orders (user_id, customer_name, phone, address, total_amount, status)
          VALUES (?, ?, ?, ?, ?, 'new')
          `
        )
        .run(
          user.id,
          String(customerName).trim(),
          String(phone).trim(),
          String(address).trim(),
          totalAmount
        );
      orderId = Number(orderInfo.lastInsertRowid);

      const insertItemStmt = this.conn.prepare(
        `
        INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity)
        VALUES (?, ?, ?, ?, ?)
        `
      );
      for (const item of cartItems) {
        insertItemStmt.run(
          orderId,
          item.product_id,
          item.name,
          item.price,
          item.quantity
        );
      }

      this.conn.prepare("DELETE FROM cart_items WHERE user_id = ?").run(user.id);
      this.conn
        .prepare("UPDATE users SET phone = ? WHERE id = ?")
        .run(String(phone).trim(), user.id);

      this.conn.exec("COMMIT");
    } catch (err) {
      this.conn.exec("ROLLBACK");
      throw err;
    }

    return this.getOrder(orderId);
  }

  attachOrderItems(orders) {
    if (orders.length === 0) return orders;
    const orderIds = orders.map((o) => o.id);
    const placeholders = orderIds.map(() => "?").join(",");
    const items = this.conn
      .prepare(
        `
        SELECT * FROM order_items
        WHERE order_id IN (${placeholders})
        ORDER BY id ASC
        `
      )
      .all(...orderIds);

    const grouped = new Map(orderIds.map((id) => [id, []]));
    for (const item of items) {
      grouped.get(item.order_id)?.push(item);
    }
    for (const order of orders) {
      order.items = grouped.get(order.id) || [];
    }
    return orders;
  }

  getOrder(orderId) {
    const order =
      this.conn
        .prepare(
          `
          SELECT o.*, u.telegram_id AS customer_telegram_id, u.username AS customer_username
          FROM orders o
          JOIN users u ON u.id = o.user_id
          WHERE o.id = ?
          `
        )
        .get(orderId) || null;
    if (!order) return null;
    this.attachOrderItems([order]);
    return order;
  }

  getUserOrders(telegramId, limit = 15) {
    const orders = this.conn
      .prepare(
        `
        SELECT o.*
        FROM orders o
        JOIN users u ON u.id = o.user_id
        WHERE u.telegram_id = ?
        ORDER BY o.id DESC
        LIMIT ?
        `
      )
      .all(telegramId, limit);
    return this.attachOrderItems(orders);
  }

  getOrders(status = null, limit = 20) {
    if (status && !VALID_ORDER_STATUSES.includes(status)) {
      throw new Error(`Noto'g'ri buyurtma holati: ${status}`);
    }

    const orders = status
      ? this.conn
          .prepare(
            `
            SELECT o.*, u.telegram_id AS customer_telegram_id
            FROM orders o
            JOIN users u ON u.id = o.user_id
            WHERE o.status = ?
            ORDER BY o.id DESC
            LIMIT ?
            `
          )
          .all(status, limit)
      : this.conn
          .prepare(
            `
            SELECT o.*, u.telegram_id AS customer_telegram_id
            FROM orders o
            JOIN users u ON u.id = o.user_id
            ORDER BY o.id DESC
            LIMIT ?
            `
          )
          .all(limit);

    return this.attachOrderItems(orders);
  }

  updateOrderStatus(orderId, newStatus) {
    if (!VALID_ORDER_STATUSES.includes(newStatus)) {
      throw new Error("Noto'g'ri buyurtma holati.");
    }
    const order = this.getOrder(orderId);
    if (!order) {
      throw new Error("Buyurtma topilmadi.");
    }

    const allowedNext = ORDER_STATUS_TRANSITIONS[order.status] || [];
    if (!allowedNext.includes(newStatus)) {
      throw new Error(
        `Buyurtma holatini '${order.status}' dan '${newStatus}' ga o'zgartirib bo'lmaydi.`
      );
    }

    this.conn
      .prepare("UPDATE orders SET status = ? WHERE id = ?")
      .run(newStatus, orderId);

    return this.getOrder(orderId);
  }
}
