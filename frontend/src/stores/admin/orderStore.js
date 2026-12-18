// Danh sách đơn hàng và chuyển trạng thái.
import { ref, computed, reactive } from 'vue';
import { sortOrdersNewestFirst, canonicalAdminOrderStatus } from './paymentStore';
import { db, apiWrite, getDisplayName, notify } from './core';
import { isEmployee } from '@/stores/authStore';
import { isPaymentSettled } from './inventoryStore';
import { refreshOrders } from './data';


/* ---------------- ORDERS ---------------- */
export const orderStatuses = [
  "Chờ xác nhận",
  "Đã xác nhận",
  "Đang vận chuyển",
  "Giao hàng thất bại",
  "Về kho",
  "Đã giao hàng thành công",
  "Đã nhận hàng",
  "Đã hủy",
];
export const orderStatusFilter = ref("Tất cả");
export const filteredOrders = computed(() => {
  const list = sortOrdersNewestFirst(db.orders);
  if (orderStatusFilter.value === "Tất cả") return list;
  return list.filter((o) => o.status === orderStatusFilter.value);
});
export function countByStatus(s) {
  return s === "Tất cả"
    ? db.orders.length
    : db.orders.filter((o) => o.status === s).length;
}
export function getStatusBadgeClass(status) {
  return (
    {
      "Chờ xác nhận": "bg-light text-secondary border",
      "Đã xác nhận": "bg-secondary-subtle text-dark",
      "Đang vận chuyển": "bg-secondary-subtle text-dark",
      "Giao hàng thất bại": "bg-danger-subtle text-danger-emphasis",
      "Về kho": "bg-warning-subtle text-warning-emphasis",
      "Đã giao hàng thành công": "bg-dark text-white",
      "Đã hủy": "bg-light text-danger border",
    }[status] || "bg-light text-secondary border"
  );
}
export function getPaymentBadgeClass(status) {
  return (
    {
      "Đã thanh toán": "bg-dark text-white",
      "Hoàn tiền": "bg-secondary-subtle text-dark",
    }[status] || "bg-light text-secondary border"
  );
}
const orderFlow = {
  "Chờ xác nhận": {
    text: "Duyệt Đơn Hàng",
    next: "Đã xác nhận",
    class: "btn-dark text-white",
  },
  "Đã xác nhận": {
    text: "Giao Vận Chuyển",
    next: "Đang vận chuyển",
    class: "btn-primary text-white",
  },
  "Đang vận chuyển": {
    text: "Xác Nhận Đã Giao",
    next: "Đã giao hàng thành công",
    class: "btn-success text-white",
  },
};
export function getNextAction(status) {
  return orderFlow[status] || null;
}
export async function processOrderFlow(ord) {
  const action = orderFlow[ord.status];
  if (!action) return;
  const prev = ord.status;

  const res = await apiWrite("/orders/" + ord.id + "/status", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: action.next }),
  });

  if (!res.ok) {
     const msg = res.data && res.data.message ? res.data.message : "Lỗi cập nhật trạng thái đơn.";
     throw new Error(msg);
  }

  ord.status = action.next;
  if (res.data?.payment_status) ord.payment_status = res.data.payment_status;
  ord._history = ord._history || [];
  ord._history.push({
    status: action.next,
    date: new Date().toISOString(),
    note: "Cập nhật bởi " + getDisplayName.value,
  });

  notify("Đơn #" + ord.id + ": " + prev + " → " + action.next, "success");
}

export function getDeliveryFailureOptions() {
  return [
    { key: 'retry_delivery', text: 'Khách chưa nghe máy · hẹn giao lại', next: 'Giao hàng thất bại', reason: 'Chưa liên hệ được khách; chờ sắp xếp giao lại.', issueStatus: 'DELIVERY_FAILED', class: 'btn-dark text-white' },
    { key: 'return_warehouse', text: 'Khách bùng hàng · hoàn kho & hủy đơn', warehouseReturn: true, reason: 'Khách không nghe máy / không tiếp tục nhận hàng. Hoàn kho và hủy đơn.', class: 'btn-outline-danger' },
  ].filter(action => !isEmployee.value || !action.warehouseReturn);
}

