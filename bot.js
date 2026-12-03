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

async function waitForTunnelReady(url, initialDelayMs = 2000, timeoutMs = 25000) {
  if (initialDelayMs > 0) {
    await sleep(initialDelayMs);
  }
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

async function syncMenuButton(bot, db, config) {
  if (!config.webappUrl || !config.webappUrl.startsWith("https://")) {
    return;
  }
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

async function startServeoTunnel(port, onUnexpectedExit) {
  const child = spawn(
    "ssh",
    [
      "-o",
      "StrictHostKeyChecking=no",
      "-o",
      "ServerAliveInterval=30",
      "-o",
      "ServerAliveCountMax=3",
      "-o",
      "ExitOnForwardFailure=yes",
      "-R",
      `80:127.0.0.1:${port}`,
      "serveo.net",
    ],
    {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    }
  );

  let manuallyStopped = false;
  let readyResolved = false;

  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore
      }
      reject(new Error("Serveo tunnel javob bermadi."));
    }, 15000);

    const handleChunk = (chunk) => {
      const text = chunk.toString();
      const match = text.match(
        /https:\/\/[a-z0-9.-]+\.(serveo\.net|serveousercontent\.com)/i
      );
      if (match && !readyResolved) {
        readyResolved = true;
        clearTimeout(timer);
        resolve(match[0]);
      }
    };

    child.stdout?.on("data", handleChunk);
    child.stderr?.on("data", handleChunk);
    child.on("error", (err) => {
      clearTimeout(timer);
      if (!readyResolved) {
        reject(err);
      } else if (!manuallyStopped) {
        onUnexpectedExit?.();
      }
    });
    child.on("exit", (code) => {
      if (!readyResolved) {
        clearTimeout(timer);
        reject(new Error(`Serveo tunnel yopildi (kod: ${code})`));
      } else if (!manuallyStopped) {
        console.warn(`[WARN] Serveo tunnel yopildi (kod: ${code}). Qayta ulanilmoqda...`);
        onUnexpectedExit?.();
      }
    });
  });

  return {
    tunnel: {
      stop: () => {
        manuallyStopped = true;
        try {
          child.kill();
        } catch {
          // ignore
        }
      },
    },
    url,
    initialDelayMs: 1000,
  };
}

async function startCloudflareTunnel(port, onUnexpectedExit) {
  if (!fs.existsSync(bin)) {
    logInfo("Cloudflare tunnel dasturi yuklanmoqda...");
    await install(bin);
  }

  const child = spawn(bin, ["tunnel", "--url", `http://127.0.0.1:${port}`], {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  let manuallyStopped = false;
  let readyResolved = false;

  const url = await new Promise((resolve, reject) => {
    let publicUrl = null;
    let isConnected = false;

    const timer = setTimeout(() => {
      if (publicUrl) {
        readyResolved = true;
        resolve(publicUrl);
      } else {
        try {
          child.kill("SIGINT");
        } catch {
          // ignore
        }
        reject(new Error("Cloudflare tunnel URL olish vaqti tugadi."));
      }
    }, 20000);

    const maybeDone = () => {
      if (publicUrl && isConnected) {
        clearTimeout(timer);
        readyResolved = true;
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
      if (!readyResolved) {
        reject(err);
      } else if (!manuallyStopped) {
        onUnexpectedExit?.();
      }
    });
    child.on("exit", (code) => {
      if (!readyResolved) {
        clearTimeout(timer);
        reject(new Error(`Cloudflare tunnel yopildi (kod: ${code})`));
      } else if (!manuallyStopped) {
        console.warn(`[WARN] Cloudflare tunnel yopildi (kod: ${code}). Qayta ulanilmoqda...`);
        onUnexpectedExit?.();
      }
    });
  });

  return {
    tunnel: {
      stop: () => {
        manuallyStopped = true;
        try {
          child.kill("SIGINT");
        } catch {
          // ignore
        }
      },
    },
    url,
    initialDelayMs: 8000,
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
  registerAllHandlers(bot, db, config);

  const hasFixedExternalUrl = Boolean(
    config.webappUrl && config.webappUrl.startsWith("https://")
  );
  let activeTunnel = null;
  let isShuttingDown = false;
  let reconnectingTunnel = false;

  async function ensureTunnelLoop() {
    if (hasFixedExternalUrl || isShuttingDown || reconnectingTunnel) {
      return;
    }
    reconnectingTunnel = true;
    try {
      const providers = [
        { name: "Serveo", start: startServeoTunnel },
        { name: "Cloudflare", start: startCloudflareTunnel },
      ];

      while (!isShuttingDown) {
        for (const provider of providers) {
          if (isShuttingDown) break;
          if (activeTunnel) {
            activeTunnel.stop();
            activeTunnel = null;
          }
          try {
            const { tunnel, url, initialDelayMs } = await provider.start(
              config.port,
              () => {
                if (!isShuttingDown) {
                  setTimeout(() => {
                    ensureTunnelLoop();
                  }, 2000);
                }
              }
            );
            activeTunnel = tunnel;
            logInfo(`Avtomatik HTTPS tunnel ochildi (${provider.name}): ${url}`);
            const ready = await waitForTunnelReady(url, initialDelayMs);
            if (ready) {
              config.webappUrl = url;
              await syncMenuButton(bot, db, config);
              return;
            }
            console.warn(
              `[WARN] ${provider.name} tunnel DNS ishlamadi (${url}). Keyingi usul sinab ko'rilmoqda...`
            );
            tunnel.stop();
            activeTunnel = null;
          } catch (err) {
            console.warn(
              `[WARN] ${provider.name} tunnel ochib bo'lmadi:`,
              err?.message || err
            );
          }
        }
        await sleep(5000);
      }
    } finally {
      reconnectingTunnel = false;
    }
  }

  if (hasFixedExternalUrl) {
    await syncMenuButton(bot, db, config);
  } else {
    // Bot polling darhol ishga tushishi uchun tunnelni kutish bilan parallel boshlaymiz
    await Promise.race([ensureTunnelLoop(), sleep(8000)]);
  }

  // Tunnel uzilib qolmaganligini har 90 soniyada tekshirish
  const tunnelWatchdog = !hasFixedExternalUrl
    ? setInterval(async () => {
        if (isShuttingDown || reconnectingTunnel || !config.webappUrl) return;
        try {
          const resp = await fetch(`${config.webappUrl}/health`);
          if (resp.ok) return;
        } catch {
          // tunnel uzilgan
        }
        console.warn("[WARN] Tunnel /health javob bermadi, qayta ulanilmoqda...");
        ensureTunnelLoop();
      }, 90000)
    : null;

  const shutdown = async (signal) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    if (tunnelWatchdog) clearInterval(tunnelWatchdog);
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
        logError(
          "Polling xatoligi yuz berdi. 5 soniyadan so'ng qayta uriniladi:",
          err
        );
      }
      await sleep(5000);
    }
  }
}

main().catch((err) => {
  console.error(`${new Date().toISOString()} | FATAL |`, err);
  process.exit(1);
});
