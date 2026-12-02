# 🛍 Telegram Online Do'kon Boti + Sayt (Telegram Mini App)

**Node.js (v24+)**, **grammY** va **SQLite (`node:sqlite`)** asosida yozilgan online do'kon boti hamda **sayt ko'rinishidagi Telegram Mini App**.

## ✨ Imkoniyatlar

### 🌐 Sayt / Telegram Mini App (`webapp/`):
- **Kategoriyalar paneli** (gorizontal filtr + `Hammasi`, mahsulotlar soni bilan)
- **Qidiruv** va 2–3 ustunli zamonaviy mahsulotlar vitrinasi
- **Mahsulot kartasi** (rasm, tavsif, `➖ | son | ➕` va savatga qo'shish)
- **Savat va buyurtma**: mahsulot qo'shish/ayirish/tozalash, telefon raqam va manzil kiritish, naqd to'lov bilan buyurtma berish
- **Buyurtmalarim** va adminlar uchun **Admin boshqaruvi**

### 🤖 Telegram Bot funksiyalari:
- `/start` — asosiy menyu (`🛍 Katalog`, `🛒 Savat`, `📦 Buyurtmalarim`, `☎️ Aloqa` va HTTPS bo'lsa `🌐 Sayt ko'rinishida ochish`)
- Inline katalog, mahsulot kartasi, savat va buyurtma berish (FSM)
- `/admin` — kategoriya va mahsulot qo'shish/tahrirlash/o'chirish, buyurtma holatini boshqarish (`Yangi → Tasdiqlandi → Yetkazildi / Bekor qilindi`)

## 🚀 Ishga tushirish

1. **Kutubxonalarni o'rnating:**
   ```bash
   npm install
   ```

2. **`.env` faylini sozlang:**
   - `BOT_TOKEN` — bot tokeni
   - `ADMIN_ID` — Telegram ID raqamingiz (`@userinfobot` dan oling)
   - `PORT=3000` — sayt porti

3. **Bot va saytni ishga tushiring:**
   ```bash
   npm start
   ```
   - `npm start` ishga tushganda avtomatik ravishda **Cloudflare HTTPS tunnel** ochiladi va Telegramdagi **`Do'kon`** tugmasiga (xabar yozish maydoni yoniga) ulanadi.
   - Agar o'zingizning doimiy HTTPS domeningiz bo'lsa, uni `.env` faylidagi `WEBAPP_URL=` qatoriga yozishingiz mumkin.
   - Mahalliy brauzerda ko'rish uchun: `http://localhost:3000`.