function isLostDeliveryOrder(o) {
  if (!o) return false;
  if (String(o.stock_issue_status || "").trim().toUpperCase() === "LOST_IN_TRANSIT") return true;
  return /mất hàng|thất lạc|lost/i.test(`${o.stock_issue_reason || ""} ${o.cancel_reason || ""}`);
}

const closedOrderStatuses = new Set([
  "Đã hủy", "Đã giao hàng thành công", "Đã nhận hàng", "Yêu cầu trả hàng", "Đã hoàn tất trả hàng",
]);

export function getOrderActions(o) {
  if (!o || isLostDeliveryOrder(o) || closedOrderStatuses.has(canonicalAdminOrderStatus(o.status))) return [];
  const acts = [];
  const warehouseInspection = isEmployee.value ? [] : [{
    key: "return_warehouse",
    text: "Hoàn kho & hủy đơn",
    warehouseReturn: true,
    class: "btn-outline-danger",
  }];
  const preShipping = ["Chờ xác nhận", "Đã xác nhận"].includes(o.status);
  if (["Về kho", "Giao hàng thất bại"].includes(o.status)) {
    return [{
      key: "reship",
      text: "Giao lại đơn hàng",
      next: "Đang vận chuyển",
      reason: "Shop đã sắp xếp giao lại đơn hàng vào ngày gần nhất.",
      class: "btn-dark text-white",
    }, ...warehouseInspection, { key: "delivery_failed_menu", text: "Đổi hướng xử lý", menu: getDeliveryFailureOptions(), class: "btn-outline-danger" }];
  }
  if (o.status === "Chờ xác nhận")
    acts.push({
      key: "confirm",
      text: "Xác nhận đơn",
      next: "Đã xác nhận",
      class: "btn-dark text-white",
    });
  else if (o.status === "Đã xác nhận")
    acts.push({
      key: "ship",
      text: "Giao vận chuyển",
      next: "Đang vận chuyển",
      class: "btn-dark text-white",
    });
  else if (o.status === "Đang vận chuyển") {
    acts.push({
      key: "complete",
      text: "Giao hàng thành công",
      next: "Đã giao hàng thành công",
      class: "btn-dark text-white",
    });
    acts.push({
      key: "delivery_failed_menu",
      text: "Giao hàng thất bại",
      menu: getDeliveryFailureOptions(),
      class: "btn-outline-danger",
    });
  }
  if (preShipping) acts.push({
    key: "cancel",
    text: "Hủy đơn",
    class: "btn-outline-danger mt-2",
    isCancel: true
  });
  return acts;
}
export async function runOrderAction(o, act) {
  if (!o || !act) return;
  if (act.warehouseReturn) {
    const response = await apiWrite('/orders/' + o.id + '/warehouse-return', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ simple: true, reason: act.reason || '', refund_method: act.refundMethod || 'CASH' }),
    });
    if (!response.ok) throw new Error(response.data?.message || 'Chưa hoàn kho được đơn hàng.');
    await refreshOrders();
    notify('Đã hoàn kho và hủy đơn #' + o.id + (response.data?.refund_method ? '. Đã ghi nhận hoàn tiền.' : '.'), 'success');
    return;
  }
  if (act.isCancel) {
    openCancelModal(o);
    return;
  }
  if (act.next) {
    const res = await apiWrite("/orders/" + o.id + "/status", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: act.next, ...(act.reason ? { reason: act.reason } : {}), ...(act.confirm_lost ? { confirm_lost: true } : {}) }),
    });

    if (!res.ok) {
       const msg = res.data && res.data.message ? res.data.message : "Có lỗi xảy ra khi cập nhật trạng thái.";
       throw new Error(msg);
    }

    const prev = o.status;
    o.status = act.next;
    if (res.data?.stock_deducted) {
      for (const line of o.products || []) {
        const inventoryLine = db.inventory.find((variant) =>
          (line.variant_id != null && String(variant.id) === String(line.variant_id))
          || (String(variant.product_id) === String(line.product_id)
            && String(variant.size || "") === String(line.size || "")
            && String(variant.color || "") === String(line.color || ""))
        );
        if (inventoryLine) {
          inventoryLine.stock = Math.max(0, Number(inventoryLine.stock || 0) - Number(line.quantity || 0));
        }
      }
      o.stock_deducted_at = new Date().toISOString();
    }
    if (res.data?.payment_status) o.payment_status = res.data.payment_status;
    if (act.next === "Đã hủy") {
      o.payment_status = isPaymentSettled(o) ? "Chờ hoàn tiền" : "Đã hủy";
      o.cancel_reason = act.reason || o.cancel_reason;
      if (act.reason && /mất hàng|thất lạc|lost/i.test(act.reason)) {
        o.stock_issue_status = "LOST_IN_TRANSIT";
        o.stock_issue_reason = act.reason;
      }
    }
    if (["Về kho", "Giao hàng thất bại"].includes(act.next)) {
      // Chỉ API kiểm nhận hoàn kho mới được đánh dấu đã hoàn tồn.
      o.stock_issue_status = act.issueStatus || "RETURNED_TO_WAREHOUSE";
      o.stock_issue_reason = act.reason || "";
    }
    if (act.next === "Đang vận chuyển" && ["Về kho", "Giao hàng thất bại"].includes(prev)) {
      o.stock_restored_at = null;
      if (["DELIVERY_FAILED", "RETURNED_TO_WAREHOUSE", "DELIVERY_ACCIDENT"].includes(o.stock_issue_status)) {
        o.stock_issue_status = null;
        o.stock_issue_reason = "";
      }
    }
    o._history = o._history || [];
    o._history.push({
      status: act.next,
      date: new Date().toISOString(),
      note: act.reason || "Cập nhật bởi " + getDisplayName.value,
    });

    const reasonSuffix = act.reason ? " — " + act.reason : "";
    notify("Đơn #" + o.id + ": " + prev + " → " + act.next + reasonSuffix, act.next === "Đã hủy" ? "warning" : "success");
  }
}

