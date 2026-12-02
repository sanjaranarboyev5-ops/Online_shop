const tg = window.Telegram?.WebApp || null;
if (tg) {
  tg.ready();
  tg.expand();
  try {
    tg.setHeaderColor?.("#17212b");
    tg.setBackgroundColor?.("#17212b");
  } catch {
    // ignore older Telegram clients
  }
}

const state = {
  shop: null,
  user: null,
  categories: [],
  products: [],
  cartItems: [],
  orders: [],
  activeTab: "shop",
  activeCategoryId: "all",
  searchQuery: "",
  modalProduct: null,
  modalQty: 1,
};

const STATUS_LABELS = {
  new: "🆕 Yangi",
  confirmed: "✅ Tasdiqlandi",
  delivered: "🚚 Yetkazildi",
  canceled: "❌ Bekor qilindi",
};

const CATEGORY_ICONS = [
  ["elektron", "📱"],
  ["smartfon", "📱"],
  ["telefon", "📱"],
  ["noutbuk", "💻"],
  ["kiyim", "👕"],
  ["sport", "🏋️"],
  ["soat", "⌚️"],
  ["aksessuar", "🎧"],
  ["uy", "🏠"],
];

function getCategoryLabel(name) {
  const raw = String(name || "").trim();
  const hasLeadingEmoji = /^[\p{Emoji}\u2600-\u27BF]/u.test(raw);
  if (hasLeadingEmoji) return raw;
  const lower = raw.toLowerCase();
  const match = CATEGORY_ICONS.find(([key]) => lower.includes(key));
  return `${match ? match[1] : "📦"} ${raw}`;
}

function formatPrice(amount) {
  return (
    String(Math.trunc(Number(amount || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, " ") +
    " so'm"
  );
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = String(text ?? "");
  return div.innerHTML;
}

function haptic(type = "light") {
  try {
    tg?.HapticFeedback?.impactOccurred?.(type);
  } catch {
    // ignore outside Telegram
  }
}

let toastTimer = null;
function showToast(message) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 2300);
}

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (tg?.initData) {
    headers["X-Telegram-Init-Data"] = tg.initData;
  }
  if (options.body && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const resp = await fetch(path, { ...options, headers });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.error || "So'rovda xatolik yuz berdi.");
  }
  return data;
}

function getCartItemByProductId(productId) {
  return state.cartItems.find((item) => item.product_id === productId) || null;
}

function setActiveTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll(".view").forEach((el) => el.classList.remove("active"));
  document.getElementById(`view-${tab}`)?.classList.add("active");

  document.querySelectorAll(".nav-btn").forEach((btn) => {
    const isMatch = btn.dataset.tab === tab || (tab === "admin" && btn.dataset.tab === "shop");
    btn.classList.toggle("active", isMatch);
  });

  if (tab === "cart") {
    renderCart();
    loadOrders();
  } else if (tab === "admin" && state.user?.isAdmin) {
    loadAdminOrders();
  }
}

function updateCartBadges() {
  const count = state.cartItems.reduce((sum, item) => sum + Number(item.quantity), 0);
  const navBadge = document.getElementById("nav-cart-badge");
  navBadge.textContent = String(count);
  navBadge.classList.toggle("hidden", count === 0);
}

function renderCategories() {
  const container = document.getElementById("categories-list");
  const q = state.searchQuery.trim().toLowerCase();
  const visibleCategories = q
    ? state.categories.filter(
        (cat) =>
          cat.name.toLowerCase().includes(q) ||
          state.products.some(
            (p) =>
              p.category_id === cat.id &&
              (p.name.toLowerCase().includes(q) ||
                p.description.toLowerCase().includes(q))
          )
      )
    : state.categories;

  const pills = [
    `<button class="cat-pill ${state.activeCategoryId === "all" ? "active" : ""}" data-cat="all" type="button">✨ Hammasi</button>`,
    ...visibleCategories.map(
      (cat) =>
        `<button class="cat-pill ${state.activeCategoryId === cat.id ? "active" : ""}" data-cat="${cat.id}" type="button">${escapeHtml(getCategoryLabel(cat.name))}</button>`
    ),
  ];
  container.innerHTML = pills.join("");

  container.querySelectorAll(".cat-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      haptic("light");
      const raw = btn.dataset.cat;
      state.activeCategoryId = raw === "all" ? "all" : Number(raw);
      renderCategories();
      renderProducts();
    });
  });
}

