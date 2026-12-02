import { Composer } from "grammy";
import {
  adminOrderStatusKeyboard,
  cancelKeyboard,
  mainMenuKeyboard,
  phoneRequestKeyboard,
} from "../keyboards/index.js";
import { ORDER_STATES, clearSessionState } from "../states/index.js";
import { formatOrderText } from "../utils/index.js";

export function createOrderHandler(db, config) {
  const composer = new Composer();

  composer.on("message", async (ctx, next) => {
    const step = ctx.session?.step;
    if (
      step !== ORDER_STATES.WAITING_FOR_NAME &&
      step !== ORDER_STATES.WAITING_FOR_PHONE &&
      step !== ORDER_STATES.WAITING_FOR_ADDRESS
    ) {
      return next();
    }

    if (step === ORDER_STATES.WAITING_FOR_NAME) {
      const name = ctx.message.text?.trim();
      if (!name || name.length < 2) {
        await ctx.reply(
          "Iltimos, ismingizni to'g'ri matn ko'rinishida kiriting (kamida 2 ta belgi):"
        );
        return;
      }

      ctx.session.data.customerName = name;
      ctx.session.step = ORDER_STATES.WAITING_FOR_PHONE;
      await ctx.reply(
        "📞 Telefon raqamingizni yuboring:\n" +
          'Pastdagi <b>"📱 Telefon raqamni yuborish"</b> tugmasini bosing yoki raqamni yozing.',
        {
          reply_markup: phoneRequestKeyboard(),
          parse_mode: "HTML",
        }
      );
      return;
    }

    if (step === ORDER_STATES.WAITING_FOR_PHONE) {
      let phone = null;
      if (ctx.message.contact?.phone_number) {
        phone = ctx.message.contact.phone_number;
        if (!phone.startsWith("+")) phone = `+${phone}`;
      } else if (ctx.message.text) {
        const raw = ctx.message.text.trim();
        const digits = raw.replace(/\D/g, "");
        if (digits.length < 9) {
          await ctx.reply(
            "Telefon raqam noto'g'ri ko'rinadi. To'liq raqam kiriting (masalan: +998901234567) yoki tugma orqali yuboring:",
            { reply_markup: phoneRequestKeyboard() }
          );
          return;
        }
        phone = raw;
      } else {
        await ctx.reply(
          "Iltimos, telefon raqamingizni tugma orqali yuboring yoki matn shaklida kiriting:",
          { reply_markup: phoneRequestKeyboard() }
        );
        return;
      }

      ctx.session.data.phone = phone;
      ctx.session.step = ORDER_STATES.WAITING_FOR_ADDRESS;
      await ctx.reply(
        "📍 Yetkazib berish manzilini kiriting\n" +
          "(masalan: Toshkent sh., Chilonzor tumani, 5-kvartal, 12-uy):",
        { reply_markup: cancelKeyboard() }
      );
      return;
    }

    if (step === ORDER_STATES.WAITING_FOR_ADDRESS) {
      const address = ctx.message.text?.trim();
      if (!address || address.length < 4) {
        await ctx.reply(
          "Iltimos, yetkazib berish manzilini batafsilroq matn ko'rinishida kiriting:"
        );
        return;
      }

      const user = ctx.from;
      const fullName =
        [user.first_name, user.last_name].filter(Boolean).join(" ") || "Foydalanuvchi";
      db.upsertUser(user.id, fullName, user.username || null);

      const customerName = ctx.session.data.customerName || fullName;
      const phone = ctx.session.data.phone || "";

      let order;
      try {
        order = db.createOrderFromCart({
          telegramId: user.id,
          customerName,
          phone,
          address,
        });
      } catch (err) {
        clearSessionState(ctx);
        await ctx.reply(`❌ Buyurtma yaratib bo'lmadi: ${err.message}`, {
          reply_markup: mainMenuKeyboard(config.webappUrl),
        });
        return;
      }

      clearSessionState(ctx);
      await ctx.reply(
        `✅ <b>Buyurtmangiz qabul qilindi!</b>\n\n` +
          `${formatOrderText(order, true)}\n\n` +
          "Tez orada operatorimiz siz bilan bog'lanadi.",
        {
          reply_markup: mainMenuKeyboard(config.webappUrl),
          parse_mode: "HTML",
        }
      );

      const adminText = `🔔 <b>Yangi buyurtma keldi!</b>\n\n${formatOrderText(order, true)}`;
      const adminMarkup = adminOrderStatusKeyboard(order.id, order.status);

      for (const adminId of config.adminIds) {
        try {
          await ctx.api.sendMessage(adminId, adminText, {
            reply_markup: adminMarkup,
            parse_mode: "HTML",
          });
        } catch (err) {
          console.error(
            `[ERROR] Adminga (${adminId}) yangi buyurtma xabarini yuborishda xato:`,
            err?.message || err
          );
        }
      }
    }
  });

  return composer;
}
