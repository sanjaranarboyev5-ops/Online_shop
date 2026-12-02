import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { InputFile } from "grammy";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEBAPP_DIR = path.resolve(__dirname, "..", "webapp");

export function resolvePhotoInput(photoId) {
  if (!photoId) return null;
  if (photoId.startsWith("/assets/")) {
    if (photoId.toLowerCase().endsWith(".svg")) {
      return null;
    }
    const absPath = path.resolve(WEBAPP_DIR, photoId.slice(1));
    if (absPath.startsWith(WEBAPP_DIR) && fs.existsSync(absPath)) {
      return new InputFile(absPath);
    }
    return null;
  }
  return photoId;
}

export const STATUS_LABELS = {
  new: "🆕 Yangi",
  confirmed: "✅ Tasdiqlandi",
  delivered: "🚚 Yetkazildi",
  canceled: "❌ Bekor qilindi",
};

export const STATUS_EMOJI = {
  new: "🆕",
  confirmed: "✅",
  delivered: "🚚",
  canceled: "❌",
};

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function formatPrice(amount) {
  return (
    String(Math.trunc(Number(amount))).replace(/\B(?=(\d{3})+(?!\d))/g, " ") +
    " so'm"
  );
}

export function formatProductText(product) {
  const lines = [`<b>${escapeHtml(product.name)}</b>`];
  if (product.category_name) {
    lines.push(`📂 Kategoriya: <i>${escapeHtml(product.category_name)}</i>`);
  }
  lines.push(`💰 Narxi: <b>${formatPrice(product.price)}</b>`);
  lines.push(`\n📝 ${escapeHtml(product.description)}`);
  return lines.join("\n");
}

export function formatCartText(cartItems) {
  if (!cartItems || cartItems.length === 0) {
    return "🛒 <b>Savatingiz hozircha bo'sh.</b>\n\nKatalogdan mahsulot tanlang!";
  }

  const lines = ["🛒 <b>Savatingizdagi mahsulotlar:</b>\n"];
  let total = 0;
  cartItems.forEach((item, idx) => {
    const qty = Number(item.quantity);
    const unitPrice = Number(item.price);
    const lineTotal = Number(item.line_total);
    total += lineTotal;
    lines.push(
      `${idx + 1}. <b>${escapeHtml(item.name)}</b>\n` +
        `   ${qty} x ${formatPrice(unitPrice)} = <b>${formatPrice(lineTotal)}</b>`
    );
  });

  lines.push(`\n💳 <b>Umumiy summa: ${formatPrice(total)}</b>`);
  return lines.join("\n");
}

export function formatOrderText(order, includeCustomer = true) {
  const statusLabel = STATUS_LABELS[order.status] || order.status;
  const lines = [
    `🧾 <b>Buyurtma #${order.id}</b>`,
    `📊 Holati: <b>${statusLabel}</b>`,
    `🕒 Sana: ${escapeHtml(order.created_at)}`,
  ];

  if (includeCustomer) {
    lines.push(
      `👤 Mijoz: ${escapeHtml(order.customer_name)}`,
      `📞 Telefon: ${escapeHtml(order.phone)}`,
      `📍 Manzil: ${escapeHtml(order.address)}`
    );
  }

  lines.push("\n<b>Mahsulotlar:</b>");
  (order.items || []).forEach((item, idx) => {
    const qty = Number(item.quantity);
    const unitPrice = Number(item.unit_price);
    lines.push(
      `${idx + 1}. ${escapeHtml(item.product_name)} — ${qty} x ${formatPrice(unitPrice)} = ${formatPrice(qty * unitPrice)}`
    );
  });

  lines.push(`\n💰 <b>Jami summa: ${formatPrice(order.total_amount)}</b>`);
  lines.push("💵 To'lov turi: Yetkazib berilganda naqd");
  return lines.join("\n");
}

/**
 * Inline tugma bosilganda xabarni o'z joyida yangilaydi (edit).
 * Matn -> rasm yoki rasm -> matn o'tishida xabarlar yig'ilib qolmasligi uchun
 * eski xabarni o'chirib yangisini yuboradi.
 */
export async function safeEditOrReplace(
  ctx,
  text,
  { replyMarkup = undefined, photoId = null } = {}
) {
  const msg = ctx.callbackQuery?.message;
  const resolvedPhoto = resolvePhotoInput(photoId);
  if (!msg) {
    if (resolvedPhoto) {
      return ctx.replyWithPhoto(resolvedPhoto, {
        caption: text,
        reply_markup: replyMarkup,
        parse_mode: "HTML",
      });
    }
    return ctx.reply(text, {
      reply_markup: replyMarkup,
      parse_mode: "HTML",
    });
  }

  const hasPhoto = Boolean(msg.photo && msg.photo.length > 0);

  if (resolvedPhoto) {
    if (hasPhoto) {
      try {
        return await ctx.editMessageCaption({
          caption: text,
          reply_markup: replyMarkup,
          parse_mode: "HTML",
        });
      } catch (err) {
        if (String(err?.description || err?.message || "").includes("not modified")) {
          return msg;
        }
      }
    }

    try {
      await ctx.deleteMessage();
    } catch {
      // ignore if message cannot be deleted
    }

    try {
      return await ctx.replyWithPhoto(resolvedPhoto, {
        caption: text,
        reply_markup: replyMarkup,
        parse_mode: "HTML",
      });
    } catch (err) {
      console.warn("[WARN] Rasmni yuborib bo'lmadi:", err?.message || err);
      return ctx.reply(text, {
        reply_markup: replyMarkup,
        parse_mode: "HTML",
      });
    }
  }

  if (!hasPhoto) {
    try {
      return await ctx.editMessageText(text, {
        reply_markup: replyMarkup,
        parse_mode: "HTML",
      });
    } catch (err) {
      if (String(err?.description || err?.message || "").includes("not modified")) {
        return msg;
      }
    }
  }

  try {
    await ctx.deleteMessage();
  } catch {
    // ignore if message cannot be deleted
  }

  return ctx.reply(text, {
    reply_markup: replyMarkup,
    parse_mode: "HTML",
  });
}