function renderProducts() {
  const grid = document.getElementById("products-grid");
  const q = state.searchQuery.trim().toLowerCase();

  const filtered = state.products.filter((p) => {
    const matchCat =
      state.activeCategoryId === "all" || p.category_id === state.activeCategoryId;
    const matchQuery =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.description.toLowerCase().includes(q) ||
      (p.category_name || "").toLowerCase().includes(q);
    return matchCat && matchQuery;
  });

  if (filtered.length === 0) {
    grid.innerHTML =
      '<div class="empty-state" style="grid-column: 1 / -1;">Tovar topilmadi.</div>';
    return;
  }

  grid.innerHTML = filtered
    .map((p) => {
      const inCart = getCartItemByProductId(p.id);
      const btnText = inCart ? `Savatga (${inCart.quantity})` : "Savatga";
      return `
        <article class="product-card" data-product-id="${p.id}">
          <img class="product-thumb" src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" loading="lazy" />
          <div class="product-info">
            <div class="product-price">${formatPrice(p.price)}</div>
            <h3 class="product-name">${escapeHtml(p.name)}</h3>
            <button class="card-add-btn" data-add-id="${p.id}" type="button">${btnText}</button>
          </div>
        </article>
      `;
    })
    .join("");

  grid.querySelectorAll(".product-card").forEach((card) => {
    card.addEventListener("click", (e) => {
      if (e.target.closest("[data-add-id]")) return;
      const productId = Number(card.dataset.productId);
      const product = state.products.find((p) => p.id === productId);
      if (product) openProductModal(product);
    });
  });

  grid.querySelectorAll("[data-add-id]").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const productId = Number(btn.dataset.addId);
      await addToCart(productId, 1);
    });
  });
}

function openProductModal(product) {
  state.modalProduct = product;
  state.modalQty = 1;
  document.getElementById("modal-img").src = product.image_url;
  document.getElementById("modal-img").alt = product.name;
  document.getElementById("modal-category").textContent = product.category_name || "";
  document.getElementById("modal-title").textContent = product.name;
  document.getElementById("modal-price").textContent = formatPrice(product.price);
  document.getElementById("modal-desc").textContent = product.description;
  document.getElementById("modal-qty-val").textContent = "1";
  document.getElementById("product-modal").classList.remove("hidden");
  haptic("light");
}

function closeProductModal() {
  document.getElementById("product-modal").classList.add("hidden");
  state.modalProduct = null;
}

async function addToCart(productId, quantity = 1) {
  try {
    const res = await api("/api/cart/add", {
      method: "POST",
      body: JSON.stringify({ productId, quantity }),
    });
    state.cartItems = res.items;
    updateCartBadges();
    renderProducts();
    renderCart();
    haptic("medium");

    const updatedItem = getCartItemByProductId(productId);
    if (updatedItem) {
      showToast(
        `✅ Savatda: ${updatedItem.quantity} ta — ${formatPrice(updatedItem.line_total)}`
      );
    } else {
      showToast("✅ Savatga qo'shildi!");
    }
  } catch (err) {
    showToast(`⚠️ ${err.message}`);
  }
}

