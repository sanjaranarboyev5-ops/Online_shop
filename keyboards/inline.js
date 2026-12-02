import { InlineKeyboard } from "grammy";

export function formatShortPrice(amount) {
  return String(Math.trunc(Number(amount))).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

// -------------------- CLIENT KEYBOARDS --------------------

export function categoriesKeyboard(categories, webappUrl = "") {
  const kb = new InlineKeyboard();
  if (webappUrl && webappUrl.startsWith("https://")) {
    kb.webApp("🛍 Do'kon", webappUrl).row();
  }
  categories.forEach((cat, idx) => {
    kb.text(`📁 ${cat.name} (${cat.product_count})`, `cat:${cat.id}`);
    if (idx % 2 === 1) kb.row();
  });
  return kb;
}

export function productsKeyboard(products) {
  const kb = new InlineKeyboard();
  for (const prod of products) {
    kb.text(
      `📦 ${prod.name} — ${formatShortPrice(prod.price)} so'm`,
      `prod:view:${prod.id}:1`
    ).row();
  }
  kb.text("⬅️ Kategoriyalarga qaytish", "catnav:categories");
  return kb;
}

export function productCardKeyboard(productId, categoryId, qty) {
  const decQty = Math.max(1, qty - 1);
  const incQty = Math.min(999, qty + 1);
  return new InlineKeyboard()
    .text("➖", `prod:qty:${productId}:${decQty}`)
    .text(`${qty} dona`, `prod:noop:${productId}:${qty}`)
    .text("➕", `prod:qty:${productId}:${incQty}`)
    .row()
    .text("🛒 Savatga qo'shish", `prod:add:${productId}:${qty}`)
    .row()
    .text("⬅️ Orqaga", `cat:${categoryId}`)
    .text("🛒 Savat", "catnav:cart");
}

export function cartKeyboard(cartItems) {
  const kb = new InlineKeyboard();
  if (cartItems.length === 0) {
    return kb.text("🛍 Katalogga o'tish", "catnav:categories");
  }

  cartItems.forEach((item, idx) => {
    const shortName =
      item.name.length <= 14 ? item.name : `${item.name.slice(0, 13)}…`;
    const pid = item.product_id;
    kb.text("➖", `cart:dec:${pid}`)
      .text(`${idx + 1}. ${shortName} (${item.quantity})`, `cart:noop:${pid}`)
      .text("➕", `cart:inc:${pid}`)
      .text("❌", `cart:del:${pid}`)
      .row();
  });

  kb.text("🧹 Savatni tozalash", "cart:clear")
    .text("✅ Buyurtma berish", "cart:checkout")
    .row()
    .text("🛍 Katalogga o'tish", "catnav:categories");

  return kb;
}

// -------------------- ADMIN KEYBOARDS --------------------

export function adminMainKeyboard() {
  return new InlineKeyboard()
    .text("📂 Kategoriyalar", "adm:categories")
    .text("📦 Mahsulotlar", "adm:products")
    .row()
    .text("🧾 Buyurtmalar", "adm:orders")
    .row()
    .text("✖️ Yopish", "adm:close");
}

export function adminCategoriesKeyboard(categories) {
  const kb = new InlineKeyboard().text("➕ Kategoriya qo'shish", "adm:add_cat").row();
  for (const cat of categories) {
    kb.text(`🗑 ${cat.name} (${cat.product_count})`, `admcat:del:${cat.id}`).row();
  }
  kb.text("⬅️ Admin menyu", "adm:home");
  return kb;
}

export function adminConfirmDeleteCategoryKeyboard(categoryId) {
  return new InlineKeyboard()
    .text("✅ Ha, o'chirish", `admcat:confirm_del:${categoryId}`)
    .text("❌ Yo'q, orqaga", "adm:categories");
}

export function adminProductsMenuKeyboard(categories) {
  const kb = new InlineKeyboard().text("➕ Mahsulot qo'shish", "adm:add_prod").row();
  for (const cat of categories) {
    kb.text(
      `📂 ${cat.name} (${cat.product_count})`,
      `admcat:browse_prods:${cat.id}`
    ).row();
  }
  kb.text("⬅️ Admin menyu", "adm:home");
  return kb;
}

export function adminPickCategoryKeyboard(
  categories,
  action,
  productId = 0,
  backData = null
) {
  const kb = new InlineKeyboard();
  categories.forEach((cat, idx) => {
    const data =
      productId > 0
        ? `admcat:${action}:${cat.id}:${productId}`
        : `admcat:${action}:${cat.id}`;
    kb.text(`📁 ${cat.name}`, data);
    if (idx % 2 === 1) kb.row();
  });
  if (categories.length % 2 === 1) kb.row();
  if (backData) {
    kb.text("⬅️ Orqaga", backData);
  }
  return kb;
}

export function adminCategoryProductsKeyboard(products) {
  const kb = new InlineKeyboard();
  for (const prod of products) {
    kb.text(
      `✏️ ${prod.name} — ${formatShortPrice(prod.price)} so'm`,
      `admprod:view:${prod.id}`
    ).row();
  }
  kb.text("⬅️ Orqaga", "adm:products");
  return kb;
}

export function adminProductDetailKeyboard(productId, categoryId) {
  return new InlineKeyboard()
    .text("✏️ Nomi", `admprod:edit_name:${productId}`)
    .text("💰 Narxi", `admprod:edit_price:${productId}`)
    .row()
    .text("📝 Tavsifi", `admprod:edit_desc:${productId}`)
    .text("🖼 Rasmi", `admprod:edit_photo:${productId}`)
    .row()
    .text("📂 Kategoriyasi", `admprod:edit_cat:${productId}`)
    .text("🗑 O'chirish", `admprod:del:${productId}`)
    .row()
    .text("⬅️ Orqaga", `admcat:browse_prods:${categoryId}`);
}

export function adminConfirmDeleteProductKeyboard(productId) {
  return new InlineKeyboard()
    .text("✅ Ha, o'chirish", `admprod:confirm_del:${productId}`)
    .text("❌ Yo'q, orqaga", `admprod:view:${productId}`);
}

export function adminSkipPhotoKeyboard() {
  return new InlineKeyboard().text("⏭ Rasmsiz saqlash", "admprod:skip_photo");
}

export function adminOrdersListKeyboard(orders, statusEmojiMap) {
  const kb = new InlineKeyboard()
    .text("Hammasi", "admord:filter:all")
    .text("🆕 Yangi", "admord:filter:new")
    .text("✅ Tasdiqlangan", "admord:filter:confirmed")
    .row()
    .text("🚚 Yetkazilgan", "admord:filter:delivered")
    .text("❌ Bekor qilingan", "admord:filter:canceled")
    .row();

  for (const order of orders) {
    const emoji = statusEmojiMap[order.status] || "📦";
    kb.text(
      `${emoji} #${order.id} — ${order.customer_name}`,
      `admord:view:${order.id}`
    ).row();
  }

  kb.text("⬅️ Admin menyu", "adm:home");
  return kb;
}

export function adminOrderStatusKeyboard(
  orderId,
  currentStatus,
  showBack = false
) {
  const kb = new InlineKeyboard();
  if (currentStatus === "new") {
    kb.text("✅ Tasdiqlash", `admord:status:${orderId}:confirmed`)
      .text("❌ Bekor qilish", `admord:status:${orderId}:canceled`);
    if (showBack) kb.row();
  } else if (currentStatus === "confirmed") {
    kb.text("🚚 Yetkazildi", `admord:status:${orderId}:delivered`)
      .text("❌ Bekor qilish", `admord:status:${orderId}:canceled`);
    if (showBack) kb.row();
  }

  if (showBack) {
    kb.text("⬅️ Buyurtmalar ro'yxati", "adm:orders");
  }
  return kb;
}
