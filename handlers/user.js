import { Composer, InlineKeyboard } from "grammy";
import {
  BTN_CANCEL,
  BTN_CONTACT,
  BTN_MY_ORDERS,
  mainMenuKeyboard,
} from "../keyboards/index.js";
import { clearSessionState } from "../states/index.js";
import { escapeHtml, formatOrderText } from "../utils/index.js";

export function createUserHandler(db, config) {
  const composer = new Composer();

  composer.command("start", async (ctx) => {
    clearSessionState(ctx);
    const user = ctx.from;
    if (!user) return;

    const fullName = [user.first_name, user.last_name].filter(Boolean).join(" ") || "Foydalanuvchi";
    db.upsertUser(user.id, fullName, user.username || null);

    if (config.webappUrl && config.webappUrl.startsWith("https://")) {
      await ctx.api
        .setChatMenuButton({
          chat_id: ctx.chat.id,
          menu_button: {
            type: "web_app",
            text: "Do'kon",
            web_app: { url: config.webappUrl },
          },
        })
        .catch(() => {});
    }

    const firstName = escapeHtml(user.first_name || "do'st");
    const hasWebApp = Boolean(
      config.webappUrl && config.webappUrl.startsWith("https://")
    );

    await ctx.reply(
      `Assalomu alaykum, <b>${firstName}</b>! 👋\n\n` +
        "Online do'konimizga xush kelibsiz.\n" +
        (hasWebApp
          ? "Pastdagi chap burchakdagi <b>Do'kon</b> tugmasi yoki quyidagi menyu orqali xaridlarni boshlang:"
          : "Quyidagi menyudan kerakli bo'limni tanlang:"),
      {
        reply_markup: mainMenuKeyboard(config.webappUrl),
        parse_mode: "HTML",
      }
    );

    if (hasWebApp) {
      await ctx.reply("🛍 Do'konni sayt ko'rinishida ochish:", {
        reply_markup: new InlineKeyboard().webApp("Do'kon", config.webappUrl),
      });
    }
  });

  composer.hears(BTN_CANCEL, async (ctx) => {
    const hadState = Boolean(ctx.session.step);
    clearSessionState(ctx);
    await ctx.reply(
      hadState ? "Amal bekor qilindi." : "Asosiy menyu:",
      { reply_markup: mainMenuKeyboard(config.webappUrl) }
    );
  });

  composer.hears(BTN_MY_ORDERS, async (ctx) => {
    clearSessionState(ctx);
    if (!ctx.from) return;

    const orders = db.getUserOrders(ctx.from.id);
    if (orders.length === 0) {
      await ctx.reply(
        "📦 Sizda hozircha buyurtmalar yo'q.\n\n" +
          "Katalogdan mahsulot tanlab buyurtma berishingiz mumkin.",
        { reply_markup: mainMenuKeyboard() }
      );
      return;
    }

    const chunks = orders.slice(0, 10).map((o) => formatOrderText(o, false));
    const separator = `\n\n${"—".repeat(20)}\n\n`;
    const fullText = `📦 <b>Oxirgi buyurtmalaringiz:</b>\n\n${chunks.join(separator)}`;

    if (fullText.length > 4000) {
      for (const order of orders.slice(0, 5)) {
        await ctx.reply(formatOrderText(order, false), { parse_mode: "HTML" });
      }
      return;
    }

    await ctx.reply(fullText, { parse_mode: "HTML" });
  });

  composer.hears(BTN_CONTACT, async (ctx) => {
    clearSessionState(ctx);
    await ctx.reply(
      `☎️ <b>${escapeHtml(config.shopName)} — Aloqa ma'lumotlari</b>\n\n` +
        `📞 Telefon: ${escapeHtml(config.shopPhone)}\n` +
        `📍 Manzil: ${escapeHtml(config.shopAddress)}\n` +
        `🕒 Ish vaqti: ${escapeHtml(config.shopWorkHours)}\n` +
        `💬 Telegram: ${escapeHtml(config.shopTelegram)}`,
      {
        reply_markup: mainMenuKeyboard(),
        parse_mode: "HTML",
      }
    );
  });

  return composer;
}
