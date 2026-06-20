const api = {
  overview: "/api/overview",
  orders: "/api/orders",
  settlements: "/api/settlements",
  auditLogs: "/api/audit-logs",
};

const ROLE_ADMIN = "admin";
const ROLE_DISPATCHER = "dispatcher";
const ROLE_FINANCE = "finance";

const roleList = [
  { key: ROLE_ADMIN, label: "管理员", hint: "全部订单" },
  { key: ROLE_DISPATCHER, label: "调度员", hint: "零售客户" },
  { key: ROLE_FINANCE, label: "财务", hint: "生鲜客户" },
];

const stateText = {
  draft: "待结算",
  settled: "待收款",
  paid: "已收款",
  cancelled: "已取消",
};

const FILTER_ALL = "all";
const FILTER_DRAFT = "draft";
const FILTER_SETTLED = "settled";
const FILTER_PAID = "paid";
const FILTER_CANCELLED = "cancelled";
const FILTER_RECEIVABLE = "receivable";

const filterTabs = [
  { key: FILTER_ALL, label: "全部", statuses: null },
  { key: FILTER_RECEIVABLE, label: "待结应收", statuses: ["draft", "settled"] },
  { key: FILTER_DRAFT, label: "待结算", statuses: ["draft"] },
  { key: FILTER_SETTLED, label: "待收款", statuses: ["settled"] },
  { key: FILTER_PAID, label: "已收款", statuses: ["paid"] },
  { key: FILTER_CANCELLED, label: "已取消", statuses: ["cancelled"] },
];

const vehicleText = {
  bike: "电动车",
  van: "面包车",
  truck: "厢货",
};

let currentRole = ROLE_ADMIN;
let currentFilter = FILTER_ALL;
let cachedOrders = [];
let cachedOverview = null;

const money = (cent) => `¥${(cent / 100).toFixed(2)}`;

function fmtTime(value) {
  if (!value) return "-";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

function getUrlParam(key) {
  const params = new URLSearchParams(window.location.search);
  return params.get(key);
}

function setUrlParam(key, value) {
  const url = new URL(window.location.href);
  if (value === null || value === undefined || value === "") {
    url.searchParams.delete(key);
  } else {
    url.searchParams.set(key, value);
  }
  window.history.replaceState({}, "", url.toString());
}

function getRole() {
  const stored = localStorage.getItem("citybill_role");
  if (stored && roleList.find((r) => r.key === stored)) {
    return stored;
  }
  return ROLE_ADMIN;
}

function setRole(role) {
  if (!roleList.find((r) => r.key === role)) {
    role = ROLE_ADMIN;
  }
  currentRole = role;
  localStorage.setItem("citybill_role", role);
  const select = document.querySelector("#roleSelect");
  if (select) select.value = role;
}

function getStatusesFromFilter(filterKey) {
  if (filterKey === FILTER_RECEIVABLE) {
    return ["draft", "settled"];
  }
  const tab = filterTabs.find((t) => t.key === filterKey);
  return tab ? tab.statuses : null;
}

function buildQuery(params) {
  const parts = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === "") continue;
    if (Array.isArray(v)) {
      for (const item of v) {
        parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(item)}`);
      }
    } else {
      parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
    }
  }
  return parts.join("&");
}

function withRole(url) {
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}role=${encodeURIComponent(currentRole)}`;
}

async function request(url, options = {}) {
  const fullUrl = withRole(url);
  const res = await fetch(fullUrl, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "请求失败");
  }
  return data;
}

function renderRoleSelector() {
  const select = document.querySelector("#roleSelect");
  if (!select) return;
  select.innerHTML = roleList
    .map(
      (r) =>
        `<option value="${r.key}">${r.label}（${r.hint}）</option>`,
    )
    .join("");
  select.value = currentRole;
  select.addEventListener("change", (e) => {
    switchRole(e.target.value);
  });
}

async function switchRole(role) {
  setRole(role);
  await loadAll();
}

async function loadAll() {
  const filterFromUrl = getUrlParam("filter") || FILTER_ALL;
  currentFilter = filterFromUrl;
  setRole(getRole());
  renderRoleSelector();

  const statuses = getStatusesFromFilter(currentFilter);
  const query = buildQuery({ status: statuses });

  const ordersUrl = query ? `${api.orders}?${query}` : api.orders;
  const overviewUrl = query ? `${api.overview}?${query}` : api.overview;

  const [overview, orders, settlements, logs, fullOverview] = await Promise.all([
    request(overviewUrl),
    request(ordersUrl),
    request(api.settlements),
    request(api.auditLogs),
    request(api.overview),
  ]);

  cachedOrders = orders;
  cachedOverview = fullOverview;

  renderStats(fullOverview);
  renderFilterTabs();
  renderOrders(orders, overview);
  renderSettlements(settlements);
  renderAuditLogs(logs);
}

