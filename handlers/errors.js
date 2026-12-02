export async function globalErrorHandler(err) {
  const ctx = err.ctx;
  console.error(
    `[ERROR] Update ${ctx?.update?.update_id ?? "unknown"} da xatolik:`,
    err.error
  );

  try {
    if (ctx?.callbackQuery) {
      await ctx.answerCallbackQuery({
        text: "⚠️ Xatolik yuz berdi. Qaytadan urinib ko'ring.",
        show_alert: true,
      });
    } else if (ctx?.chat) {
      await ctx.reply(
        "⚠️ Kutilmagan xatolik yuz berdi. Iltimos, /start ni bosing yoki keyinroq urinib ko'ring."
      );
    }
  } catch (notifyErr) {
    console.warn(
      "[WARN] Foydalanuvchiga xatolik haqida xabar yuborib bo'lmadi:",
      notifyErr?.message || notifyErr
    );
  }
}