function renderCart() {
  const emptyBox = document.getElementById("cart-empty-state");
  const filledBox = document.getElementById("cart-filled-state");
  const list = document.getElementById("cart-items-list");

  if (state.cartItems.length === 0) {
    emptyBox.classList.remove("hidden");
    filledBox.classList.add("hidden");
    return;
  }

  emptyBox.classList.add("hidden");
  filledBox.classList.remove("hidden");

  let total = 0;
  list.innerHTML = state.cartItems
    .map((item) => {
      total += Number(item.line_total);
      return `
        <div class="cart-item-card">
          <div class="cart-item-row">
            <img class="cart-thumb" src="/api/photo/${item.product_id}" alt="${escapeHtml(item.name)}" />
            <div class="cart-item-body">
              <div class="cart-item-top">
                <div>
                  <strong>${escapeHtml(item.name)}</strong>
                  <div class="muted-text">${formatPrice(item.price)} / dona</div>
                </div>
                <button class="text-danger-btn" data-cart-del="${item.product_id}" type="button">✕</button>
              </div>
              <div class="cart-item-bottom">
                <div class="qty-stepper">
                  <button data-cart-dec="${item.product_id}" type="button">➖</button>
                  <span>${item.quantity}</span>
                  <button data-cart-inc="${item.product_id}" type="button">➕</button>
                </div>
                <strong>${formatPrice(item.line_total)}</strong>
              </div>
            </div>
          </div>
        </div>
      `;
    })
    .join("");

  document.getElementById("cart-total-price").textContent = formatPrice(total);

  list.querySelectorAll("[data-cart-inc]").forEach((btn) => {
    btn.addEventListener("click", () => updateCartItem(Number(btn.dataset.cartInc), 1));
  });
  list.querySelectorAll("[data-cart-dec]").forEach((btn) => {
    btn.addEventListener("click", () => updateCartItem(Number(btn.dataset.cartDec), -1));
  });
  list.querySelectorAll("[data-cart-del]").forEach((btn) => {
    btn.addEventListener("click", () =>
      updateCartItem(Number(btn.dataset.cartDel), 0, true)
    );
  });
}

async function updateCartItem(productId, delta, remove = false) {
  try {
    const res = await api("/api/cart/update", {
      method: "POST",
      body: JSON.stringify({ productId, delta, remove }),
    });
    state.cartItems = res.items;
    updateCartBadges();
    renderProducts();
    renderCart();
    haptic("light");
  } catch (err) {
    showToast(`⚠️ ${err.message}`);
  }
}

async function loadOrders() {
  const section = document.getElementById("my-orders-section");
  const list = document.getElementById("orders-list");
  try {
    const res = await api("/api/orders");
    state.orders = res.orders || [];
    if (state.orders.length === 0) {
      section.classList.add("hidden");
      return;
    }
    section.classList.remove("hidden");
    list.innerHTML = state.orders
      .map((order) => {
        const itemsHtml = (order.items || [])
          .map(
            (i) =>
              `<div class="muted-text">• ${escapeHtml(i.product_name)} — ${i.quantity} x ${formatPrice(i.unit_price)}</div>`
          )
          .join("");
        return `
          <div class="order-card">
            <div class="section-head" style="margin-bottom: 6px;">
              <strong>Buyurtma #${order.id}</strong>
              <span class="status-pill status-${order.status}">${STATUS_LABELS[order.status] || order.status}</span>
            </div>
            <div class="muted-text" style="margin-bottom: 6px;">🕒 ${escapeHtml(order.created_at)}</div>
            ${itemsHtml}
            <div style="margin-top: 8px;"><strong>Jami: ${formatPrice(order.total_amount)}</strong></div>
          </div>
        `;
      })
      .join("");
  } catch {
    section.classList.add("hidden");
  }
}

