// Kênh bán, trạng thái thanh toán và lịch sử đơn.
import { ref, computed, reactive } from 'vue';
import { db } from './core';
import { normalizeStatusText } from '@/stores/orderStore';
import { formatOrderCode } from '@/services/orderCode';
import { isPaymentSettled } from './inventoryStore';


/* ---------------- ĐƠN HÀNG & THANH TOÁN ---------------- */
export const paymentChannel = ref("Online");
export const paymentSearch = ref("");

const ONLINE_HANDLERS = ["online", "web", "website", "system", "hệ thống"];
const POS_HANDLERS = ["pos", "offline", "quay", "quầy", "tại quầy"];

export function getOrderChannel(o) {
  if (!o) return "Online";
  const fromApi = String(o.channel || "").trim().toLowerCase();
  if (fromApi === "offline") return "Offline";
  if (fromApi === "online") return "Online";
  const who = String(o.handled_by || "").trim().toLowerCase();
  if (who && ONLINE_HANDLERS.includes(who)) return "Online";
  if (who && POS_HANDLERS.includes(who)) return "Offline";
  const addr = String(o.customer_address || "").trim();
  const hasRealAddress =
    addr && !/^ch(ư|u)a c(ậ|a)p nh(ậ|a)t/i.test(addr) && addr.length > 5;
  if (hasRealAddress) return "Online";
  if (who) return "Offline";
  const pm = String(o.payment_method || "").toLowerCase();
  if (pm.includes("tiền mặt") || pm === "cash") return "Offline";
  if (String(o.customer_name || "").trim() === "Khách lẻ") return "Offline";
  return "Online";
}

export function orderTimestamp(o) {
  const raw = (o && (o.date || o.created_at)) || null;
  const t = raw ? new Date(raw).getTime() : NaN;
  return isNaN(t) ? -Infinity : t;
}
export function sortOrdersNewestFirst(list) {
  return [...list].sort((a, b) => {
    const diff = orderTimestamp(b) - orderTimestamp(a);
    if (diff) return diff;
    return (Number(b.id) || 0) - (Number(a.id) || 0);
  });
}
export const paymentChannelOrders = computed(() => {
  const q = normalizeStatusText(paymentSearch.value);
  const list = db.orders
    .filter((o) => getOrderChannel(o) === paymentChannel.value)
    .filter(
      (o) =>
        !q ||
        String(o.id).toLowerCase().includes(q) ||
        String(getTrackingCode(o)).toLowerCase().includes(q) ||
        normalizeStatusText(o.customer_name).includes(q) ||
        String(o.customer_phone || "").includes(q),
    );
  return sortOrdersNewestFirst(list);
});
export const paymentTotalCount = computed(() => db.orders.length);
export function countOrdersByChannel(ch) {
  return db.orders.filter((o) => getOrderChannel(o) === ch).length;
}

export function getPaymentMethodPill(pm) {
  const method = normalizeStatusText(typeof pm === "string" ? pm : pm?.name ?? pm?.label ?? pm?.code);
  if (/cod|nhan hang|thu ho/.test(method)) return { code: "Thu hộ", cls: "order-pill--cod" };
  if (/bank|chuyen khoan|vnpay|momo|\bck\b/.test(method))
    return { code: "Chuyển khoản", cls: "order-pill--bank" };
  if (method.includes("tien mat") || method === "cash")
    return { code: "Tiền mặt", cls: "order-pill--cash" };
  return { code: "—", cls: "order-pill--neutral" };
}

const fullRefundPill = { label: "Đã hoàn tiền", cls: "order-pill--refund" };
const partialRefundPill = { label: "Đã hoàn tiền một phần", cls: "order-pill--partial-refund" };
const pendingRefundPill = { label: "Chờ hoàn tiền", cls: "order-pill--waiting" };

