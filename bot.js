import { spawn } from "node:child_process";
import fs from "node:fs";
import { bin, install } from "cloudflared";
import { Bot, session } from "grammy";
import { loadConfig } from "./config.js";
import { Database } from "./database/index.js";
import { registerAllHandlers } from "./handlers/index.js";
import { startWebServer } from "./server.js";
import { createInitialSession } from "./states/index.js";

function logInfo(message) {
  console.log(`${new Date().toISOString()} | INFO  | ${message}`);
}

function logError(message, err) {
  console.error(`${new Date().toISOString()} | ERROR | ${message}`, err);
}

process.on("unhandledRejection", (reason) => {
  logError("Ushlanmagan Promise xatosi (unhandledRejection):", reason);
});

process.on("uncaughtException", (err) => {
  logError("Ushlanmagan xato (uncaughtException):", err);
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForTunnelReady(url, timeoutMs = 30000) {
  // Routerning DNS keshi NXDOMAIN saqlab qolmasligi uchun avval qisqa kutamiz
  await sleep(8000);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(`${url}/health`);
      if (resp.ok) {
        return true;
      }
    } catch {
      // DNS yoki tunnel ulanishi hali tarqalmoqda
    }
    await sleep(2000);
  }
  return false;
}

async function startAutoTunnel(port) {
  if (!fs.existsSync(bin)) {
    logInfo("Cloudflare tunnel dasturi yuklanmoqda...");
    await install(bin);
  }

  const child = spawn(bin, ["tunnel", "--url", `http://127.0.0.1:${port}`], {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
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

    const handleChunk = (chunk) => {
      const text = chunk.toString();
      const urlMatch = text.match(/https:\/\/([a-z0-9-]+)\.trycloudflare\.com/);
      if (urlMatch && !publicUrl) {
        publicUrl = urlMatch[0];
        maybeDone();
      }
      if (/Registered tunnel connection/i.test(text)) {
        isConnected = true;
        maybeDone();
      }
    };

    child.stdout?.on("data", handleChunk);
    child.stderr?.on("data", handleChunk);
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("exit", (code) => {
      if (!publicUrl || !isConnected) {
        clearTimeout(timer);
        reject(new Error(`Tunnel kutilmaganda yopildi (kod: ${code})`));
      } else {
        console.warn(`[WARN] Tunnel jarayoni yopildi (kod: ${code})`);
      }
    });
  });

  return {
    tunnel: {
      stop: () => {
        try {
          child.kill("SIGINT");
        } catch {
          // ignore
        }
      },
    },
    url,
  };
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
      const ready = await waitForTunnelReady(url);
      if (!ready) {
        console.warn("[WARN] Tunnel DNS hali tayyor bo'lmadi, lekin ulanish davom etmoqda.");
      }
    } catch (err) {
      console.warn(
        "[WARN] Avtomatik HTTPS tunnel ochib bo'lmadi:",
        err?.message || err
      );
      logInfo(`Saytni brauzerda ko'rish: http://localhost:${config.port}`);
    }
  }

  registerAllHandlers(bot, db, config);

  if (config.webappUrl && config.webappUrl.startsWith("https://")) {
    const menuButton = {
      type: "web_app",
      text: "Do'kon",
      web_app: { url: config.webappUrl },
    };
    try {
      await bot.api.setChatMenuButton({ menu_button: menuButton });
      const userIds = new Set([
        ...db.getAllRealTelegramIds(),
        ...config.adminIds,
      ]);
      for (const chatId of userIds) {
        await bot.api
          .setChatMenuButton({ chat_id: chatId, menu_button: menuButton })
          .catch(() => {});
      }
      logInfo(`Telegram "Do'kon" menyu tugmasi ulandi: ${config.webappUrl}`);
    } catch (err) {
      console.warn("[WARN] Menu tugmasini sozlashda xato:", err?.message || err);
    }
  }

  let isShuttingDown = false;
  const shutdown = async (signal) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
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

  while (!isShuttingDown) {
    try {
      logInfo("Bot polling rejimida ishga tushmoqda...");
      await bot.api.deleteWebhook({ drop_pending_updates: true });
      await bot.start({
        onStart: (botInfo) => {
          logInfo(`Bot muvaffaqiyatli ishga tushdi: @${botInfo.username}`);
        },
      });
    } catch (err) {
      if (isShuttingDown) break;
      const errMsg = String(err?.description || err?.message || err);
      if (errMsg.includes("409")) {
        logError(
          "Polling xatosi (409 Conflict): Bot bir vaqtda boshqa joyda ham ishlayapti! Boshqa nusxani to'xtating.",
          err
        );
      } else {
        logError("Polling xatoligi yuz berdi. 5 soniyadan so'ng qayta uriniladi:", err);
      }
      await sleep(5000);
    }
  }
}

main().catch((err) => {
  console.error(`${new Date().toISOString()} | FATAL |`, err);
  process.exit(1);
});