export const cancelReasons = [
  "Hết hàng",
  "Lỗi tồn kho cần xử lý",
  "Khách yêu cầu hủy",
  "Sai thông tin đơn",
  "Không liên hệ được khách",
  "Nghi ngờ gian lận",
];
export const cancelModal = reactive({ open: false, order: null, reason: "" });
export function openCancelModal(ord) {
  cancelModal.order = ord;
  cancelModal.reason = "";
  cancelModal.open = true;
}
export async function submitCancelOrder() {
  const ord = cancelModal.order;
  cancelModal.reason = String(cancelModal.reason || "").trim().slice(0, 500);
  if (!ord || !cancelModal.reason) return;

  try {
    cancelModal.busy = true;
    const res = await apiWrite("/orders/" + ord.id + "/status", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "Đã hủy", reason: cancelModal.reason }),
    });

    if (!res.ok) {
       const msg = res.data && res.data.message ? res.data.message : "Lỗi hủy đơn.";
       throw new Error(msg);
    }

    ord.status = "Đã hủy";
    ord.payment_status = isPaymentSettled(ord) ? "Chờ hoàn tiền" : "Đã hủy";
    ord.cancel_reason = cancelModal.reason;
    ord._history = ord._history || [];
    ord._history.push({
      status: "Đã hủy",
      date: new Date().toISOString(),
      note: cancelModal.reason,
    });

    cancelModal.open = false;
    notify("Đã hủy đơn #" + ord.id, "warning");
  } catch (e) {
    notify("Lỗi khi hủy đơn: " + e.message, "error");
  } finally {
    cancelModal.busy = false;
  }
}

export const timelineModal = reactive({
  open: false,
  order: null,
  history: [],
});
export function openOrderTimeline(ord) {
  timelineModal.order = ord;
  const base = [
    { status: "Khởi tạo đơn", date: ord.date, note: "Khách đặt hàng" },
  ];
  timelineModal.history = base.concat(ord._history || []);
  timelineModal.open = true;
}