function completedRefundPill(order) {
  const refunded = Number(order?.refunded_amount || order?.historical_refund_amount || 0);
  const total = Number(order?.total);
  const payment = normalizeStatusText(order?.payment_status);
  if (["hoan tien", "da hoan tien"].includes(payment) || (total > 0 && refunded >= total)) return fullRefundPill;
  if (refunded > 0 || order?.completed_refunds?.length) return partialRefundPill;
  return null;
}

function hasPendingRefund(order) {
  return Number(order?.pending_refund_amount) > 0 || normalizeStatusText(order?.payment_status) === "cho hoan tien";
}

export function canonicalAdminOrderStatus(value) {
  const raw = String(value || "").trim();
  const normalized = normalizeStatusText(raw);
  return {
    "cho xu ly": "Chờ xác nhận",
    "cho xac nhan": "Chờ xác nhận",
    "pending": "Chờ xác nhận",
    "da xac nhan": "Đã xác nhận",
    "confirmed": "Đã xác nhận",
    "dang van chuyen": "Đang vận chuyển",
    "dang giao": "Đang vận chuyển",
    "shipping": "Đang vận chuyển",
    "shipped": "Đang vận chuyển",
    "giao hang that bai": "Giao hàng thất bại",
    "khong giao duoc hang": "Giao hàng thất bại",
    "delivery failed": "Giao hàng thất bại",
    "delivery failure": "Giao hàng thất bại",
    "ve kho": "Về kho",
    "returned to warehouse": "Về kho",
    "warehouse return": "Về kho",
    "da giao": "Đã giao hàng thành công",
    "da giao hang thanh cong": "Đã giao hàng thành công",
    "delivered": "Đã giao hàng thành công",
    "da nhan hang": "Đã nhận hàng",
    "received": "Đã nhận hàng",
    "hoan thanh": "Đã nhận hàng",
    "hoan tat": "Đã nhận hàng",
    "completed": "Đã nhận hàng",
    "huy": "Đã hủy",
    "huy don": "Đã hủy",
    "da huy": "Đã hủy",
    "cancelled": "Đã hủy",
    "canceled": "Đã hủy",
    "da hoan tat tra hang": "Đã hoàn tất trả hàng",
    "returned": "Đã hoàn tất trả hàng",
  }[normalized] || raw || "Chờ xác nhận";
}

const completedOrderPill = { label: "Hoàn thành", cls: "order-pill--complete" };
const orderStatusPills = {
  "Đã nhận hàng": completedOrderPill,
  "Đã giao hàng thành công": completedOrderPill,
  "Đang vận chuyển": { label: "Đang giao", cls: "order-pill--shipping" },
  "Giao hàng thất bại": { label: "Giao thất bại", cls: "order-pill--cancelled" },
  "Về kho": { label: "Về kho", cls: "order-pill--waiting" },
  "Đã xác nhận": { label: "Đã xác nhận", cls: "order-pill--shipping" },
  "Chờ xác nhận": { label: "Chờ xác nhận", cls: "order-pill--waiting" },
  "Đã hủy": { label: "Đã hủy", cls: "order-pill--cancelled" },
};

export function getOrderStatusPill(o) {
  const status = canonicalAdminOrderStatus(o?.status);
  const refund = completedRefundPill(o);
  if (refund) return refund;
  if (status !== "Đã hủy" && hasPendingRefund(o)) return pendingRefundPill;
  return orderStatusPills[status] || { label: status, cls: "order-pill--neutral" };
}

