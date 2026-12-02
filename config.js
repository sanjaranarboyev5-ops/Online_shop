import dotenv from "dotenv";

dotenv.config();

function parseAdminIds(raw) {
  const ids = raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const num = Number(part);
      if (!Number.isInteger(num) || num <= 0) {
        throw new Error(`ADMIN_ID noto'g'ri formatda: ${JSON.stringify(part)}`);
      }
      return num;
    });

  if (ids.length === 0) {
    throw new Error("Kamida bitta ADMIN_ID .env faylda ko'rsatilishi shart.");
  }
  return ids;
}

export function loadConfig() {
  const botToken = (process.env.BOT_TOKEN || "").trim();
  if (!botToken) {
    throw new Error("BOT_TOKEN .env faylda topilmadi.");
  }

  const adminIds = parseAdminIds(process.env.ADMIN_ID || "");
  const port = Number(process.env.PORT || 3000);
  const autoExternalUrl =
    process.env.WEBAPP_URL ||
    process.env.RENDER_EXTERNAL_URL ||
    (process.env.KOYEB_PUBLIC_DOMAIN
      ? `https://${process.env.KOYEB_PUBLIC_DOMAIN}`
      : "");

  return {
    botToken,
    adminIds,
    dbPath: (process.env.DB_PATH || "shop.db").trim() || "shop.db",
    port: Number.isInteger(port) && port > 0 ? port : 3000,
    webappUrl: autoExternalUrl.trim().replace(/\/+$/, ""),
    shopName: (process.env.SHOP_NAME || "Online Do'kon").trim(),
    shopPhone: (process.env.SHOP_PHONE || "+998 90 123 45 67").trim(),
    shopAddress: (process.env.SHOP_ADDRESS || "Toshkent sh.").trim(),
    shopWorkHours: (process.env.SHOP_WORK_HOURS || "09:00 - 21:00").trim(),
    shopTelegram: (process.env.SHOP_TELEGRAM || "@admin").trim(),
  };
}
