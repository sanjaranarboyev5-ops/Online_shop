import { Composer } from "grammy";
import {
  BTN_CART,
  cancelKeyboard,
  cartKeyboard,
} from "../keyboards/index.js";
import { ORDER_STATES, clearSessionState } from "../states/index.js";
import { formatCartText, safeEditOrReplace } from "../utils/index.js";

export function createCartHandler(db) {
  const composer = new Composer();

  async function refreshCartMessage(ctx) {
    const cartItems = db.getCartItems(ctx.from.id);
    await safeEditOrReplace(ctx, formatCartText(cartItems), {
      replyMarkup: cartKeyboard(cartItems),
    });
  }

  composer.hears(BTN_CART, async (ctx) => {
    clearSessionState(ctx);
    if (!ctx.from) return;

    const cartItems = db.getCartItems(ctx.from.id);
    await ctx.reply(formatCartText(cartItems), {
      reply_markup: cartKeyboard(cartItems),
      parse_mode: "HTML",
    });
  });

  composer.callbackQuery(/^cart:inc:(\d+)$/, async (ctx) => {
    db.updateCartItemDelta(ctx.from.id, Number(ctx.match[1]), 1);
    await refreshCartMessage(ctx);
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery(/^cart:dec:(\d+)$/, async (ctx) => {
    db.updateCartItemDelta(ctx.from.id, Number(ctx.match[1]), -1);
    await refreshCartMessage(ctx);
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery(/^cart:del:(\d+)$/, async (ctx) => {
    db.removeCartItem(ctx.from.id, Number(ctx.match[1]));
    await refreshCartMessage(ctx);
    await ctx.answerCallbackQuery({ text: "Mahsulot savatdan o'chirildi." });
  });

  composer.callbackQuery("cart:clear", async (ctx) => {
    db.clearCart(ctx.from.id);
    await refreshCartMessage(ctx);
    await ctx.answerCallbackQuery({ text: "🧹 Savat tozalandi." });
  });

  composer.callbackQuery(/^cart:noop:/, async (ctx) => {
    await ctx.answerCallbackQuery();
  });

  composer.callbackQuery("cart:checkout", async (ctx) => {
    const cartItems = db.getCartItems(ctx.from.id);
    if (cartItems.length === 0) {
      await refreshCartMessage(ctx);
      await ctx.answerCallbackQuery({
        text: "Savatingiz bo'sh!",
        show_alert: true,
      });
      return;
    }

    ctx.session.step = ORDER_STATES.WAITING_FOR_NAME;
    ctx.session.data = {};
    await ctx.answerCallbackQuery();
    await ctx.reply(
      "📝 <b>Buyurtma berish</b>\n\nIltimos, ism va familiyangizni kiriting:",
      {
        reply_markup: cancelKeyboard(),
        parse_mode: "HTML",
      }
    );
  });

  return composer;
}