export function getOrderResolutionReason(o) {
  if (!o) return "";

  const statusKey = normalizeStatusText(o.status);
  const issueKey = String(o.stock_issue_status || "").trim().toUpperCase();
  const cancelled = ["da huy", "cancelled", "canceled"].includes(statusKey)
    || /(^|\s)huy(\s|$)/.test(statusKey);
  const failed = [
    "giao hang that bai", "khong giao duoc hang", "delivery failed",
    "delivery failure", "failed delivery", "ve kho",
    "returned to warehouse", "warehouse return",
  ].includes(statusKey)
    || ["DELIVERY_FAILED", "RETURNED_TO_WAREHOUSE", "DELIVERY_ACCIDENT", "LOST_IN_TRANSIT"].includes(issueKey);
  if (!cancelled && !failed) return "";

  const isGeneric = (value) => {
    const text = String(value || "").trim();
    return !text
      || /^cập nhật (bởi|trạng thái)/i.test(text)
      || /^(đơn\s*(hàng\s*)?(bị\s*)?hủy|cancel(?:led|ed)?)\.?$/i.test(text);
  };
  const history = Array.isArray(o._history) ? o._history : [];
  const targetStatuses = cancelled
    ? ["da huy", "huy", "huy don", "cancelled", "canceled"]
    : ["giao hang that bai", "khong giao duoc hang", "delivery failed", "delivery failure", "failed delivery", "ve kho", "returned to warehouse", "warehouse return"];
  const historyReason = [...history]
    .reverse()
    .filter((item) => targetStatuses.includes(normalizeStatusText(item?.status)))
    .map((item) => item?.note ?? item?.Note ?? "")
    .find((value) => !isGeneric(value));
  const directReason = (cancelled
    ? [o.cancel_reason, o.stock_issue_reason]
    : [o.stock_issue_reason, o.cancel_reason]
  ).map((value) => String(value || "").trim()).find((value) => !isGeneric(value));
  if (directReason) return directReason;
  if (historyReason) return String(historyReason).trim();

  if (issueKey === "LOST_IN_TRANSIT") return "Mất hàng khi vận chuyển - hủy đơn, không hoàn kho.";
  if (issueKey === "DELIVERY_ACCIDENT") return "Tai nạn / trục trặc trong quá trình vận chuyển; cửa hàng đang kiểm tra kiện hàng.";
  if (issueKey === "RETURNED_TO_WAREHOUSE") return "Khách không bắt máy / không nhận hàng, kiện đã về kho.";
  if (issueKey === "DELIVERY_FAILED") return "Giao hàng thất bại, cần kiểm tra lại hành trình vận chuyển.";
  return cancelled ? "Đơn cũ chưa lưu lý do hủy." : "Chưa có ghi chú nguyên nhân giao thất bại.";
}

export function getTrackingCode(o) {
  return o?.order_code || o?.tracking_code || formatOrderCode(o?.id, o?.date);
}
export function getShipperCode(o) {
  return "SHIP-" + String(o.id);
}

export const orderDetail = reactive({ open: false, order: null });
export function openOrderDetail(o) {
  orderDetail.order = o;
  orderDetail.open = true;
}
export function closeOrderDetail() {
  orderDetail.open = false;
  orderDetail.order = null;
}

