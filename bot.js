import fs from "node:fs";
import { bin, install, Tunnel } from "cloudflared";
import { Bot, session } from "grammy";
import { loadConfig } from "./config.js";
import { Database } from "./database/index.js";
import { registerAllHandlers } from "./handlers/index.js";
import { startWebServer } from "./server.js";
import { createInitialSession } from "./states/index.js";

function logInfo(message) {
  console.log(`${new Date().toISOString()} | INFO  | ${message}`);
}

async function startAutoTunnel(port) {
  if (!fs.existsSync(bin)) {
    logInfo("Cloudflare tunnel dasturi yuklanmoqda...");
    await install(bin);
  }

  const tunnel = Tunnel.quick(`http://127.0.0.1:${port}`);
  tunnel.on("error", (err) => {
    console.warn("[WARN] Tunnel xatoligi:", err?.message || err);
  });

  const url = await new Promise((resolve, reject) => {
    let publicUrl = null;
    let isConnected = false;

    const timer = setTimeout(() => {
      if (publicUrl) {
        resolve(publicUrl);
      } else {
        reject(new Error("Tunnel URL olish vaqti tugadi."));
      }
    }, 25000);

    const maybeDone = () => {
      if (publicUrl && isConnected) {
        clearTimeout(timer);
        resolve(publicUrl);
      }
    };

    tunnel.once("url", (u) => {
      publicUrl = u;
      maybeDone();
    });

    tunnel.once("connected", () => {
      isConnected = true;
      maybeDone();
    });

    tunnel.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Tunnel kutilmaganda yopildi (kod: ${code})`));
    });
  });

  return { tunnel, url };
}

async function main() {
  const config = loadConfig();
  const db = new Database(config.dbPath);
  db.connect();
  logInfo(`Ma'lumotlar bazasiga ulanildi: ${config.dbPath}`);

  if (db.seedSampleDataIfEmpty()) {
    logInfo("Boshlang'ich kategoriya va mahsulotlar bazaga qo'shildi.");
  }

  const bot = new Bot(config.botToken);
  bot.use(session({ initial: createInitialSession }));

  const webServer = await startWebServer({ bot, db, config });

  let activeTunnel = null;
  if (!config.webappUrl || !config.webappUrl.startsWith("https://")) {
    try {
      const { tunnel, url } = await startAutoTunnel(config.port);
      activeTunnel = tunnel;
      config.webappUrl = url;
      logInfo(`Avtomatik HTTPS tunnel ochildi: ${url}`);
    } catch (err) {
      console.warn(
        "[WARN] Avtomatik HTTPS tunnel ochib bo'lmadi:",
        err?.message || err
      );
      logInfo(
        `Saytni brauzerda ko'rish: http://localhost:${config.port}`
      );
    }
  }

  registerAllHandlers(bot, db, config);

  if (config.webappUrl && config.webappUrl.startsWith("https://")) {
    try {
      await bot.api.setChatMenuButton({
        menu_button: {
          type: "web_app",
          text: "Do'kon",
          web_app: { url: config.webappUrl },
        },
      });
      logInfo(`Telegram "Do'kon" menyu tugmasi ulandi: ${config.webappUrl}`);
    } catch (err) {
      console.warn("[WARN] Menu tugmasini sozlashda xato:", err?.message || err);
    }
  }

  const shutdown = async (signal) => {
    logInfo(`${signal} qabul qilindi. Bot to'xtatilmoqda...`);
    await bot.stop();
    if (activeTunnel) {
      activeTunnel.stop();
    }
    await new Promise((resolve) => webServer.close(resolve));
    db.close();
    process.exit(0);
  };

  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));

  logInfo("Bot ishga tushmoqda...");
  await bot.api.deleteWebhook({ drop_pending_updates: true });
  await bot.start({
    onStart: (botInfo) => {
      logInfo(`Bot muvaffaqiyatli ishga tushdi: @${botInfo.username}`);
    },
  });
}

main().catch((err) => {
  console.error(`${new Date().toISOString()} | FATAL |`, err);
  process.exit(1);
});
