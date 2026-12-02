import { Composer } from "grammy";
import {
  BTN_CATALOG,
  cartKeyboard,
  categoriesKeyboard,
  productCardKeyboard,
  productsKeyboard,
} from "../keyboards/index.js";
import { clearSessionState } from "../states/index.js";
import {
  escapeHtml,
  formatCartText,
  formatProductText,
  safeEditOrReplace,
} from "../utils/index.js";

export function createCatalogHandler(db, config) {
  const composer = new Composer();

  composer.hears(BTN_CATALOG, async (ctx) => {
    clearSessionState(ctx);
    const categories = db.getCategories();
    if (categories.length === 0) {
      await ctx.reply("📂 Hozircha kategoriyalar mavjud emas.");
      return;
    }

    await ctx.reply("📂 <b>Kategoriyani tanlang:</b>", {
      reply_markup: categoriesKeyboard(categories, config.webappUrl),
      parse_mode: "HTML",
    });
  });

  composer.callbackQuery("catnav:categories", async (ctx) => {
    const categories = db.getCategories();
    if (categories.length === 0) {
      await safeEditOrReplace(ctx, "📂 Hozircha kategoriyalar mavjud emas.");
      await ctx.answerCallbackQuery();
      return;
    }

    await safeEditOrReplace(ctx, "📂 <b>Kategoriyani tanlang:</b>", {
      replyMarkup: categoriesKeyboard(categories, config.webappUrl),
    });
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery("catnav:cart", async (ctx) => {
    const cartItems = db.getCartItems(ctx.from.id);
    await safeEditOrReplace(ctx, formatCartText(cartItems), {
      replyMarkup: cartKeyboard(cartItems),
    });
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery(/^cat:(\d+)$/, async (ctx) => {
    const categoryId = Number(ctx.match[1]);
    const category = db.getCategory(categoryId);
    if (!category) {
      await ctx.answerCallbackQuery({
        text: "Kategoriya topilmadi.",
        show_alert: true,
      });
      return;
    }

    const products = db.getProductsByCategory(categoryId);
    const catName = escapeHtml(category.name);
    if (products.length === 0) {
      await safeEditOrReplace(
        ctx,
        `📁 <b>${catName}</b>\n\nBu kategoriyada hozircha mahsulotlar yo'q.`,
        { replyMarkup: productsKeyboard([]) }
      );
      await ctx.answerCallbackQuery();
      return;
    }

    await safeEditOrReplace(ctx, `📁 <b>${catName}</b> — mahsulotni tanlang:`, {
      replyMarkup: productsKeyboard(products),
    });
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery(/^prod:view:(\d+):(\d+)$/, async (ctx) => {
    const productId = Number(ctx.match[1]);
    const qty = Math.max(1, Number(ctx.match[2]));
    const product = db.getProduct(productId);
    if (!product) {
      await ctx.answerCallbackQuery({
        text: "Mahsulot topilmadi.",
        show_alert: true,
      });
      return;
    }

    await safeEditOrReplace(ctx, formatProductText(product), {
      replyMarkup: productCardKeyboard(product.id, product.category_id, qty),
      photoId: product.photo_id,
    });
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery(/^prod:qty:(\d+):(\d+)$/, async (ctx) => {
    const productId = Number(ctx.match[1]);
    const qty = Math.max(1, Math.min(Number(ctx.match[2]), 999));
    const product = db.getProduct(productId);
    if (!product) {
      await ctx.answerCallbackQuery({
        text: "Mahsulot topilmadi.",
        show_alert: true,
      });
      return;
    }

    try {
      await ctx.editMessageReplyMarkup({
        reply_markup: productCardKeyboard(product.id, product.category_id, qty),
      });
    } catch (err) {
      if (!String(err?.description || err?.message || "").includes("not modified")) {
        console.warn("[WARN] Mahsulot tugmalarini yangilashda xato:", err?.message || err);
      }
    }
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery(/^prod:add:(\d+):(\d+)$/, async (ctx) => {
    const productId = Number(ctx.match[1]);
    const qty = Math.max(1, Number(ctx.match[2]));
    const product = db.getProduct(productId);
    if (!product) {
      await ctx.answerCallbackQuery({
        text: "Mahsulot topilmadi.",
        show_alert: true,
      });
      return;
    }

    const user = ctx.from;
    const fullName = [user.first_name, user.last_name].filter(Boolean).join(" ") || "Foydalanuvchi";
    db.upsertUser(user.id, fullName, user.username || null);
    db.addToCart(user.id, product.id, qty);

    await ctx.answerCallbackQuery({
      text: `✅ ${product.name} (${qty} dona) savatga qo'shildi!`,
      show_alert: false,
    });
  });

  composer.callbackQuery(/^prod:noop:/, async (ctx) => {
    await ctx.answerCallbackQuery();
  });

  return composer;
}
