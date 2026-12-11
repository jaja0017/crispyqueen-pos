/*
 * Cashier data layer — connected to the Admin portal.
 *
 * Both portals now share ONE store (cq.js -> localStorage "cq_*"):
 *   - Menu:   what the admin saves in Menu Management is what the cashier sells
 *             (names, prices, categories, photos, Available / Out of Stock).
 *   - Orders: every payment confirmed here is saved as an admin order, so it shows
 *             up in the admin Dashboard, Sales Report and Transactions (and an order
 *             voided by the admin disappears from the cashier totals).
 *
 * cq.js must be loaded before this file.
 */
(function (global) {
  /* CQ is a top-level const in cq.js, so it is reachable by name (not as window.CQ) */
  if (typeof CQ === "undefined") {
    throw new Error("cq.js must be loaded before cashier_data.js.");
  }

  CQ.seed();
  CQ.cashierGuard(); /* cashier pages need a cashier log in */

  function formatPeso(amount) {
    if (!Number.isFinite(amount)) {
      throw new TypeError("The amount must be a finite number.");
    }

    return (
      "₱" +
      amount.toLocaleString("en-PH", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    );
  }

  /* ---------- menu (from the admin's Menu Management) ---------- */

  const DESCRIPTIONS = {
    "crispy chicken": "Golden fried chicken, freshly prepared.",
    "crispy porkchop": "Crispy pork chop served with rice.",
    "crispy pork chop": "Crispy pork chop served with rice.",
    "burger steak": "Savory burger patty with rich gravy.",
    "juicy hotdog": "Grilled hotdog with a side of rice.",
    "pork meatballs": "Savory pork meatballs, freshly cooked.",
    "pork embutido": "Steamed pork embutido, sliced and served.",
    "bottled water": "Refreshing bottled drinking water.",
  };
  const CATEGORY_DESCRIPTIONS = {
    Chicken: "Freshly fried chicken.",
    Pork: "Freshly cooked pork dish.",
    Sides: "A tasty side from our kitchen.",
    Beef: "Savory beef dish, freshly cooked.",
    Drinks: "A refreshing drink.",
  };

  /* The cashier menu groups the admin categories into Meals / Sides / Drinks. */
  function cashierCategory(adminCategory) {
    if (adminCategory === "Drinks") {
      return "Drinks";
    }

    return adminCategory === "Sides" ? "Sides" : "Meals";
  }

  function getMenu() {
    return CQ.get("menu", []).map((item) => ({
      id: String(item.id),
      name: item.name,
      description:
        DESCRIPTIONS[String(item.name).toLowerCase()] ||
        CATEGORY_DESCRIPTIONS[item.category] ||
        "Freshly prepared at Crispy Queen.",
      category: cashierCategory(item.category),
      price: Number(item.price) || 0,
      image: item.image || "Logo.png",
      available: item.available !== false,
    }));
  }

  /* ---------- transactions (admin orders) ---------- */

  function toTransaction(order) {
    return {
      id: String(order.id).replace(/^#/, ""),
      createdAt: new Date(order.ts).toISOString(),
      items: order.items.map((item) => ({
        id: item.id,
        name: item.name,
        price: item.price,
        quantity: item.qty,
      })),
      total: order.total,
      received: order.cash,
      change: +(order.cash - order.total).toFixed(2),
    };
  }

  /* Completed (not voided) orders, oldest first. { today: true } = today only. */
  function getTransactions(options) {
    const startOfToday = CQ.t0();

    return CQ.live()
      .filter((order) => !(options && options.today) || order.ts >= startOfToday)
      .map(toTransaction);
  }

  function saveTransaction(transaction) {
    if (
      !transaction ||
      !Array.isArray(transaction.items) ||
      transaction.items.length === 0 ||
      !Number.isFinite(transaction.total)
    ) {
      throw new TypeError("The transaction is not in a valid format.");
    }

    const order = CQ.addOrder(
      transaction.items.map((item) => ({
        id: item.id,
        name: item.name,
        price: item.price,
        qty: item.quantity,
      })),
      transaction.total,
      Number.isFinite(transaction.received)
        ? transaction.received
        : transaction.total,
      0,
    );

    return { ...transaction, ...toTransaction(order) };
  }

  function getSummary() {
    const transactions = getTransactions({ today: true });
    const totalSales = transactions.reduce(
      (total, transaction) => total + transaction.total,
      0,
    );
    const itemsById = new Map();

    transactions.forEach((transaction) => {
      transaction.items.forEach((item) => {
        const key = item.id || item.name;
        const summaryItem = itemsById.get(key) || {
          name: item.name,
          quantity: 0,
          total: 0,
        };

        summaryItem.quantity += item.quantity;
        summaryItem.total += item.price * item.quantity;
        itemsById.set(key, summaryItem);
      });
    });

    return {
      totalSales,
      orderCount: transactions.length,
      averageOrder: transactions.length ? totalSales / transactions.length : 0,
      items: Array.from(itemsById.values()),
    };
  }

  /* ---------- shared page wiring ---------- */

  /* the name saved in Cashier Settings, shown in the sidebar and dashboard greeting */
  function showName() {
    const name = CQ.get("cashier").name || "Cashier";
    document.querySelectorAll(".user b, [data-cashier-name]").forEach((element) => {
      element.textContent = name;
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    showName();

    /* "Log out" button in the sidebar */
    const adminButton = document.querySelector(".admin-btn");

    if (adminButton) {
      adminButton.addEventListener("click", () => {
        CQ.cashierLogout();
      });
    }
  });

  global.CashierData = {
    formatPeso,
    getMenu,
    getTransactions,
    saveTransaction,
    getSummary,
    showName,
    onChange: CQ.onChange,
  };
})(window);

/*
 * ---------------------------------------------------------------------------
 * Order Processing & Payment page (cashier_proceedPayment.html)
 *
 * Flow: enter cash -> "Confirm Payment" -> review dialog -> "Confirm & Place Order"
 *       -> order saved -> success message -> redirect to NEXT_PAGE.
 *
 * Runs only on the payment page (it looks for the confirmation dialog), so the
 * other cashier pages that load this file are not affected.
 * ---------------------------------------------------------------------------
 */
(function () {
  function initPaymentPage() {
    if (!document.getElementById("confirmOverlay")) {
      return;
    }

  /* Where to go once the order has been saved.
     Change to "cashier_transaction.html" if you prefer the Transactions page. */
  const NEXT_PAGE = "cashier_salesReport.html";
  const REDIRECT_DELAY_MS = 1400;

  const $ = (id) => document.getElementById(id);
  const peso = CashierData.formatPeso;
  const escapeHtml = (text) =>
    String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  const savedCart = sessionStorage.getItem("cashierOrder");
  const cart = savedCart ? JSON.parse(savedCart) : { items: [] };

  if (!cart || !Array.isArray(cart.items)) {
    throw new TypeError("The saved order is not in a valid format.");
  }

  /* If the data layer has a shared menu (getMenu), use its latest price/name and skip items that are no
     longer available. Otherwise (older cashier_data.js) use the items exactly as saved in the cart. */
  const menuById =
    typeof CashierData.getMenu === "function"
      ? new Map(CashierData.getMenu().map((entry) => [entry.id, entry]))
      : null;
  const order = cart.items
    .filter((item) => {
      if (!menuById) {
        return true;
      }

      const entry = item && menuById.get(String(item.id));
      return entry && entry.available !== false;
    })
    .map((item) => {
      if (
        !item ||
        typeof item.name !== "string" ||
        !Number.isFinite(item.price) ||
        !Number.isInteger(item.quantity) ||
        item.quantity < 1
      ) {
        throw new TypeError("The saved order contains an invalid item.");
      }

      const entry = menuById ? menuById.get(String(item.id)) : item;

      return {
        id: item.id,
        name: entry.name,
        qty: item.quantity,
        price: entry.price,
      };
    });

  const itemCount = order.reduce((total, item) => total + item.qty, 0);
  const hasOrder = itemCount > 0;
  const totalDue = order.reduce((total, item) => total + item.price * item.qty, 0);
  const subtotal = +(totalDue / 1.12).toFixed(2);
  const vat = +(totalDue - subtotal).toFixed(2);

  $("itemRows").innerHTML = hasOrder
    ? order
        .map(
          (item) =>
            `<tr><td>${escapeHtml(item.name)}</td><td class="qty">${item.qty}x</td><td class="money">${peso(item.qty * item.price)}</td></tr>`,
        )
        .join("")
    : '<tr><td class="empty" colspan="3">No current order. Add items from New Order.</td></tr>';
  $("subtotal").textContent = peso(subtotal);
  $("vat").textContent = peso(vat);
  $("totalDue").textContent = peso(totalDue);
  $("dueSummary").textContent = `${itemCount} ${itemCount === 1 ? "item" : "items"} · ${peso(totalDue)} due`;

  let entry = "";
  let fresh = true;
  let paid = false;
  let dialogOpen = false;
  let lastFocus = null;

  /* ---------- cash tender ---------- */

  function update() {
    const received = Number(entry || 0);
    const difference = +(received - totalDue).toFixed(2);
    const enough = difference >= 0;

    $("received").textContent = peso(received);
    $("changeLbl").textContent = enough ? "Change" : "Short";
    $("change").textContent = peso(Math.abs(difference));
    $("changeBox").classList.toggle("short", !enough);

    const button = $("confirm");

    if (paid) {
      return;
    }

    button.disabled = !hasOrder || !enough;
    button.textContent = !hasOrder
      ? "No order to pay"
      : enough
        ? `Confirm Payment · Change: ${peso(difference)}`
        : `Confirm Payment · Short by ${peso(-difference)}`;
  }

  function press(key) {
    if (paid || dialogOpen) {
      return;
    }

    if (key === "clear") {
      entry = "";
    } else if (key === "del") {
      entry = entry.slice(0, -1);
    } else {
      entry = (fresh ? "" : entry) + key;
      entry = entry.replace(/^0+(?=\d)/, "").slice(0, 7);
    }

    fresh = false;
    update();
  }

  document.querySelectorAll("[data-key]").forEach((button) => {
    button.addEventListener("click", () => press(button.dataset.key));
  });

  document.querySelectorAll("[data-quick]").forEach((button) => {
    button.addEventListener("click", () => {
      if (paid || dialogOpen || !hasOrder) {
        return;
      }

      const value = button.dataset.quick;
      entry = value === "exact" ? String(Math.ceil(totalDue)) : value;
      fresh = false;
      update();
    });
  });

  /* ---------- confirmation dialog ---------- */

  const overlay = $("confirmOverlay");
  const dialogEl = $("confirmDialog");
  const dialogBack = $("dialogBack");
  const dialogOk = $("dialogOk");

  function openDialog() {
    const received = Number(entry || 0);

    if (paid || dialogOpen || !hasOrder || received < totalDue) {
      return;
    }

    const change = +(received - totalDue).toFixed(2);

    $("dlgCount").textContent = `${itemCount} ${itemCount === 1 ? "item" : "items"}`;
    $("dlgItems").innerHTML = order
      .map(
        (item) =>
          `<li><span class="n">${escapeHtml(item.name)}</span><span class="q">${item.qty}x</span><span class="m">${peso(item.qty * item.price)}</span></li>`,
      )
      .join("");
    $("dlgSubtotal").textContent = peso(subtotal);
    $("dlgVat").textContent = peso(vat);
    $("dlgTotal").textContent = peso(totalDue);
    $("dlgReceived").textContent = peso(received);
    $("dlgChange").textContent = peso(change);

    dialogEl.classList.remove("success");
    dialogBack.disabled = false;
    dialogOk.disabled = false;
    dialogOk.textContent = "Confirm & Place Order";

    lastFocus = document.activeElement;
    overlay.hidden = false;
    dialogOpen = true;
    dialogOk.focus();
  }

  function closeDialog() {
    if (paid) {
      return;
    }

    overlay.hidden = true;
    dialogOpen = false;

    if (lastFocus && typeof lastFocus.focus === "function") {
      lastFocus.focus();
    }
  }

  function placeOrder() {
    const received = Number(entry || 0);

    if (paid || !hasOrder || received < totalDue) {
      return;
    }

    /* lock everything first so a double-click cannot save the order twice */
    paid = true;
    dialogBack.disabled = true;
    dialogOk.disabled = true;

    let transaction;

    try {
      transaction = CashierData.saveTransaction({
        items: order.map((item) => ({
          id: item.id,
          name: item.name,
          price: item.price,
          quantity: item.qty,
        })),
        subtotal,
        vat,
        total: totalDue,
        received,
        change: +(received - totalDue).toFixed(2),
      });
    } catch (error) {
      paid = false;
      dialogBack.disabled = false;
      dialogOk.disabled = false;
      alert("The order could not be saved. Please try again.");
      throw error;
    }

    sessionStorage.removeItem("cashierOrder");

    $("dlgSuccessId").textContent = transaction.id;
    $("dlgSuccessChange").textContent = peso(+(received - totalDue).toFixed(2));
    dialogEl.classList.add("success");

    const button = $("confirm");
    button.classList.add("done");
    button.textContent = `Payment confirmed · ${transaction.id}`;
    button.disabled = true;

    setTimeout(() => {
      location.href = NEXT_PAGE;
    }, REDIRECT_DELAY_MS);
  }

  $("confirm").addEventListener("click", openDialog);
  dialogBack.addEventListener("click", closeDialog);
  dialogOk.addEventListener("click", placeOrder);

  /* clicking the dark backdrop cancels (not after the order is placed) */
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) {
      closeDialog();
    }
  });

  document.addEventListener("keydown", (event) => {
    /* while the dialog is open: Esc cancels, Tab stays inside, Enter uses the focused button */
    if (dialogOpen) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeDialog();
      } else if (event.key === "Tab") {
        const focusable = [dialogBack, dialogOk].filter((b) => !b.disabled);

        if (focusable.length === 0) {
          event.preventDefault();
          return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }

      return;
    }

    if (event.key >= "0" && event.key <= "9") {
      press(event.key);
    } else if (event.key === "Backspace") {
      press("del");
    } else if (event.key === "Delete" || event.key === "Escape") {
      press("clear");
    } else if (event.key === "Enter" && !$("confirm").disabled) {
      event.preventDefault();
      $("confirm").click();
    }
  });

  update();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initPaymentPage);
  } else {
    initPaymentPage();
  }
})();