export function buildOrderHistory(order) {
  if (!order) return [];
  const history = order._history || [];
  const status = canonicalAdminOrderStatus(order.status);
  const occurred = new Set(history.map(entry => canonicalAdminOrderStatus(entry.status)));
  occurred.add(status);
  const findDate = (value) => history.find(entry => canonicalAdminOrderStatus(entry.status) === value)?.date || null;
  const cancelled = status === "Đã hủy";
  const warehouseReturned = occurred.has("Về kho");
  const deliveryFailed = occurred.has("Giao hàng thất bại")
    || ["DELIVERY_FAILED", "RETURNED_TO_WAREHOUSE", "DELIVERY_ACCIDENT", "LOST_IN_TRANSIT"].includes(order.stock_issue_status);
  const deliveredAt = order.delivered_at || findDate("Đã giao hàng thành công")
    || order.received_confirmed_at || findDate("Đã nhận hàng");
  const delivered = Boolean(deliveredAt) || ["Đã giao hàng thành công", "Đã nhận hàng", "Đã hoàn tất trả hàng"]
    .some(value => occurred.has(value));
  const shippingAt = findDate("Đang vận chuyển");
  const confirmedAt = findDate("Đã xác nhận");
  const shipped = occurred.has("Đang vận chuyển") || deliveryFailed || warehouseReturned || delivered;
  const confirmed = occurred.has("Đã xác nhận") || shipped;

  const method = getPaymentMethodPill(order.payment_method).code;
  const isBank = method === "Chuyển khoản";
  const isCod = method === "Thu hộ";
  const atCounter = getOrderChannel(order) === "Offline";
  const refund = completedRefundPill(order);
  const paidAt = order.payment_confirmed_at || history.find(entry => {
    const paymentStatus = normalizeStatusText(entry.status);
    const note = normalizeStatusText(entry.note);
    return ["da thanh toan", "thanh toan thanh cong"].includes(paymentStatus)
      || (note.startsWith("[payment_status]") && note.endsWith("-> da thanh toan"));
  })?.date || (isCod && delivered ? deliveredAt : null);
  // Hoàn tiền thay đổi số dư, còn mốc thu tiền là một sự kiện đã xảy ra.
  const paid = Boolean(paidAt || refund) || isPaymentSettled(order) || (isCod && delivered);
  const paymentLabel = isCod ? (paid ? "Đã thu hộ" : "Thu hộ (COD)")
    : isBank ? (paid ? "Đã chuyển khoản" : "Chuyển khoản")
      : (paid ? "Đã thu tiền mặt" : method);
  const paymentStep = {
    key: "payment", label: paymentLabel, icon: isBank ? "icon-bank" : "icon-cash-coin",
    done: paid, date: paidAt, tone: "payment",
  };

  const steps = [
    { key: "created", label: "Tạo đơn hàng", icon: "icon-cart-plus", done: true, date: order.date },
  ];
  if (atCounter || isBank) steps.push(paymentStep);
  if (!atCounter) {
    if (!cancelled || confirmed) steps.push({
      key: "confirmed", label: "Xác nhận đơn", icon: "icon-check2-circle", done: confirmed, date: confirmedAt,
    });
    if (!cancelled || shipped) steps.push({
      key: "shipping", label: warehouseReturned && status === "Đang vận chuyển" ? "Đang giao lại" : "Đang giao hàng",
      icon: "icon-truck", done: shipped, date: shippingAt,
    });
    if (deliveryFailed) steps.push({
      key: "failed", label: "Giao hàng thất bại", icon: "icon-exclamation-triangle",
      done: true, date: findDate("Giao hàng thất bại"), tone: "cancelled",
    });
    if (warehouseReturned) steps.push({
      key: "warehouse", label: "Về kho", icon: "icon-box-seam", done: true, date: findDate("Về kho"),
    });
    if (isCod && (!cancelled || paid)) steps.push(paymentStep);
  }
  if (!cancelled || delivered) steps.push({
    key: "delivered", label: atCounter ? "Hoàn thành" : "Giao hàng thành công",
    icon: "icon-box-seam", done: delivered, date: deliveredAt, tone: "delivery",
  });
  if (cancelled) steps.push({
    key: "cancelled", label: "Đã hủy", icon: "icon-x-circle", done: true, date: findDate("Đã hủy"), tone: "cancelled",
  });
  if (refund) {
    const refundDate = (order.completed_refunds || []).reduce((latest, item) => {
      if (!item.completed_at) return latest;
      return !latest || orderTimestamp({ date: item.completed_at }) > orderTimestamp({ date: latest })
        ? item.completed_at : latest;
    }, null);
    steps.push({
      key: "refunded", label: refund.label, icon: "icon-arrow-counterclockwise", done: true, date: refundDate, tone: "refund",
    });
  }
  if (hasPendingRefund(order)) steps.push({
    key: "pending-refund", label: pendingRefundPill.label, icon: "icon-arrow-counterclockwise", done: false, date: null,
  });
  return steps;
}