function renderAdminSection() {
  const wrap = document.getElementById("admin-entry-wrap");
  if (!state.user?.isAdmin) {
    wrap.classList.add("hidden");
    return;
  }
  wrap.classList.remove("hidden");

  const catChips = document.getElementById("admin-cat-chips");
  catChips.innerHTML = state.categories
    .map(
      (c) => `
      <span class="chip">
        ${escapeHtml(c.name)} (${c.product_count})
        <button data-admin-del-cat="${c.id}" type="button" title="O'chirish">✕</button>
      </span>
    `
    )
    .join("");

  catChips.querySelectorAll("[data-admin-del-cat]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api(`/api/admin/categories/${btn.dataset.adminDelCat}`, {
        method: "DELETE",
      });
      await bootstrap();
      showToast("🗑 Kategoriya o'chirildi");
    });
  });

  const select = document.getElementById("admin-prod-cat");
  select.innerHTML = state.categories
    .map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`)
    .join("");
}

async function loadAdminOrders() {
  const list = document.getElementById("admin-orders-list");
  list.innerHTML = '<div class="empty-state">Yuklanmoqda...</div>';
  try {
    const res = await api("/api/admin/orders");
    const orders = res.orders || [];
    if (orders.length === 0) {
      list.innerHTML = '<div class="empty-state">Buyurtmalar yo\'q.</div>';
      return;
    }
    list.innerHTML = orders
      .map((o) => {
        let actions = "";
        if (o.status === "new") {
          actions = `
            <button class="secondary-btn small" data-ord-id="${o.id}" data-ord-st="confirmed">✅ Tasdiqlash</button>
            <button class="secondary-btn small" data-ord-id="${o.id}" data-ord-st="canceled">❌ Bekor</button>
          `;
        } else if (o.status === "confirmed") {
          actions = `
            <button class="secondary-btn small" data-ord-id="${o.id}" data-ord-st="delivered">🚚 Yetkazildi</button>
            <button class="secondary-btn small" data-ord-id="${o.id}" data-ord-st="canceled">❌ Bekor</button>
          `;
        }
        return `
          <div class="order-card">
            <div class="section-head" style="margin-bottom: 6px;">
              <strong>#${o.id} — ${escapeHtml(o.customer_name)}</strong>
              <span class="status-pill status-${o.status}">${STATUS_LABELS[o.status] || o.status}</span>
            </div>
            <div class="muted-text">📞 ${escapeHtml(o.phone)} | 📍 ${escapeHtml(o.address)}</div>
            <div style="margin: 6px 0;"><strong>${formatPrice(o.total_amount)}</strong></div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">${actions}</div>
          </div>
        `;
      })
      .join("");

    list.querySelectorAll("[data-ord-id]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await api(`/api/admin/orders/${btn.dataset.ordId}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status: btn.dataset.ordSt }),
          });
          showToast("✅ Holat yangilandi");
          await loadAdminOrders();
        } catch (err) {
          showToast(`⚠️ ${err.message}`);
        }
      });
    });
  } catch (err) {
    list.innerHTML = `<div class="empty-state">⚠️ ${escapeHtml(err.message)}</div>`;
  }
}

async function bootstrap() {
  const data = await api("/api/bootstrap");
  state.shop = data.shop;
  state.user = data.user;
  state.categories = data.categories;
  state.products = data.products;
  state.cartItems = data.cartItems;

  document.title = data.shop.name;

  if (data.user?.fullName && !data.user.isPreview) {
    const nameInput = document.getElementById("order-name");
    if (!nameInput.value) nameInput.value = data.user.fullName;
  }

  if (tg?.requestContact) {
    document.getElementById("tg-contact-btn").classList.remove("hidden");
  }

  updateCartBadges();
  renderCategories();
  renderProducts();
  renderCart();
  renderAdminSection();
}