function renderStats(data) {
  const cards = [
    {
      label: "订单总数",
      value: data.totalOrders,
      display: data.totalOrders,
      filter: FILTER_ALL,
      color: "#2563eb",
    },
    {
      label: "待结应收",
      value: data.receivableFee,
      display: money(data.receivableFee),
      filter: FILTER_RECEIVABLE,
      color: "#b7791f",
    },
    {
      label: "已收金额",
      value: data.paidFee,
      display: money(data.paidFee),
      filter: FILTER_PAID,
      color: "#12805c",
    },
    {
      label: "待收订单",
      value: data.settledOrders,
      display: data.settledOrders,
      filter: FILTER_SETTLED,
      color: "#c2410c",
    },
  ];

  document.querySelector("#stats").innerHTML = cards
    .map(
      (c) => `
        <div class="stat clickable" data-filter="${c.filter}" style="--accent:${c.color}">
          <span>${c.label}</span>
          <strong>${c.display}</strong>
          <div class="stat-hint">点击查看列表 →</div>
        </div>
      `,
    )
    .join("");

  document.querySelectorAll("#stats .stat").forEach((el) => {
    el.addEventListener("click", () => {
      const filter = el.getAttribute("data-filter");
      applyFilter(filter);
      document.querySelector("#orders").scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
}

function renderFilterTabs() {
  const container = document.querySelector("#orderFilter");
  if (!container) return;

  container.innerHTML = filterTabs
    .map((t) => {
      const count = getCountForFilter(t.key);
      const active = t.key === currentFilter ? "active" : "";
      return `<button class="filter-tab ${active}" data-filter="${t.key}">
        <span>${t.label}</span>
        <em>${count}</em>
      </button>`;
    })
    .join("");

  container.querySelectorAll(".filter-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      const filter = btn.getAttribute("data-filter");
      applyFilter(filter);
    });
  });
}

function getCountForFilter(filterKey) {
  if (!cachedOverview) return 0;
  switch (filterKey) {
    case FILTER_ALL:
      return cachedOverview.totalOrders;
    case FILTER_RECEIVABLE:
      return cachedOverview.draftOrders + cachedOverview.settledOrders;
    case FILTER_DRAFT:
      return cachedOverview.draftOrders;
    case FILTER_SETTLED:
      return cachedOverview.settledOrders;
    case FILTER_PAID:
      return cachedOverview.paidOrders;
    case FILTER_CANCELLED:
      return cachedOverview.cancelledOrders;
    default:
      return 0;
  }
}

async function applyFilter(filterKey) {
  currentFilter = filterKey;
  setUrlParam("filter", filterKey === FILTER_ALL ? null : filterKey);

  const statuses = getStatusesFromFilter(filterKey);
  const query = buildQuery({ status: statuses });

  const ordersUrl = query ? `${api.orders}?${query}` : api.orders;
  const overviewUrl = query ? `${api.overview}?${query}` : api.overview;

  const [overview, orders] = await Promise.all([request(overviewUrl), request(ordersUrl)]);
  cachedOrders = orders;

  renderFilterTabs();
  renderOrders(orders, overview);
}

function renderOrders(orders, overview) {
  orders = orders || [];
  const summary = buildSummary(orders);
  const countEl = document.querySelector("#orderCount");
  if (overview && currentFilter !== FILTER_ALL) {
    countEl.textContent = `${orders.length} 单 · 合计 ${money(summary.totalFee)}`;
  } else if (overview) {
    countEl.textContent = `${orders.length} 单`;
  }

  document.querySelector("#orderRows").innerHTML =
    orders.length === 0
      ? `<tr><td colspan="6" class="empty">没有符合条件的订单</td></tr>`
      : orders
          .map((order) => {
            const canSettle = order.status === "draft";
            const canPay = order.status === "settled";
            const canCancel = order.status === "draft" || order.status === "settled";
            return `
        <tr>
          <td>
            <strong>${order.orderNo}</strong>
            <div class="route">${fmtTime(order.createdAt)}</div>
          </td>
          <td>
            ${escapeHtml(order.customerName)}
            <div class="route">${vehicleText[order.vehicleType] || order.vehicleType}${order.urgent ? " / 加急" : ""}</div>
          </td>
          <td>
            ${escapeHtml(order.origin)}
            <div class="route">到 ${escapeHtml(order.destination)}，${order.distanceKm} km，${order.weightKg} kg</div>
          </td>
          <td>
            <div class="fee">${money(order.totalFee)}</div>
            <div class="route">基础 ${money(order.baseFee)} / 里程 ${money(order.distanceFee)} / 重量 ${money(order.weightFee)}</div>
          </td>
          <td><span class="tag ${order.status}">${stateText[order.status]}</span></td>
          <td>
            <div class="actions">
              ${canSettle ? `<button onclick="settleOrder('${order.id}')">生成结算单</button>` : ""}
              ${canPay ? `<button class="secondary" onclick="payOrder('${order.id}')">确认收款</button>` : ""}
              ${canCancel ? `<button class="warn" onclick="cancelOrder('${order.id}')">取消</button>` : ""}
            </div>
          </td>
        </tr>
      `;
          })
          .join("");
}

function buildSummary(orders) {
  let totalFee = 0;
  for (const o of orders) totalFee += o.totalFee;
  return { totalFee };
}

function renderSettlements(items) {
  items = items || [];
  document.querySelector("#settlementList").innerHTML =
    items.length === 0
      ? `<p class="message">暂无结算单</p>`
      : items
          .map(
            (item) => `
            <div class="item">
              <div class="item-head">
                <span>${item.settlementNo}</span>
                <span>${money(item.receivableFee)}</span>
              </div>
              <p>${escapeHtml(item.customerName)} / ${item.orderNo}</p>
              <p>${item.status === "paid" ? "已收款" : "待收款"}，${fmtTime(item.createdAt)}</p>
            </div>
          `,
          )
          .join("");
}

function renderAuditLogs(items) {
  items = items || [];
  document.querySelector("#auditList").innerHTML =
    items.length === 0
      ? `<p class="message">暂无记录</p>`
      : items
          .slice(0, 20)
          .map(
            (item) => `
            <div class="item">
              <div class="item-head">
                <span>${escapeHtml(item.action)}</span>
                <span>${fmtTime(item.createdAt)}</span>
              </div>
              <p>${escapeHtml(item.message)}</p>
            </div>
          `,
          )
          .join("");
}

async function settleOrder(id) {
  await runAction(() =>
    request(`/api/orders/${id}/settle`, {
      method: "POST",
      body: JSON.stringify({ remark: "前端确认生成结算单" }),
    }),
  );
}

async function payOrder(id) {
  const paymentMethod = window.prompt("请输入收款方式", "bank");
  if (!paymentMethod) return;
  await runAction(() =>
    request(`/api/orders/${id}/pay`, {
      method: "POST",
      body: JSON.stringify({ paymentMethod }),
    }),
  );
}

async function cancelOrder(id) {
  if (!window.confirm("确认取消该订单？")) return;
  await runAction(() => request(`/api/orders/${id}/cancel`, { method: "POST" }));
}

async function runAction(action) {
  try {
    await action();
    await loadAll();
  } catch (err) {
    alert(err.message);
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

document.querySelector("#refreshBtn").addEventListener("click", loadAll);

document.querySelector("#orderForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);
  const payload = {
    customerName: formData.get("customerName"),
    origin: formData.get("origin"),
    destination: formData.get("destination"),
    vehicleType: formData.get("vehicleType"),
    distanceKm: Number(formData.get("distanceKm")),
    weightKg: Number(formData.get("weightKg")),
    urgent: formData.get("urgent") === "on",
    remark: formData.get("remark"),
  };
  const msg = document.querySelector("#formMsg");
  try {
    await request(api.orders, { method: "POST", body: JSON.stringify(payload) });
    form.reset();
    form.vehicleType.value = "van";
    form.distanceKm.value = "12";
    form.weightKg.value = "180";
    msg.textContent = "订单已创建，费用已计算。";
    await loadAll();
  } catch (err) {
    msg.textContent = err.message;
  }
});

window.addEventListener("popstate", () => {
  loadAll();
});

loadAll().catch((err) => {
  document.querySelector("#formMsg").textContent = err.message;
});
