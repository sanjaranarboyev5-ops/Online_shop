import { Keyboard } from "grammy";

export const BTN_CATALOG = "🛍 Katalog";
export const BTN_CART = "🛒 Savat";
export const BTN_MY_ORDERS = "📦 Buyurtmalarim";
export const BTN_CONTACT = "☎️ Aloqa";
export const BTN_CANCEL = "❌ Bekor qilish";

export function mainMenuKeyboard(webappUrl = "") {
  const kb = new Keyboard();
  if (webappUrl && webappUrl.startsWith("https://")) {
    kb.webApp("🛍 Do'kon", webappUrl).row();
  }
  return kb
    .text(BTN_CATALOG)
    .text(BTN_CART)
    .row()
    .text(BTN_MY_ORDERS)
    .text(BTN_CONTACT)
    .resized()
    .placeholder("Kerakli bo'limni tanlang...");
}

export function phoneRequestKeyboard() {
  return new Keyboard()
    .requestContact("📱 Telefon raqamni yuborish")
    .row()
    .text(BTN_CANCEL)
    .resized()
    .oneTime()
    .placeholder("Kontaktni yuboring yoki raqam kiriting...");
}

export function cancelKeyboard() {
  return new Keyboard()
    .text(BTN_CANCEL)
    .resized()
    .placeholder("Matn kiriting yoki bekor qiling...");
}
