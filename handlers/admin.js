import { Composer } from "grammy";
import {
  adminCategoriesKeyboard,
  adminCategoryProductsKeyboard,
  adminConfirmDeleteCategoryKeyboard,
  adminConfirmDeleteProductKeyboard,
  adminMainKeyboard,
  adminOrderStatusKeyboard,
  adminOrdersListKeyboard,
  adminPickCategoryKeyboard,
  adminProductDetailKeyboard,
  adminProductsMenuKeyboard,
  adminSkipPhotoKeyboard,
  cancelKeyboard,
  mainMenuKeyboard,
} from "../keyboards/index.js";
import { ADMIN_STATES, clearSessionState } from "../states/index.js";
import {
  STATUS_EMOJI,
  STATUS_LABELS,
  escapeHtml,
  formatOrderText,
  formatProductText,
  safeEditOrReplace,
} from "../utils/index.js";

function parsePrice(rawText) {
  const cleaned = String(rawText || "").replace(/[\s_,]/g, "");
  if (!/^\d+$/.test(cleaned)) return null;
  const value = Number(cleaned);
  if (!Number.isSafeInteger(value) || value <= 0) return null;
  return value;
}

export function createAdminHandler(db, config) {
  const composer = new Composer();

  function isAdmin(ctx) {
    return Boolean(ctx.from && config.adminIds.includes(ctx.from.id));
  }

  async function showAdminCategories(ctx, edit = true) {
    const categories = db.getCategories();
    const text =
      "📂 <b>Kategoriyalar boshqaruvi</b>\n\n" +
      "Kategoriya qo'shish yoki o'chirish uchun tugmani bosing:";
    const markup = adminCategoriesKeyboard(categories);
    if (edit) {
      await safeEditOrReplace(ctx, text, { replyMarkup: markup });
    } else {
      await ctx.reply(text, { reply_markup: markup, parse_mode: "HTML" });
    }
  }

  async function showAdminProductCard(ctx, productId, edit = true) {
    const product = db.getProduct(productId);
    if (!product) {
      const text = "❌ Mahsulot topilmadi.";
      if (edit) {
        await safeEditOrReplace(ctx, text, { replyMarkup: adminMainKeyboard() });
      } else {
        await ctx.reply(text, { reply_markup: adminMainKeyboard() });
      }
      return;
    }

    const text = formatProductText(product);
    const markup = adminProductDetailKeyboard(product.id, product.category_id);
    if (edit) {
      await safeEditOrReplace(ctx, text, {
        replyMarkup: markup,
        photoId: product.photo_id,
      });
    } else if (product.photo_id) {
      await ctx.replyWithPhoto(product.photo_id, {
        caption: text,
        reply_markup: markup,
        parse_mode: "HTML",
      });
    } else {
      await ctx.reply(text, { reply_markup: markup, parse_mode: "HTML" });
    }
  }

  // -------------------- /admin COMMAND --------------------

  composer.command("admin", async (ctx) => {
    if (!isAdmin(ctx)) {
      await ctx.reply("⛔ Sizda admin panelga kirish huquqi yo'q.");
      return;
    }
    clearSessionState(ctx);
    await ctx.reply("🛠 <b>Admin panel</b>\n\nKerakli bo'limni tanlang:", {
      reply_markup: adminMainKeyboard(),
      parse_mode: "HTML",
    });
  });

  // Protect all admin callbacks
  composer.callbackQuery(/^(adm|admcat|admprod|admord):/, async (ctx, next) => {
    if (!isAdmin(ctx)) {
      await ctx.answerCallbackQuery({
        text: "⛔ Ruxsat yo'q.",
        show_alert: true,
      });
      return;
    }
    return next();
  });

  // -------------------- ADMIN HOME --------------------

  composer.callbackQuery("adm:home", async (ctx) => {
    clearSessionState(ctx);
    await safeEditOrReplace(ctx, "🛠 <b>Admin panel</b>\n\nKerakli bo'limni tanlang:", {
      replyMarkup: adminMainKeyboard(),
    });
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery("adm:close", async (ctx) => {
    clearSessionState(ctx);
    try {
      await ctx.deleteMessage();
    } catch {
      await safeEditOrReplace(ctx, "Admin panel yopildi.");
    }
    await ctx.answerCallbackQuery();
  });

  // -------------------- CATEGORIES --------------------

  composer.callbackQuery("adm:categories", async (ctx) => {
    clearSessionState(ctx);
    await showAdminCategories(ctx, true);
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery("adm:add_cat", async (ctx) => {
    ctx.session.step = ADMIN_STATES.ADD_CAT_NAME;
    ctx.session.data = {};
    await ctx.answerCallbackQuery();
    await ctx.reply("➕ Yangi kategoriya nomini kiriting:", {
      reply_markup: cancelKeyboard(),
    });
  });

  composer.callbackQuery(/^admcat:del:(\d+)$/, async (ctx) => {
    const categoryId = Number(ctx.match[1]);
    const cat = db.getCategory(categoryId);
    if (!cat) {
      await ctx.answerCallbackQuery({
        text: "Kategoriya topilmadi.",
        show_alert: true,
      });
      return;
    }

    await safeEditOrReplace(
      ctx,
      `⚠️ <b>${escapeHtml(cat.name)}</b> kategoriyasini o'chirmoqchimisiz?\n\n` +
        "Diqqat: ushbu kategoriyadagi barcha mahsulotlar ham o'chib ketadi!",
      { replyMarkup: adminConfirmDeleteCategoryKeyboard(cat.id) }
    );
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery(/^admcat:confirm_del:(\d+)$/, async (ctx) => {
    db.deleteCategory(Number(ctx.match[1]));
    await showAdminCategories(ctx, true);
    await ctx.answerCallbackQuery({ text: "🗑 Kategoriya o'chirildi." });
  });

  // -------------------- PRODUCTS --------------------

  composer.callbackQuery("adm:products", async (ctx) => {
    clearSessionState(ctx);
    const categories = db.getCategories();
    await safeEditOrReplace(
      ctx,
      "📦 <b>Mahsulotlar boshqaruvi</b>\n\n" +
        "Yangi mahsulot qo'shing yoki tahrirlash uchun kategoriyani tanlang:",
      { replyMarkup: adminProductsMenuKeyboard(categories) }
    );
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery("adm:add_prod", async (ctx) => {
    const categories = db.getCategories();
    if (categories.length === 0) {
      await ctx.answerCallbackQuery({
        text: "Avval kamida bitta kategoriya qo'shing!",
        show_alert: true,
      });
      return;
    }

    ctx.session.step = ADMIN_STATES.ADD_PROD_CATEGORY;
    ctx.session.data = {};
    await safeEditOrReplace(
      ctx,
      "1/5. <b>Mahsulot kategoriyasini tanlang:</b>",
      {
        replyMarkup: adminPickCategoryKeyboard(
          categories,
          "pick_for_prod",
          0,
          "adm:products"
        ),
      }
    );
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery(/^admcat:pick_for_prod:(\d+)$/, async (ctx) => {
    if (ctx.session.step !== ADMIN_STATES.ADD_PROD_CATEGORY) {
      await ctx.answerCallbackQuery({
        text: "Avval 'Mahsulot qo'shish' tugmasini bosing.",
        show_alert: true,
      });
      return;
    }

    ctx.session.data.categoryId = Number(ctx.match[1]);
    ctx.session.step = ADMIN_STATES.ADD_PROD_NAME;
    await ctx.answerCallbackQuery();
    await ctx.reply("2/5. Mahsulot <b>nomini</b> kiriting:", {
      reply_markup: cancelKeyboard(),
      parse_mode: "HTML",
    });
  });

  composer.callbackQuery("admprod:skip_photo", async (ctx) => {
    if (ctx.session.step !== ADMIN_STATES.ADD_PROD_PHOTO) {
      await ctx.answerCallbackQuery();
      return;
    }

    const d = ctx.session.data;
    const productId = db.addProduct({
      categoryId: Number(d.categoryId),
      name: d.name,
      price: Number(d.price),
      description: d.description,
      photoId: null,
    });

    clearSessionState(ctx);
    await ctx.answerCallbackQuery({ text: "Mahsulot saqlandi." });
    await ctx.reply("✅ Mahsulot rasmsiz saqlandi!", {
      reply_markup: mainMenuKeyboard(config.webappUrl),
    });
    await showAdminProductCard(ctx, productId, false);
  });

  composer.callbackQuery(/^admcat:browse_prods:(\d+)$/, async (ctx) => {
    const categoryId = Number(ctx.match[1]);
    const cat = db.getCategory(categoryId);
    if (!cat) {
      await ctx.answerCallbackQuery({
        text: "Kategoriya topilmadi.",
        show_alert: true,
      });
      return;
    }

    const products = db.getProductsByCategory(cat.id);
    const catName = escapeHtml(cat.name);
    if (products.length === 0) {
      await safeEditOrReplace(ctx, `📂 <b>${catName}</b> — mahsulotlar yo'q.`, {
        replyMarkup: adminCategoryProductsKeyboard([]),
      });
      await ctx.answerCallbackQuery();
      return;
    }

    await safeEditOrReplace(
      ctx,
      `📂 <b>${catName}</b> — tahrirlash uchun mahsulotni tanlang:`,
      { replyMarkup: adminCategoryProductsKeyboard(products) }
    );
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery(/^admprod:view:(\d+)$/, async (ctx) => {
    await showAdminProductCard(ctx, Number(ctx.match[1]), true);
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery(
    /^admprod:(edit_name|edit_price|edit_desc|edit_photo):(\d+)$/,
    async (ctx) => {
      const action = ctx.match[1];
      const productId = Number(ctx.match[2]);
      const fieldMap = {
        edit_name: ["name", "✏️ Mahsulotning yangi nomini kiriting:"],
        edit_price: ["price", "💰 Mahsulotning yangi narxini kiriting (so'mda):"],
        edit_desc: ["description", "📝 Mahsulotning yangi tavsifini kiriting:"],
        edit_photo: ["photo_id", "🖼 Mahsulotning yangi rasmini yuboring:"],
      };

      const [field, prompt] = fieldMap[action];
      ctx.session.step = ADMIN_STATES.EDIT_PROD_VALUE;
      ctx.session.data = { productId, field };
      await ctx.answerCallbackQuery();
      await ctx.reply(prompt, { reply_markup: cancelKeyboard() });
    }
  );

  composer.callbackQuery(/^admprod:edit_cat:(\d+)$/, async (ctx) => {
    const productId = Number(ctx.match[1]);
    const categories = db.getCategories();
    await safeEditOrReplace(
      ctx,
      "📂 Mahsulot uchun yangi kategoriyani tanlang:",
      {
        replyMarkup: adminPickCategoryKeyboard(
          categories,
          "set_prod_cat",
          productId,
          `admprod:view:${productId}`
        ),
      }
    );
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery(/^admcat:set_prod_cat:(\d+):(\d+)$/, async (ctx) => {
    const categoryId = Number(ctx.match[1]);
    const productId = Number(ctx.match[2]);
    db.updateProductField(productId, "category_id", categoryId);
    await showAdminProductCard(ctx, productId, true);
    await ctx.answerCallbackQuery({ text: "✅ Kategoriya o'zgartirildi." });
  });

  composer.callbackQuery(/^admprod:del:(\d+)$/, async (ctx) => {
    const productId = Number(ctx.match[1]);
    const product = db.getProduct(productId);
    if (!product) {
      await ctx.answerCallbackQuery({
        text: "Mahsulot topilmadi.",
        show_alert: true,
      });
      return;
    }

    await safeEditOrReplace(
      ctx,
      `⚠️ <b>${escapeHtml(product.name)}</b> mahsulotini o'chirmoqchimisiz?`,
      { replyMarkup: adminConfirmDeleteProductKeyboard(product.id) }
    );
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery(/^admprod:confirm_del:(\d+)$/, async (ctx) => {
    const productId = Number(ctx.match[1]);
    const product = db.getProduct(productId);
    const categoryId = product?.category_id ?? null;
    db.deleteProduct(productId);

    if (categoryId !== null) {
      const products = db.getProductsByCategory(categoryId);
      await safeEditOrReplace(
        ctx,
        "🗑 Mahsulot o'chirildi. Qolgan mahsulotlar:",
        { replyMarkup: adminCategoryProductsKeyboard(products) }
      );
    } else {
      await safeEditOrReplace(ctx, "🗑 Mahsulot o'chirildi.", {
        replyMarkup: adminMainKeyboard(),
      });
    }
    await ctx.answerCallbackQuery({ text: "🗑 Mahsulot o'chirildi." });
  });

  // -------------------- ORDERS --------------------

  composer.callbackQuery("adm:orders", async (ctx) => {
    const orders = db.getOrders(null, 15);
    const text =
      orders.length > 0
        ? "🧾 <b>Buyurtmalar ro'yxati</b>\n\nHolat bo'yicha saralang yoki buyurtmani oching:"
        : "🧾 Hozircha buyurtmalar yo'q.";
    await safeEditOrReplace(ctx, text, {
      replyMarkup: adminOrdersListKeyboard(orders, STATUS_EMOJI),
    });
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery(/^admord:filter:(all|new|confirmed|delivered|canceled)$/, async (ctx) => {
    const val = ctx.match[1];
    const status = val === "all" ? null : val;
    const orders = db.getOrders(status, 15);
    const label = status ? STATUS_LABELS[status] || status : "Barcha";
    const text =
      orders.length > 0
        ? `🧾 <b>${label} buyurtmalar:</b>`
        : `🧾 <b>${label}</b> buyurtmalar topilmadi.`;
    await safeEditOrReplace(ctx, text, {
      replyMarkup: adminOrdersListKeyboard(orders, STATUS_EMOJI),
    });
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery(/^admord:view:(\d+)$/, async (ctx) => {
    const order = db.getOrder(Number(ctx.match[1]));
    if (!order) {
      await ctx.answerCallbackQuery({
        text: "Buyurtma topilmadi.",
        show_alert: true,
      });
      return;
    }

    await safeEditOrReplace(ctx, formatOrderText(order, true), {
      replyMarkup: adminOrderStatusKeyboard(order.id, order.status, true),
    });
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery(/^admord:status:(\d+):(confirmed|delivered|canceled)$/, async (ctx) => {
    const orderId = Number(ctx.match[1]);
    const newStatus = ctx.match[2];

    let updatedOrder;
    try {
      updatedOrder = db.updateOrderStatus(orderId, newStatus);
    } catch (err) {
      await ctx.answerCallbackQuery({ text: err.message, show_alert: true });
      return;
    }

    const keyboardRows = ctx.callbackQuery?.message?.reply_markup?.inline_keyboard || [];
    const hasBack = keyboardRows.some((row) =>
      row.some((btn) => btn.callback_data === "adm:orders")
    );

    await safeEditOrReplace(ctx, formatOrderText(updatedOrder, true), {
      replyMarkup: adminOrderStatusKeyboard(
        updatedOrder.id,
        updatedOrder.status,
        hasBack
      ),
    });

    const newStatusLabel =
      STATUS_LABELS[updatedOrder.status] || updatedOrder.status;
    await ctx.answerCallbackQuery({
      text: `Holat yangilandi: ${newStatusLabel}`,
    });

    if (updatedOrder.customer_telegram_id) {
      try {
        await ctx.api.sendMessage(
          updatedOrder.customer_telegram_id,
          `📢 <b>Buyurtmangiz #${updatedOrder.id} holati yangilandi!</b>\n\n` +
            `Yangi holat: <b>${newStatusLabel}</b>`,
          { parse_mode: "HTML" }
        );
      } catch (err) {
        console.error(
          `[ERROR] Mijozga (${updatedOrder.customer_telegram_id}) holat xabarini yuborishda xato:`,
          err?.message || err
        );
      }
    }
  });

  // -------------------- ADMIN FSM MESSAGES --------------------

  composer.on("message", async (ctx, next) => {
    const step = ctx.session?.step;
    if (!step || !String(step).startsWith("admin:")) {
      return next();
    }

    if (!isAdmin(ctx)) {
      clearSessionState(ctx);
      return next();
    }

    if (step === ADMIN_STATES.ADD_CAT_NAME) {
      const name = ctx.message.text?.trim();
      if (!name || name.length < 2) {
        await ctx.reply(
          "Kategoriya nomi kamida 2 ta belgidan iborat bo'lishi kerak:"
        );
        return;
      }

      try {
        db.addCategory(name);
      } catch (err) {
        await ctx.reply(`⚠️ ${err.message}\nBoshqa nom kiriting:`);
        return;
      }

      clearSessionState(ctx);
      await ctx.reply(
        `✅ <b>${escapeHtml(name)}</b> kategoriyasi qo'shildi.`,
        { reply_markup: mainMenuKeyboard(config.webappUrl), parse_mode: "HTML" }
      );
      await showAdminCategories(ctx, false);
      return;
    }

    if (step === ADMIN_STATES.ADD_PROD_NAME) {
      const name = ctx.message.text?.trim();
      if (!name || name.length < 2) {
        await ctx.reply("Mahsulot nomi kamida 2 ta belgi bo'lishi kerak:");
        return;
      }
      ctx.session.data.name = name;
      ctx.session.step = ADMIN_STATES.ADD_PROD_PRICE;
      await ctx.reply(
        "3/5. Mahsulot <b>narxini</b> kiriting (so'mda, masalan: <code>150000</code>):",
        { parse_mode: "HTML" }
      );
      return;
    }

    if (step === ADMIN_STATES.ADD_PROD_PRICE) {
      const price = parsePrice(ctx.message.text);
      if (price === null) {
        await ctx.reply("Iltimos, musbat butun son kiriting (masalan: 150000):");
        return;
      }
      ctx.session.data.price = price;
      ctx.session.step = ADMIN_STATES.ADD_PROD_DESC;
      await ctx.reply("4/5. Mahsulot <b>tavsifini</b> kiriting:", {
        parse_mode: "HTML",
      });
      return;
    }

    if (step === ADMIN_STATES.ADD_PROD_DESC) {
      const desc = ctx.message.text?.trim();
      if (!desc || desc.length < 3) {
        await ctx.reply("Tavsif kamida 3 ta belgi bo'lishi kerak:");
        return;
      }
      ctx.session.data.description = desc;
      ctx.session.step = ADMIN_STATES.ADD_PROD_PHOTO;
      await ctx.reply("5/5. Mahsulot <b>rasmini</b> yuboring:", {
        reply_markup: adminSkipPhotoKeyboard(),
        parse_mode: "HTML",
      });
      return;
    }

    if (step === ADMIN_STATES.ADD_PROD_PHOTO) {
      const photos = ctx.message.photo;
      if (!photos || photos.length === 0) {
        await ctx.reply(
          'Iltimos, rasm yuboring yoki "⏭ Rasmsiz saqlash" tugmasini bosing.',
          { reply_markup: adminSkipPhotoKeyboard() }
        );
        return;
      }

      const photoId = photos[photos.length - 1].file_id;
      const d = ctx.session.data;
      const productId = db.addProduct({
        categoryId: Number(d.categoryId),
        name: d.name,
        price: Number(d.price),
        description: d.description,
        photoId,
      });

      clearSessionState(ctx);
      await ctx.reply("✅ Mahsulot muvaffaqiyatli qo'shildi!", {
        reply_markup: mainMenuKeyboard(config.webappUrl),
      });
      await showAdminProductCard(ctx, productId, false);
      return;
    }

    if (step === ADMIN_STATES.EDIT_PROD_VALUE) {
      const { productId, field } = ctx.session.data;
      let value;

      if (field === "photo_id") {
        const photos = ctx.message.photo;
        if (!photos || photos.length === 0) {
          await ctx.reply("Iltimos, rasm yuboring:");
          return;
        }
        value = photos[photos.length - 1].file_id;
      } else if (field === "price") {
        const parsed = parsePrice(ctx.message.text);
        if (parsed === null) {
          await ctx.reply("Iltimos, musbat butun son kiriting:");
          return;
        }
        value = parsed;
      } else {
        const textVal = ctx.message.text?.trim();
        if (!textVal || textVal.length < 2) {
          await ctx.reply("Iltimos, kamida 2 ta belgidan iborat matn kiriting:");
          return;
        }
        value = textVal;
      }

      db.updateProductField(Number(productId), field, value);
      clearSessionState(ctx);
      await ctx.reply("✅ Mahsulot ma'lumotlari yangilandi.", {
        reply_markup: mainMenuKeyboard(config.webappUrl),
      });
      await showAdminProductCard(ctx, Number(productId), false);
    }
  });

  return composer;
}
