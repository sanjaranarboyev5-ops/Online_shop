import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { adminOrderStatusKeyboard } from "./keyboards/index.js";
import { STATUS_LABELS, formatOrderText } from "./utils/index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEBAPP_DIR = path.join(__dirname, "webapp");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

const MAX_BODY_BYTES = 1024 * 1024;
const DEMO_USER_ID = 999000999;

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function escapeXml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildPlaceholderSvg(product) {
  const palette = [
    ["#2563eb", "#1d4ed8", "📱"],
    ["#7c3aed", "#5b21b6", "💻"],
    ["#059669", "#047857", "🎧"],
    ["#db2777", "#9d174d", "⌚️"],
    ["#ea580c", "#c2410c", "🛍"],
  ];
  const idx = Math.abs(Number(product.category_id || product.id || 0)) % palette.length;
  const [c1, c2, icon] = palette[idx];
  const title = escapeXml(String(product.name || "Mahsulot").slice(0, 26));
  const cat = escapeXml(String(product.category_name || "Do'kon").slice(0, 24));

  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="450" viewBox="0 0 600 450">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${c1}" />
      <stop offset="100%" stop-color="${c2}" />
    </linearGradient>
  </defs>
  <rect width="600" height="450" fill="url(#g)" rx="24" />
  <circle cx="510" cy="80" r="90" fill="rgba(255,255,255,0.08)" />
  <circle cx="90" cy="390" r="110" fill="rgba(255,255,255,0.08)" />
  <text x="300" y="195" text-anchor="middle" font-size="92">${icon}</text>
  <text x="300" y="275" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="24" font-weight="700" fill="#ffffff">${title}</text>
  <text x="300" y="315" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="16" fill="rgba(255,255,255,0.85)">${cat}</text>
</svg>`;
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("So'rov hajmi juda katta."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("Noto'g'ri JSON formati."));
      }
    });
    req.on("error", reject);
  });
}

function verifyTelegramInitData(initDataRaw, botToken) {
  const params = new URLSearchParams(initDataRaw);
  const hash = params.get("hash");
  if (!hash) return null;

  const pairs = [];
  for (const [key, value] of params.entries()) {
    if (key !== "hash") {
      pairs.push(`${key}=${value}`);
    }
  }
  pairs.sort();
  const dataCheckString = pairs.join("\n");

  const secretKey = crypto
    .createHmac("sha256", "WebAppData")
    .update(botToken)
    .digest();
  const expectedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  const hashBuf = Buffer.from(hash, "hex");
  const expectedBuf = Buffer.from(expectedHash, "hex");
  if (
    hashBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(hashBuf, expectedBuf)
  ) {
    return null;
  }

  const userJson = params.get("user");
  if (!userJson) return null;
  try {
    return JSON.parse(userJson);
  } catch {
    return null;
  }
}

export function startWebServer({ bot, db, config }) {
  const filePathCache = new Map();

  function resolveUser(req) {
    const initData = req.headers["x-telegram-init-data"];
    if (typeof initData === "string" && initData.trim()) {
      const tgUser = verifyTelegramInitData(initData.trim(), config.botToken);
      if (!tgUser || !tgUser.id) {
        return { error: "Telegram initData tasdiqlanmadi." };
      }
      const fullName =
        [tgUser.first_name, tgUser.last_name].filter(Boolean).join(" ") ||
        "Telegram foydalanuvchi";
      db.upsertUser(tgUser.id, fullName, tgUser.username || null);
      return {
        telegramId: Number(tgUser.id),
        fullName,
        username: tgUser.username || null,
        isAdmin: config.adminIds.includes(Number(tgUser.id)),
        isPreview: false,
      };
    }

    // Brauzerda to'g'ridan-to'g'ri ko'rish uchun demo foydalanuvchi
    db.upsertUser(DEMO_USER_ID, "Brauzer mehmoni", null);
    return {
      telegramId: DEMO_USER_ID,
      fullName: "Brauzer mehmoni",
      username: null,
      isAdmin: false,
      isPreview: true,
    };
  }

  async function handlePhoto(res, productId) {
    const product = db.getProduct(productId);
    if (!product) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    const photoId = product.photo_id;
    if (photoId && photoId.startsWith("/assets/")) {
      await serveStatic(res, photoId);
      return;
    }

    if (photoId && /^https?:\/\//i.test(photoId)) {
      res.writeHead(302, { Location: photoId });
      res.end();
      return;
    }

    if (photoId) {
      try {
        let tgFilePath = filePathCache.get(photoId);
        if (!tgFilePath) {
          const fileInfo = await bot.api.getFile(photoId);
          tgFilePath = fileInfo.file_path;
          if (tgFilePath) {
            filePathCache.set(photoId, tgFilePath);
          }
        }
        if (tgFilePath) {
          const tgUrl = `https://api.telegram.org/file/bot${config.botToken}/${tgFilePath}`;
          const imgResp = await fetch(tgUrl);
          if (imgResp.ok) {
            const contentType =
              imgResp.headers.get("content-type") || "image/jpeg";
            const buf = Buffer.from(await imgResp.arrayBuffer());
            res.writeHead(200, {
              "Content-Type": contentType,
              "Cache-Control": "public, max-age=3600",
            });
            res.end(buf);
            return;
          }
        }
      } catch (err) {
        console.warn("[WARN] Telegram rasmini yuklashda xato:", err?.message || err);
      }
    }

    const svg = buildPlaceholderSvg(product);
    res.writeHead(200, {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    });
    res.end(svg);
  }

  async function serveStatic(res, pathname) {
    const relPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const resolved = path.resolve(WEBAPP_DIR, relPath);
    if (!resolved.startsWith(WEBAPP_DIR)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    try {
      const data = await fs.readFile(resolved);
      const ext = path.extname(resolved).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
        "Cache-Control": ext === ".html" ? "no-store" : "public, max-age=60",
      });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end("Not found");
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      const pathname = url.pathname;
      const method = req.method || "GET";

      if (method === "GET" && pathname === "/health") {
        sendJson(res, 200, { status: "ok", uptime: Math.floor(process.uptime()) });
        return;
      }

      // Photo route (no auth needed for img tags)
      const photoMatch = pathname.match(/^\/api\/photo\/(\d+)$/);
      if (method === "GET" && photoMatch) {
        await handlePhoto(res, Number(photoMatch[1]));
        return;
      }

      if (!pathname.startsWith("/api/")) {
        await serveStatic(res, pathname);
        return;
      }

      const user = resolveUser(req);
      if (user.error) {
        sendJson(res, 401, { error: user.error });
        return;
      }

      // -------------------- CLIENT API --------------------

      if (method === "GET" && pathname === "/api/bootstrap") {
        const categories = db.getCategories();
        const products = db.getAllProducts().map((p) => ({
          ...p,
          image_url: `/api/photo/${p.id}`,
        }));
        const cartItems = db.getCartItems(user.telegramId);
        sendJson(res, 200, {
          shop: {
            name: config.shopName,
            phone: config.shopPhone,
            address: config.shopAddress,
            workHours: config.shopWorkHours,
            telegram: config.shopTelegram,
          },
          user: {
            telegramId: user.telegramId,
            fullName: user.fullName,
            isAdmin: user.isAdmin,
            isPreview: user.isPreview,
          },
          categories,
          products,
          cartItems,
        });
        return;
      }

      if (method === "GET" && pathname === "/api/cart") {
        sendJson(res, 200, { items: db.getCartItems(user.telegramId) });
        return;
      }

      if (method === "POST" && pathname === "/api/cart/add") {
        const body = await readJsonBody(req);
        const productId = Number(body.productId);
        const quantity = Math.max(1, Math.min(Number(body.quantity || 1), 99));
        const product = db.getProduct(productId);
        if (!product) {
          sendJson(res, 404, { error: "Mahsulot topilmadi." });
          return;
        }
        db.addToCart(user.telegramId, productId, quantity);
        sendJson(res, 200, { items: db.getCartItems(user.telegramId) });
        return;
      }

      if (method === "POST" && pathname === "/api/cart/update") {
        const body = await readJsonBody(req);
        const productId = Number(body.productId);
        const delta = Number(body.delta || 0);
        if (body.remove) {
          db.removeCartItem(user.telegramId, productId);
        } else {
          db.updateCartItemDelta(user.telegramId, productId, delta);
        }
        sendJson(res, 200, { items: db.getCartItems(user.telegramId) });
        return;
      }

      if (method === "POST" && pathname === "/api/cart/clear") {
        db.clearCart(user.telegramId);
        sendJson(res, 200, { items: [] });
        return;
      }

      if (method === "GET" && pathname === "/api/orders") {
        sendJson(res, 200, { orders: db.getUserOrders(user.telegramId) });
        return;
      }

      if (method === "POST" && pathname === "/api/orders") {
        const body = await readJsonBody(req);
        const customerName = String(body.customerName || "").trim();
        const phone = String(body.phone || "").trim();
        const address = String(body.address || "").trim();

        if (customerName.length < 2) {
          sendJson(res, 400, { error: "Ismingizni kiriting (kamida 2 ta belgi)." });
          return;
        }
        if (phone.replace(/\D/g, "").length < 9) {
          sendJson(res, 400, { error: "To'g'ri telefon raqam kiriting." });
          return;
        }
        if (address.length < 4) {
          sendJson(res, 400, { error: "Yetkazib berish manzilini kiriting." });
          return;
        }

        let order;
        try {
          order = db.createOrderFromCart({
            telegramId: user.telegramId,
            customerName,
            phone,
            address,
          });
        } catch (err) {
          sendJson(res, 400, { error: err.message });
          return;
        }

        // Notify admins in Telegram
        const adminText = `🔔 <b>Yangi buyurtma keldi (Sayt/Mini App)!</b>\n\n${formatOrderText(order, true)}`;
        const adminMarkup = adminOrderStatusKeyboard(order.id, order.status);
        for (const adminId of config.adminIds) {
          bot.api
            .sendMessage(adminId, adminText, {
              reply_markup: adminMarkup,
              parse_mode: "HTML",
            })
            .catch((err) =>
              console.error(`[ERROR] Adminga (${adminId}) xabar yuborishda xato:`, err?.message || err)
            );
        }

        // Notify real Telegram user
        if (!user.isPreview) {
          bot.api
            .sendMessage(
              user.telegramId,
              `✅ <b>Buyurtmangiz qabul qilindi!</b>\n\n${formatOrderText(order, true)}`,
              { parse_mode: "HTML" }
            )
            .catch((err) =>
              console.warn("[WARN] Mijozga buyurtma xabarini yuborishda xato:", err?.message || err)
            );
        }

        sendJson(res, 201, { order });
        return;
      }

      // -------------------- ADMIN API --------------------

      if (pathname.startsWith("/api/admin/")) {
        if (!user.isAdmin) {
          sendJson(res, 403, { error: "Admin huquqi talab qilinadi." });
          return;
        }

        if (method === "POST" && pathname === "/api/admin/categories") {
          const body = await readJsonBody(req);
          const id = db.addCategory(body.name);
          sendJson(res, 201, { id, categories: db.getCategories() });
          return;
        }

        const delCatMatch = pathname.match(/^\/api\/admin\/categories\/(\d+)$/);
        if (method === "DELETE" && delCatMatch) {
          db.deleteCategory(Number(delCatMatch[1]));
          sendJson(res, 200, { categories: db.getCategories() });
          return;
        }

        if (method === "POST" && pathname === "/api/admin/products") {
          const body = await readJsonBody(req);
          const categoryId = Number(body.categoryId);
          const name = String(body.name || "").trim();
          const price = Number(body.price);
          const description = String(body.description || "").trim();
          const photoId = body.photoUrl ? String(body.photoUrl).trim() : null;

          if (!categoryId || !name || !Number.isInteger(price) || price <= 0 || !description) {
            sendJson(res, 400, { error: "Barcha maydonlarni to'g'ri to'ldiring." });
            return;
          }

          const id = db.addProduct({ categoryId, name, price, description, photoId });
          sendJson(res, 201, { id });
          return;
        }

        const delProdMatch = pathname.match(/^\/api\/admin\/products\/(\d+)$/);
        if (method === "DELETE" && delProdMatch) {
          db.deleteProduct(Number(delProdMatch[1]));
          sendJson(res, 200, { ok: true });
          return;
        }

        if (method === "GET" && pathname === "/api/admin/orders") {
          sendJson(res, 200, { orders: db.getOrders(null, 30) });
          return;
        }

        const ordStatusMatch = pathname.match(/^\/api\/admin\/orders\/(\d+)\/status$/);
        if (method === "PATCH" && ordStatusMatch) {
          const body = await readJsonBody(req);
          const updated = db.updateOrderStatus(
            Number(ordStatusMatch[1]),
            String(body.status || "")
          );
          const label = STATUS_LABELS[updated.status] || updated.status;
          if (updated.customer_telegram_id && updated.customer_telegram_id !== DEMO_USER_ID) {
            bot.api
              .sendMessage(
                updated.customer_telegram_id,
                `📢 <b>Buyurtmangiz #${updated.id} holati yangilandi!</b>\n\nYangi holat: <b>${label}</b>`,
                { parse_mode: "HTML" }
              )
              .catch(() => {});
          }
          sendJson(res, 200, { order: updated });
          return;
        }
      }

      sendJson(res, 404, { error: "Topilmadi." });
    } catch (err) {
      console.error("[WEB ERROR]", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: err?.message || "Server xatoligi." });
      }
    }
  });

  return new Promise((resolve, reject) => {
    server.once("error", (err) => {
      if (err?.code === "EADDRINUSE") {
        reject(
          new Error(
            `${config.port}-port band. Oldingi bot jarayonini to'xtatib qayta ishga tushiring.`
          )
        );
      } else {
        reject(err);
      }
    });
    server.listen(config.port, "0.0.0.0", () => {
      console.log(
        `${new Date().toISOString()} | INFO  | Sayt / Mini App server ishga tushdi: http://localhost:${config.port}`
      );
      resolve(server);
    });
  });
}