function bindEvents() {
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      haptic("light");
      setActiveTab(btn.dataset.tab);
    });
  });

  document.getElementById("start-shopping-btn").addEventListener("click", () => {
    haptic("light");
    setActiveTab("shop");
  });

  document.getElementById("open-admin-btn").addEventListener("click", () => {
    setActiveTab("admin");
  });
  document.getElementById("close-admin-btn").addEventListener("click", () => {
    setActiveTab("shop");
  });

  const searchInput = document.getElementById("search-input");
  const searchClearBtn = document.getElementById("search-clear-btn");

  searchInput.addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    searchClearBtn.classList.toggle("hidden", !state.searchQuery.trim());
    renderCategories();
    renderProducts();
  });

  searchClearBtn.addEventListener("click", () => {
    state.searchQuery = "";
    searchInput.value = "";
    searchClearBtn.classList.add("hidden");
    renderCategories();
    renderProducts();
  });

  document.getElementById("modal-close-btn").addEventListener("click", closeProductModal);
  document.getElementById("product-modal").addEventListener("click", (e) => {
    if (e.target.id === "product-modal") closeProductModal();
  });

  document.getElementById("modal-qty-dec").addEventListener("click", () => {
    state.modalQty = Math.max(1, state.modalQty - 1);
    document.getElementById("modal-qty-val").textContent = String(state.modalQty);
  });
  document.getElementById("modal-qty-inc").addEventListener("click", () => {
    state.modalQty = Math.min(99, state.modalQty + 1);
    document.getElementById("modal-qty-val").textContent = String(state.modalQty);
  });
  document.getElementById("modal-add-btn").addEventListener("click", async () => {
    if (!state.modalProduct) return;
    await addToCart(state.modalProduct.id, state.modalQty);
    closeProductModal();
  });

  document.getElementById("clear-cart-btn").addEventListener("click", async () => {
    const res = await api("/api/cart/clear", { method: "POST" });
    state.cartItems = res.items;
    updateCartBadges();
    renderProducts();
    renderCart();
    showToast("🧹 Savat tozalandi");
  });

  document.getElementById("tg-contact-btn").addEventListener("click", () => {
    if (!tg?.requestContact) return;
    tg.requestContact((ok, event) => {
      const phone = event?.responseUnsafe?.contact?.phone_number;
      if (ok && phone) {
        document.getElementById("order-phone").value = phone.startsWith("+")
          ? phone
          : `+${phone}`;
      }
    });
  });

  document.getElementById("checkout-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const customerName = document.getElementById("order-name").value.trim();
    const phone = document.getElementById("order-phone").value.trim();
    const address = document.getElementById("order-address").value.trim();

    try {
      const res = await api("/api/orders", {
        method: "POST",
        body: JSON.stringify({ customerName, phone, address }),
      });
      state.cartItems = [];
      updateCartBadges();
      renderProducts();
      renderCart();
      document.getElementById("checkout-form").reset();
      showToast(`✅ Buyurtma #${res.order.id} qabul qilindi!`);
      await loadOrders();
    } catch (err) {
      showToast(`⚠️ ${err.message}`);
    }
  });

  document.getElementById("refresh-orders-btn").addEventListener("click", loadOrders);

  document
    .getElementById("admin-add-cat-form")
    .addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = document.getElementById("admin-cat-name");
      try {
        await api("/api/admin/categories", {
          method: "POST",
          body: JSON.stringify({ name: input.value.trim() }),
        });
        input.value = "";
        await bootstrap();
        showToast("✅ Kategoriya qo'shildi");
      } catch (err) {
        showToast(`⚠️ ${err.message}`);
      }
    });

  document
    .getElementById("admin-add-prod-form")
    .addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await api("/api/admin/products", {
          method: "POST",
          body: JSON.stringify({
            categoryId: Number(document.getElementById("admin-prod-cat").value),
            name: document.getElementById("admin-prod-name").value.trim(),
            price: Number(document.getElementById("admin-prod-price").value),
            description: document.getElementById("admin-prod-desc").value.trim(),
            photoUrl: document.getElementById("admin-prod-photo").value.trim() || null,
          }),
        });
        e.target.reset();
        await bootstrap();
        showToast("✅ Mahsulot qo'shildi");
      } catch (err) {
        showToast(`⚠️ ${err.message}`);
      }
    });
}

bindEvents();
bootstrap().catch((err) => {
  showToast(`⚠️ Yuklashda xato: ${err.message}`);
});
