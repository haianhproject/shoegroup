// Doanh thu và thống kê theo khoảng thời gian.
import { ref, reactive, computed } from 'vue';
import { db, formatDate, notify } from './core';
import { getOrderChannel } from './paymentStore';
import { recognizedOrderRevenue } from '@/services/revenue';


/* ---------------- DASHBOARD RANGE + STATS ---------------- */
export const rangeOptions = [
  { key: "today", label: "Hôm nay" },
  { key: "month", label: "Tháng này" },
  { key: "year", label: "Năm nay" },
  { key: "all", label: "Tất cả" },
  { key: "custom", label: "Tùy chọn" },
];
export const dateRange = ref("all");
export const customRange = reactive({ from: "", to: "" });
export const invalidDateRange = computed(() =>
  dateRange.value === "custom" && Boolean(customRange.from && customRange.to && customRange.from > customRange.to),
);
export function setRange(key) {
  dateRange.value = key;
}
function rangeBounds() {
  const now = new Date();
  if (dateRange.value === "today") {
    const s = new Date(now);
    s.setHours(0, 0, 0, 0);
    return [s, now];
  }
  if (dateRange.value === "month")
    return [new Date(now.getFullYear(), now.getMonth(), 1), now];
  if (dateRange.value === "year")
    return [new Date(now.getFullYear(), 0, 1), now];
  if (dateRange.value === "custom") {
    const f = customRange.from ? new Date(customRange.from + "T00:00:00") : null;
    const t = customRange.to ? new Date(customRange.to + "T23:59:59.999") : now;
    return [f, t];
  }
  return [null, now];
}
export const ordersInRange = computed(() => {
  const [from, to] = rangeBounds();
  return db.orders.filter((o) => {
    const d = new Date(o.date);
    return o.date && !isNaN(d) && (!from || d >= from) && d <= to;
  });
});
export const statAccounts = computed(() => db.accounts.length);
export const statProducts = computed(() => db.products.length);
export const statOrders = computed(() => ordersInRange.value.length);
export function localDateKey(value) {
  const date = new Date(value);
  if (isNaN(date)) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function revenueDate(order) {
  // POS ghi nhận lúc thu tiền; Online ghi nhận khi đã giao và đã thanh toán.
  return getOrderChannel(order) === "Offline"
    ? order.payment_confirmed_at || order.received_confirmed_at || order.date
    : order.revenue_eligible_at || order.received_confirmed_at || order.date;
}
export const revenueOrdersInRange = computed(() => {
  const [from, to] = rangeBounds();
  return db.orders.filter(order => {
    const recognizedAt = revenueDate(order);
    const date = new Date(recognizedAt);
    return recognizedAt && recognizedOrderRevenue(order) > 0 && (!from || date >= from) && date <= to;
  });
});
export const statRevenue = computed(
  () => revenueOrdersInRange.value.reduce((sum,order)=>sum+recognizedOrderRevenue(order),0),
);
// Phí thực thu đã nằm trong doanh thu, không cộng thêm vào tổng.
export const shippingRevenue = computed(() => revenueOrdersInRange.value.reduce(
  (sum, order) => sum + Math.min(recognizedOrderRevenue(order), Number(order.net_shipping_fee || 0)), 0,
));
export const revenueRangeLabel = computed(() => {
  if (invalidDateRange.value) return "";
  const [from, to] = rangeBounds();
  const firstRecorded = from ?? revenueOrdersInRange.value.reduce((earliest, order) => {
    const date = new Date(revenueDate(order));
    return earliest === null || date < earliest ? date : earliest;
  }, null);
  if (!firstRecorded) return "Chưa phát sinh doanh thu";
  const display = value => localDateKey(value).split("-").reverse().join("/");
  return `Từ ${display(firstRecorded)} đến ${display(to)}`;
});

export function exportReport() {
  const rows = [
    ["Mã đơn", "Ngày", "Khách hàng", "Trạng thái", "Thanh toán", "Tổng tiền"],
  ];
  ordersInRange.value.forEach((o) =>
    rows.push([
      o.id,
      formatDate(o.date),
      o.customer_name,
      o.status,
      o.payment_status,
      o.total,
    ]),
  );
  const csv = rows
    .map((r) =>
      r
        .map((c) => '"' + String(c == null ? "" : c).replace(/"/g, '""') + '"')
        .join(","),
    )
    .join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "bao-cao-don-hang.csv";
  a.click();
  URL.revokeObjectURL(url);
  notify("Đã xuất báo cáo CSV", "success");
}

/* ---------------- DASHBOARD ANALYTICS (chi tiết) ---------------- */
export const validOrdersInRange = computed(() =>
  ordersInRange.value.filter((o) => o.status !== "Đã hủy"),
);
export const avgOrderValue = computed(() => {
  const list = validOrdersInRange.value;
  if (!list.length) return 0;
  return list.reduce((s, o) => s + (Number(o.total) || 0), 0) / list.length;
});
export function buildOrderStatusData() {
  const colorMap = {
    "Chờ xác nhận": "#a5b6c5",
    "Đã xác nhận": "#688ba9",
    "Đang vận chuyển": "#4189bf",
    "Giao hàng thất bại": "#bb8133",
    "Về kho": "#77959f",
    "Đã giao hàng thành công": "#3e8f79",
    "Đã hủy": "#ce6676",
    "Yêu cầu trả hàng": "#b38bd6",
    "Đã hoàn tất trả hàng": "#8068b5",
  };
  const counts = new Map();
  ordersInRange.value.forEach(order => {
    const status = order.status === "Đã nhận hàng" ? "Đã giao hàng thành công" : order.status || "Khác";
    counts.set(status, (counts.get(status) || 0) + 1);
  });
  const labels = [...counts.keys()];
  return {
    labels,
    data: labels.map(label => counts.get(label)),
    colors: labels.map(label => colorMap[label] || "#9ca3af"),
  };
}
export function buildPaymentMethodData() {
  const map = {};
  ordersInRange.value.forEach((o) => {
    const m = o.payment_method || "Khác";
    map[m] = (map[m] || 0) + 1;
  });
  const labels = Object.keys(map);
  return { labels, data: labels.map((l) => map[l]) };
}

export const paymentRevenueSummary = computed(() => {
  const summary = {
    posCash: 0,
    posTransfer: 0,
    webCod: 0,
    webTransfer: 0,
    pos: 0,
    online: 0,
    total: 0,
  };
  revenueOrdersInRange.value.forEach((o) => {
    const channel = getOrderChannel(o);
    const pm = (o.payment_method || "").toLowerCase();
    const isTransfer =
      pm.includes("chuyển khoản") || pm.includes("chuyen khoan");
    const amt = recognizedOrderRevenue(o);

    summary.total += amt;

    if (channel === "Offline") {
      summary.pos += amt;
      if (isTransfer) summary.posTransfer += amt;
      else summary.posCash += amt;
    } else {
      summary.online += amt;
      if (isTransfer) summary.webTransfer += amt;
      else summary.webCod += amt;
    }
  });
  return summary;
});
export const revenuePeriod = ref("day");
export const revenueByPeriod = computed(() => {
  const groups = new Map();
  revenueOrdersInRange.value.forEach(order => {
    const key = localDateKey(revenueDate(order)).slice(0, revenuePeriod.value === "year" ? 4 : revenuePeriod.value === "month" ? 7 : 10);
    if (!key) return;
    if (!groups.has(key)) groups.set(key, { period: key, pos: 0, online: 0, total: 0 });
    const row = groups.get(key), amount = recognizedOrderRevenue(order);
    row[getOrderChannel(order) === "Offline" ? "pos" : "online"] += amount;
    row.total += amount;
  });
  return [...groups.values()].sort((a, b) => b.period.localeCompare(a.period));
});

export const topProductsPeriod = ref("month");
export const topProductsDate = ref(localDateKey(new Date()));
export const topProductsMonth = ref(localDateKey(new Date()).slice(0, 7));
export const topProductsYear = ref(new Date().getFullYear());
export const topProductsList = computed(() => {
  const mode = topProductsPeriod.value;
  const selected = String(mode === "day" ? topProductsDate.value : mode === "month" ? topProductsMonth.value : topProductsYear.value);
  if (!selected) return [];
  const products = new Map();
  db.orders.forEach(order => {
    if (!["Đã giao hàng thành công", "Đã nhận hàng"].includes(order.status)) return;
    const key = localDateKey(order.date).slice(0, mode === "year" ? 4 : mode === "month" ? 7 : 10);
    if (key !== selected) return;
    (order.products || []).forEach(detail => {
      const quantity = Math.max(0, (Number(detail.quantity) || 0) - (Number(detail.historical_returned_quantity) || 0) - (Number(detail.returned_quantity) || 0));
      if (!quantity) return;
      const id = detail.product_id != null ? `id:${detail.product_id}` : `name:${detail.name}`;
      if (!products.has(id)) {
        const product = db.products.find(p => detail.product_id != null ? String(p.id) === String(detail.product_id) : p.name === detail.name);
        products.set(id, { id, name: detail.name || product?.name || "-", quantity: 0, brand: product?.brand || "-" });
      }
      products.get(id).quantity += quantity;
    });
  });
  return [...products.values()].sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name, "vi")).slice(0, 10);
});
export const inventoryByColor = computed(() => {
  const map = {};
  db.inventory.forEach((v) => {
    const key = v.color || "Khác";
    if (!map[key])
      map[key] = { color: key, hex: v.color_hex || "#d1d5db", total: 0 };
    map[key].total += Number(v.stock) || 0;
  });
  return Object.values(map).sort((a, b) => b.total - a.total);
});
export const lowStockList = computed(() =>
  db.inventory
    .filter((v) => Number(v.stock) === 0)
    .sort((a, b) => Number(a.stock) - Number(b.stock)),
);
export const topCustomerByOrders = computed(() => {
  const map = {};
  db.orders.forEach((o) => {
    const key = o.customer_name || o.customer_phone || "Khách lẻ";
    map[key] = (map[key] || 0) + 1;
  });
  const top = Object.entries(map).sort((a, b) => b[1] - a[1])[0];
  return top ? { name: top[0], count: top[1] } : null;
});
export const topCustomerBySpending = computed(() => {
  if (!db.customers.length) return null;
  return [...db.customers].sort(
    (a, b) => (Number(b.spent) || 0) - (Number(a.spent) || 0),
  )[0];
});
export const ratingStats = computed(() => {
  const list = db.reviews || [];
  const dist = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let sum = 0,
    count = 0;
  const prodScore = {};
  list.forEach((r) => {
    const rt = Math.round(Number(r.rating) || 0);
    if (rt >= 1 && rt <= 5) {
      dist[rt]++;
      sum += rt;
      count++;
    }
    if (r.product_name) {
      prodScore[r.product_name] = prodScore[r.product_name] || { sum: 0, n: 0 };
      prodScore[r.product_name].sum += rt;
      prodScore[r.product_name].n++;
    }
  });
  let best = null,
    bestAvg = -1;
  Object.entries(prodScore).forEach(([name, s]) => {
    const a = s.sum / s.n;
    if (a > bestAvg) {
      bestAvg = a;
      best = name;
    }
  });
  return {
    avg: count ? Math.round((sum / count) * 100) / 100 : 0,
    count,
    dist,
    best,
  };
});

/* ---------------- TREND CHART ---------------- */
export const trendMode = ref("day");
export function setTrendMode(mode) {
  trendMode.value = mode;
}
export function buildTrendData() {
  const buckets = new Map();
  const keyLength = trendMode.value === "month" ? 7 : 10;
  ordersInRange.value.forEach(order => {
    const key = localDateKey(order.date).slice(0, keyLength);
    buckets.set(key, (buckets.get(key) || 0) + 1);
  });
  const labels = [...buckets.keys()].sort();
  return { labels, data: labels.map(label => buckets.get(label)) };
}
