<!-- Mục đích: Theo dõi đơn online và tại quầy, xem chi tiết và in hóa đơn. -->
<script setup>
import { computed, nextTick, reactive, ref, watch } from "vue";
import AdminIcon from "../components/AdminIcon.vue";
import { isOrderInProgress } from "@/services/orderQueue";
import OrderDetail from "../components/OrderDetail.vue";
import {
  paymentChannel,
  paymentSearch,
  paymentChannelOrders,
  sortOrdersNewestFirst,
  paymentTotalCount,
  countOrdersByChannel,
  getPaymentMethodPill,
  getOrderStatusPill,
  getTrackingCode,
  orderDetail,
  openOrderDetail,
  closeOrderDetail,
  getOrderActions,
  isPaymentSettled,
  runOrderAction,
  formatDate,
  formatPrice,
  notify,
} from "../adminStore";

const channels = [
  { key: "Online", label: "Online", icon: "globe" },
  { key: "Offline", label: "Tại quầy", icon: "shop" },
];
const queueView = ref(null);
const statusFilter = ref("");
const paymentList = ref(null);

// Chọn hàng chờ một lần khi đã có dữ liệu. Giữ nguyên thẻ khi đơn cập nhật trực tiếp.
watch(paymentChannelOrders, (orders) => {
  if (!queueView.value && orders.length) {
    queueView.value = !paymentSearch.value.trim() && orders.some(isOrderInProgress) ? "ACTIVE" : "ALL";
  }
}, { immediate: true });

watch([queueView, statusFilter, paymentSearch, paymentChannel], () => {
  const content = paymentList.value?.closest(".admin-content");
  if (content) content.scrollTop = 0;
});

function selectChannel(key) {
  if (paymentChannel.value === key) return;
  statusFilter.value = "";
  queueView.value = null;
  paymentChannel.value = key;
}

const statusOptions = computed(() => {
  const labels = new Set(paymentChannelOrders.value.map(order => getOrderStatusPill(order).label));
  if (statusFilter.value) labels.add(statusFilter.value);
  return [...labels].sort((a, b) => a.localeCompare(b, "vi"));
});
const filteredOrders = computed(() => !statusFilter.value
  ? paymentChannelOrders.value
  : paymentChannelOrders.value.filter(order => getOrderStatusPill(order).label === statusFilter.value));
const queues = computed(() => {
  const active = [], history = [];
  for (const order of filteredOrders.value) {
    (isOrderInProgress(order) ? active : history).push(order);
  }
  // Hàng chờ theo ngày tạo từ cũ đến mới. Hai thẻ còn lại giữ thứ tự mới nhất trước.
  return { ALL: filteredOrders.value, ACTIVE: sortOrdersNewestFirst(active).reverse(), HISTORY: history };
});
const views = [
  { key: "ALL", label: "Tất cả" },
  { key: "ACTIVE", label: "Đang xử lý" },
  { key: "HISTORY", label: "Đã kết thúc" },
];
const displayedOrders = computed(() => queues.value[queueView.value || "ALL"]);
const rows = computed(() => displayedOrders.value.map(order => ({
  order,
  code: getTrackingCode(order),
  status: getOrderStatusPill(order),
  method: getPaymentMethodPill(order.payment_method),
})));
const methodIcons = { "Thu hộ": "icon-truck", "Chuyển khoản": "icon-bank", "Tiền mặt": "icon-cash-stack" };

function clearFilters() {
  paymentSearch.value = "";
  statusFilter.value = "";
}

let listScroll = 0;
let openedId = null;
async function showOrder(order) {
  const content = paymentList.value?.closest(".admin-content");
  listScroll = content?.scrollTop || 0;
  openedId = order.id;
  openOrderDetail(order);
  await nextTick();
  if (content) content.scrollTop = 0;
}

async function backToList() {
  closeOrderDetail();
  await nextTick();
  const content = paymentList.value?.closest(".admin-content");
  if (content) content.scrollTop = listScroll;
  const opener = paymentList.value?.querySelector(`[data-order-id="${openedId}"]`);
  (opener || paymentList.value?.querySelector(".payments-scope [aria-pressed=true]"))?.focus({ preventScroll: true });
}

const actionableCount = computed(
  () =>
    displayedOrders.value.filter((order) =>
      order.active_return_count > 0 || order.pending_refund_amount > 0 || getOrderActions(order).some(
        (action) => !action.isCancel,
      ),
    ).length,
);

const transitionConfirm = reactive({
  open: false,
  order: null,
  action: null,
  busy: false,
  refundMethod: 'CASH',
});

const confirmPanel = ref(null);
let previousFocus = null;

watch(
  () => transitionConfirm.open,
  async (open) => {
    if (open) {
      previousFocus = document.activeElement;
      await nextTick();
      confirmPanel.value?.focus();
    } else if (previousFocus?.isConnected) {
      await nextTick();
      previousFocus.focus();
    }
  },
);

function onConfirmKeydown(event) {
  if (event.key === "Escape") {
    event.preventDefault();
    closeTransitionConfirm();
    return;
  }
  if (event.key !== "Tab") return;
  const controls = [
    ...(confirmPanel.value?.querySelectorAll("button:not([disabled]), input:not([disabled]), textarea:not([disabled])") || []),
  ];
  if (!controls.length) {
    event.preventDefault();
    return;
  }
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (
    document.activeElement === confirmPanel.value ||
    (event.shiftKey && document.activeElement === first)
  ) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function requestOrderAction(order, action) {
  if (!order || !action || transitionConfirm.busy) return;
  if (action.isCancel) {
    runOrderAction(order, action);
    return;
  }
  transitionConfirm.order = order;
  transitionConfirm.action = action;
  transitionConfirm.refundMethod = getPaymentMethodPill(order.payment_method).code === "Chuyển khoản" ? "BANK" : "CASH";
  transitionConfirm.open = true;
}

function closeTransitionConfirm() {
  if (transitionConfirm.busy) return;
  transitionConfirm.open = false;
  transitionConfirm.order = null;
  transitionConfirm.action = null;
}

async function confirmTransition() {
  if (
    !transitionConfirm.order ||
    !transitionConfirm.action ||
    transitionConfirm.busy
  )
    return;
  transitionConfirm.busy = true;
  try {
    await runOrderAction(transitionConfirm.order, { ...transitionConfirm.action, refundMethod: transitionConfirm.refundMethod });
    transitionConfirm.open = false;
    transitionConfirm.order = null;
    transitionConfirm.action = null;
  } catch (e) {
    notify("Lỗi: " + e.message, "error");
  } finally {
    transitionConfirm.busy = false;
  }
}

function chooseFailureResolution(option) {
  const menuAction = transitionConfirm.action;
  if (!menuAction || !Array.isArray(menuAction.menu) || transitionConfirm.busy)
    return;
  transitionConfirm.action = option;
}

function transitionMessage() {
  const order = transitionConfirm.order;
  const action = transitionConfirm.action;
  if (!order || !action) return "";
  if (action.warehouseReturn) return isPaymentSettled(order)
    ? 'Xác nhận khách không tiếp tục nhận hàng? Hệ thống hoàn toàn bộ số lượng của đơn về kho, hủy đơn và ghi nhận khoản hoàn theo hình thức đã chọn.'
    : 'Xác nhận khách không tiếp tục nhận hàng? Hệ thống hoàn toàn bộ số lượng của đơn về kho và hủy đơn. Đơn chưa thu tiền không phát sinh hoàn tiền.';
  if (action.key === "reship") return `Xác nhận giao lại đơn #${order.id}? Hệ thống giữ nguyên phần hàng đã xuất.`;
  if (action.key === "delivery_failed_menu") {
    return `Chọn hướng xử lý cho đơn #${order.id}. Bạn sẽ kiểm tra và xác nhận trước khi hệ thống cập nhật.`;
  }
  if (action.key === 'retry_delivery') return `Giữ đơn #${order.id} ở trạng thái giao thất bại để liên hệ và giao lại. Hàng vẫn thuộc kiện đã xuất; chưa cộng tồn kho và chưa ghi doanh thu.`;
  return `Bạn chắc chắn muốn chuyển đơn #${order.id} từ “${order.status}” sang “${action.next}”?`;
}
</script>

<template>
  <div class="fade-in payments-page">
    <!-- ================= DANH SÁCH ================= -->
    <div v-if="!orderDetail.open" ref="paymentList" class="payments-list">
      <header class="admin-page-head payments-heading">
        <div class="payments-title">
          <h1>Đơn hàng &amp; thanh toán</h1>
          <span class="payments-count">
            {{ paymentTotalCount }} đơn
            <span v-if="actionableCount" class="payments-urgent">{{ actionableCount }} cần xử lý ngay</span>
          </span>
        </div>
        <div class="payments-channels" role="group" aria-label="Kênh bán hàng">
          <button v-for="channel in channels" :key="channel.key" type="button"
            :aria-pressed="paymentChannel === channel.key" @click="selectChannel(channel.key)">
            <AdminIcon :name="channel.icon" />
            {{ channel.label }}
            <span>{{ countOrdersByChannel(channel.key) }}</span>
          </button>
        </div>
      </header>

      <div class="admin-surface payments-list-panel">
        <div class="payments-toolbar">
          <div class="payments-scope" role="group" aria-label="Phạm vi đơn hàng">
            <button v-for="view in views" :key="view.key" type="button"
              :aria-pressed="(queueView || 'ALL') === view.key" @click="queueView = view.key">
              {{ view.label }}
              <span>{{ queues[view.key].length }}</span>
            </button>
          </div>
          <div class="payments-filters">
            <label class="payments-search">
              <AdminIcon name="search" />
              <input v-model="paymentSearch" type="search" class="sg-input"
                aria-label="Tìm theo mã đơn, tên hoặc số điện thoại" placeholder="Tìm mã đơn, tên hoặc SĐT" />
            </label>
            <label class="payments-filter" :class="{ 'has-filter': statusFilter }">
              <i class="icon icon-funnel" aria-hidden="true"></i>
              <select v-model="statusFilter" class="sg-input" aria-label="Lọc trạng thái đơn hàng" :title="statusFilter || 'Tất cả trạng thái'">
                <option value="">{{ statusFilter ? 'Mọi trạng thái' : 'Trạng thái' }}</option>
                <option v-for="label in statusOptions" :key="label" :value="label">{{ label }}</option>
              </select>
              <AdminIcon name="chevron-down" />
            </label>
          </div>
        </div>

        <span class="sr-only" role="status">Đang hiển thị {{ displayedOrders.length }} đơn hàng</span>
        <div v-if="!rows.length" class="payments-empty">
          <AdminIcon name="receipt" />
          <strong>{{ paymentSearch.trim() || statusFilter ? "Không tìm thấy đơn phù hợp" :
            queueView === 'ACTIVE' ? "Không có đơn đang xử lý" : "Chưa có đơn hàng trong mục này" }}</strong>
          <button v-if="filteredOrders.length" type="button" @click="queueView = 'ALL'">Xem tất cả ({{ filteredOrders.length }})</button>
          <button v-else-if="paymentSearch.trim() || statusFilter" type="button" @click="clearFilters">Xóa bộ lọc</button>
        </div>
        <table v-else class="table payments-table admin-data-table" aria-label="Bảng đơn hàng">
          <colgroup>
            <col class="payments-col-code">
            <col class="payments-col-date">
            <col class="payments-col-method">
            <col class="payments-col-status">
            <col class="payments-col-total">
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Mã đơn hàng</th>
              <th scope="col">Thời gian tạo</th>
              <th scope="col">Phương thức</th>
              <th scope="col">Trạng thái</th>
              <th scope="col" class="text-end">Tổng tiền</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="({ order, code, method, status }, index) in rows" :key="order.id"
              :class="{ 'queue-next': index === 0 && queueView === 'ACTIVE' }"
              @click="showOrder(order)">
              <td class="payments-code">
                <button type="button" class="payments-open-order" :data-order-id="order.id"
                  :aria-label="'Mở đơn ' + code" @click.stop="showOrder(order)">{{ code }}</button>
                <span v-if="order.address_changed" class="order-note">
                  <i class="icon icon-geo-alt" aria-hidden="true"></i>Đã đổi địa chỉ
                </span>
                <span v-if="order.stock_issue_status === 'NEEDS_REVIEW'" class="order-note stock-alert">
                  <i class="icon icon-exclamation-triangle" aria-hidden="true"></i>Cần xử lý tồn kho
                </span>
              </td>
              <td class="payments-date">{{ formatDate(order.date) }}</td>
              <td class="payments-method">
                <span><i v-if="methodIcons[method.code]" class="icon" :class="methodIcons[method.code]" aria-hidden="true"></i>{{ method.code }}</span>
              </td>
              <td class="payments-state">
                <span class="order-pill" :class="status.cls">{{ status.label }}</span>
              </td>
              <td class="payments-total text-end">
                <span>{{ formatPrice(order.total) }}<AdminIcon name="chevron" /></span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <OrderDetail
      v-else-if="orderDetail.order"
      :order="orderDetail.order"
      :busy="transitionConfirm.open || transitionConfirm.busy"
      @back="backToList"
      @action="requestOrderAction"
    />

    <Teleport to="body">
      <div
        v-if="transitionConfirm.open"
        class="admin-overlay payment-confirm-overlay"
        role="dialog"
        aria-modal="true"
        aria-labelledby="transition-confirm-title"
        aria-describedby="transition-confirm-description"
        :aria-busy="transitionConfirm.busy"
        @click.self="closeTransitionConfirm"
        @keydown="onConfirmKeydown"
      >
        <div ref="confirmPanel" class="payment-confirm-panel" tabindex="-1">
          <h6
            id="transition-confirm-title"
            class="font-bold text-gray-900 mb-2"
          >
            Xác nhận chuyển trạng thái
          </h6>
          <p
            id="transition-confirm-description"
            class="text-gray-600 text-sm mb-4"
            v-text="transitionMessage()"
          ></p>
          <label v-if="transitionConfirm.action?.warehouseReturn && isPaymentSettled(transitionConfirm.order)" class="payment-refund-method">Hình thức hoàn tiền<select v-model="transitionConfirm.refundMethod"><option value="CASH">Tiền mặt</option><option value="BANK">Chuyển khoản</option></select></label>
          <div v-if="transitionConfirm.action?.menu" class="grid gap-2 mb-3">
            <button
              v-for="option in transitionConfirm.action.menu"
              :key="option.key"
              type="button"
              class="btn btn-sm font-medium text-start"
              style="border-radius: 4px"
              :class="option.class"
              :disabled="transitionConfirm.busy"
              @click="chooseFailureResolution(option)"
            >
              {{ option.text }}
            </button>
            <div class="flex justify-end mt-1">
              <button
                type="button"
                class="btn btn-sm btn-white border border-dark text-gray-900 px-3"
                :disabled="transitionConfirm.busy"
                @click="closeTransitionConfirm"
              >
                Hủy bỏ
              </button>
            </div>
          </div>
          <div
            v-if="!transitionConfirm.action?.menu"
            class="flex justify-end gap-2 payment-confirm-actions"
          >
            <button
              type="button"
              class="btn btn-sm btn-white border border-dark text-gray-900 px-3"
              :disabled="transitionConfirm.busy"
              @click="closeTransitionConfirm"
            >
              Hủy bỏ
            </button>
            <button
              type="button"
              class="btn btn-sm btn-dark text-white px-3"
              :disabled="transitionConfirm.busy"
              @click="confirmTransition"
            >
              <span
                v-if="transitionConfirm.busy"
                class="sg-spinner sg-spinner sg-spinner-sm mr-1"
                aria-hidden="true"
              ></span>
              <span
                v-text="
                  transitionConfirm.busy
                    ? 'Đang cập nhật...'
                    : transitionConfirm.action?.warehouseReturn ? 'Xác nhận hoàn kho & hủy đơn' : 'Xác nhận chuyển'
                "
              ></span>
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.payment-refund-method{display:grid;gap:8px;font-size:12px;color:#7d8797;margin-bottom:20px}.payment-refund-method select{padding:10px;border:1px solid #dce3ed;border-radius:8px;font:inherit;color:#263247;background:#fff}
.payments-page { min-width: 0; }
.payments-list { container: orders / inline-size; }
.payments-list .payments-heading { margin-bottom: 14px; gap: 10px; }
.payments-title, .payments-channels, .payments-channels button, .payments-scope,
.payments-scope button, .payments-filters, .payments-toolbar {
  display: flex;
  align-items: center;
}
.payments-title { flex-wrap: wrap; gap: 6px 12px; }
.payments-list .payments-title h1 { font-size: clamp(23px, 2vw, 30px); }
.payments-count { font-size: 12px; font-weight: 500; color: var(--admin-muted); }
.payments-urgent { color: var(--admin-warning); }
.payments-urgent::before { content: "·"; margin-inline: 6px 9px; }
.payments-channels {
  padding: 3px;
  background: #e9e9ed;
  border-radius: 10px;
  gap: 2px;
}
.payments-channels button, .payments-scope button {
  justify-content: center;
  gap: 7px;
  padding: 0 12px;
  border-radius: 7px;
  font-size: 13px;
  font-weight: 550;
  color: var(--admin-muted);
  white-space: nowrap;
  cursor: pointer;
}
.payments-channels button { min-height: 33px; }
.payments-channels button svg { width: 16px; height: 16px; }
.payments-channels button span { font-size: 12px; font-variant-numeric: tabular-nums; }
.payments-channels button:hover, .payments-scope button:hover { color: var(--admin-accent-dark); }
.payments-channels button[aria-pressed=true] {
  background: var(--admin-panel);
  color: var(--admin-accent-dark);
  box-shadow: 0 1px 4px rgb(29 30 49 / 12%);
}

.payments-list-panel {
  --toolbar-height: 58px;
  --admin-table-edge: 18px;
  --admin-table-cell: 10px;
}
.payments-toolbar {
  position: sticky;
  top: calc(0px - var(--admin-gutter));
  z-index: 3;
  justify-content: space-between;
  gap: 12px;
  min-height: var(--toolbar-height);
  padding-inline: var(--admin-table-edge);
  border-radius: var(--admin-radius-panel) var(--admin-radius-panel) 0 0;
  background: var(--admin-panel);
  box-shadow: 0 1px 0 var(--admin-line);
}
.payments-scope { gap: 22px; }
.payments-scope button {
  position: relative;
  min-height: var(--toolbar-height);
  padding-inline: 1px;
  border-radius: 0;
}
.payments-scope button span {
  min-width: 21px;
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--admin-canvas);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.payments-scope button[aria-pressed=true] { color: var(--admin-accent-dark); font-weight: 650; }
.payments-scope button[aria-pressed=true]::after {
  content: "";
  position: absolute;
  inset: auto 0 -1px;
  height: 3px;
  background: var(--admin-accent);
  border-radius: 3px 3px 0 0;
}
.payments-scope button[aria-pressed=true] span { background: var(--admin-accent-soft); }
.payments-filters { flex: 0 1 422px; min-width: 0; gap: 9px; }
.payments-search, .payments-filter { position: relative; min-width: 0; }
.payments-search { flex: 1; }
.payments-filter { width: 134px; }
.payments-filter.has-filter { width: min(49%, 200px); }
.payments-filters :is(svg, .icon) {
  position: absolute;
  top: 50%;
  left: 11px;
  transform: translateY(-50%);
  color: var(--admin-muted);
  width: 16px;
  height: 16px;
  font-size: 16px;
  pointer-events: none;
}
.payments-filters .payments-filter svg { left: auto; right: 10px; }
.payments-filters .sg-input { padding: 7px 10px 7px 34px; min-height: 36px; font-size: 12px; }
.payments-filter select.sg-input {
  appearance: none;
  padding-right: 29px;
  text-overflow: ellipsis;
  cursor: pointer;
}
.payments-filter.has-filter select { border-color: var(--admin-accent-line); color: var(--admin-accent-dark); background: var(--admin-accent-soft); }
.payments-filter option { background: white; color: var(--admin-ink); }
.payments-empty {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 60px 16px;
  text-align: center;
  font-size: 14px;
}
.payments-empty svg { width: 30px; height: 30px; color: var(--admin-muted); }
.payments-empty button { color: var(--admin-accent); cursor: pointer; font-size: 13px; text-decoration: underline; text-underline-offset: 3px; }

.payments-list .payments-table { border-collapse: separate; border-spacing: 0; }
.payments-col-code { width: 28%; }
.payments-col-date { width: 19%; }
.payments-col-method { width: 17%; }
.payments-col-status { width: 18%; }
.payments-col-total { width: 18%; }
.payments-list .payments-table thead tr th {
  position: sticky;
  top: calc(var(--toolbar-height) - var(--admin-gutter));
  z-index: 2;
  padding-block: 9px;
  font-size: 12px;
  letter-spacing: 0;
  text-transform: none;
}
.payments-table thead th:last-child { padding-right: calc(var(--admin-table-edge) + 30px); }
.payments-table tbody tr { cursor: pointer; }
.payments-table tbody tr td {
  height: 49px;
  padding-block: 7px;
  border-bottom-color: #ededf1;
}
.payments-table tbody tr:last-child td:first-child { border-bottom-left-radius: var(--admin-radius-panel); }
.payments-table tbody tr:last-child td:last-child { border-bottom-right-radius: var(--admin-radius-panel); }
.payments-table tbody tr:is(:hover, :focus-within) td { background: #f7f7fc; }
.payments-table .queue-next td:first-child { box-shadow: inset 3px 0 var(--admin-accent); }
.payments-open-order {
  max-width: 100%;
  scroll-margin-block: 120px 16px;
  color: var(--admin-accent-dark);
  font-size: 13px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  text-align: left;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.payments-table tbody tr:hover .payments-open-order { text-decoration: underline; text-underline-offset: 3px; }
.order-note {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--admin-warning);
  font-size: 11px;
  line-height: 1.35;
  white-space: nowrap;
}
.order-note::before { content: ""; width: 4px; }
.order-note .icon { font-size: 13px; }
.order-note.stock-alert { color: var(--admin-danger); }
.payments-date { font-size: 12px; color: var(--admin-muted); font-variant-numeric: tabular-nums; word-spacing: 3px; }
.payments-method span, .payments-total span { display: flex; align-items: center; gap: 7px; }
.payments-method .icon { font-size: 16px; color: var(--admin-muted); }
.payments-table .order-pill {
  gap: 6px;
  max-width: 100%;
  border: none;
  padding: 4px 9px;
  border-radius: 20px;
  font-size: 12px;
  font-weight: 550;
  white-space: normal;
}
.payments-table .order-pill::before { content: ""; flex: 0 0 6px; height: 6px; border-radius: 50%; background: currentColor; }
.payments-table .order-pill--complete::before { background: #358166; }
.payments-table .order-pill--cancelled { background: #fff0f2; }
.payments-total span { justify-content: flex-end; gap: 14px; font-weight: 650; font-variant-numeric: tabular-nums; }
.payments-total svg { width: 16px; height: 16px; color: #888994; flex-shrink: 0; }
.payments-table tbody tr:hover .payments-total svg { color: var(--admin-accent-dark); }

@container orders (min-width: 861px) {
  .payments-open-order, .payments-total span { font-size: 14px; }
  .payments-date { font-size: 13px; }
}
@container orders (max-width: 860px) {
  .payments-list-panel { --admin-table-edge: 14px; --admin-table-cell: 7px; }
  .payments-scope { gap: 14px; }
  .payments-scope button { gap: 4px; font-size: 12px; }
  .payments-filter { width: 114px; }
  .payments-filters .payments-filter .icon { display: none; }
  .payments-filter select.sg-input { padding-left: 10px; }
  .payments-col-code { width: 25%; }
  .payments-col-date { width: 20%; }
  .payments-col-method { width: 18%; }
  .payments-col-total { width: 19%; }
  .payments-method span { gap: 5px; font-size: 12px; }
  .payments-total span { gap: 6px; }
  .payments-table thead th:last-child { padding-right: calc(var(--admin-table-edge) + 22px); }
  .order-note::before { display: none; }
}
@container orders (max-width: 690px) {
  .payments-list .payments-heading { margin-bottom: 10px; }
  .payments-title { width: 100%; gap: 4px 10px; }
  .payments-list .payments-title h1 { font-size: 21px; }
  .payments-channels { width: 100%; }
  .payments-channels button { flex: 1; min-height: 35px; }
  .payments-list-panel { --toolbar-height: 44px; }
  .payments-toolbar { display: block; padding: 0 12px 11px; }
  .payments-scope { justify-content: space-between; gap: 4px; margin-bottom: 11px; border-bottom: 1px solid var(--admin-line); }
  .payments-filters { gap: 7px; }
  .payments-filter { width: 110px; }
  .payments-filters .sg-input { min-height: 38px; }
  .payments-table colgroup { display: none; }
  .payments-table thead { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden; }
  .payments-table, .payments-table tbody { display: block; }
  .payments-table tbody tr {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas: "code total" "date state" "method state";
    align-items: center;
    gap: 4px 8px;
    padding: 12px 14px;
    border-bottom: 1px solid var(--admin-line);
  }
  .payments-table tbody tr:last-child { border-bottom: none; }
  .payments-table tbody tr:is(:hover, :focus-within) { background: #f7f7fc; }
  .payments-table tbody tr td { height: auto; padding: 0; border: none; }
  .payments-table .queue-next td:first-child { box-shadow: none; }
  .payments-table .queue-next { box-shadow: inset 3px 0 var(--admin-accent); }
  .payments-code { grid-area: code; }
  .payments-open-order { display: block; }
  .payments-date { grid-area: date; }
  .payments-method { grid-area: method; }
  .payments-state { grid-area: state; justify-self: end; max-width: 132px; }
  .payments-table .order-pill { font-size: 11px; padding-inline: 8px; }
  .payments-total { grid-area: total; }
  .payments-total span { gap: 3px; }
}
@container orders (max-width: 360px) {
  .payments-scope button { font-size: 11px; }
  .payments-scope button span { min-width: 16px; padding-inline: 3px; font-size: 10px; }
  .payments-filter { width: 100px; }
  .payments-filters .payments-search svg { display: none; }
  .payments-search .sg-input { padding-left: 9px; }
  .payments-table tbody tr { padding-inline: 10px; gap: 3px 6px; }
  .payments-state { max-width: 110px; }
  .payments-open-order, .payments-total span { font-size: 12px; }
  .payments-total svg { display: none; }
}

.payment-confirm-overlay {
  position: fixed;
  inset: 0;
  z-index: 2050;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100dvh;
  padding: 20px;
  overflow-y: auto;
  background: rgb(14 14 14 / 55%);
  backdrop-filter: blur(3px);
  color: #0e0e0e;
  font-family: "Be Vietnam Pro", system-ui, sans-serif;
}
.payment-confirm-panel {
  width: 100%;
  max-width: 460px;
  max-height: calc(100dvh - 40px);
  overflow-y: auto;
  padding: 26px;
  border: 1px solid #e5e5e5;
  border-radius: 12px;
  background: #fff;
  box-shadow: 0 20px 70px rgb(14 14 14 / 20%);
}
.payment-confirm-panel:focus {
  outline: none;
}
.payment-confirm-panel h6 {
  font-size: 17px;
  line-height: 1.5;
}
.payment-confirm-panel p {
  font-size: 13px;
  line-height: 1.8;
}
.payment-confirm-panel .btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 0;
  min-height: 38px;
  padding: 9px 13px;
  border: 1px solid #e5e5e5;
  border-radius: 8px !important;
  background: #fff;
  color: #404040;
  font:
    600 12px/1.5 "Be Vietnam Pro",
    system-ui,
    sans-serif;
  white-space: normal;
  cursor: pointer;
}
.payment-confirm-panel .btn.text-start {
  justify-content: flex-start;
  text-align: left;
}
.payment-confirm-panel .btn:hover:not(:disabled) {
  background: #f7f7f8;
  border-color: #bfbfc4;
}
.payment-confirm-panel :is(.btn-dark, .btn-primary) {
  background: var(--admin-accent);
  border-color: var(--admin-accent);
  color: #fff;
}
.payment-confirm-panel :is(.btn-dark, .btn-primary):hover:not(:disabled) {
  background: var(--admin-accent-dark);
  border-color: var(--admin-accent-dark);
}
.payment-confirm-panel :is(.btn-outline-dark, .btn-outline-danger) {
  border-color: var(--admin-accent-line);
  color: var(--admin-accent);
}
.payment-confirm-panel :is(.btn-outline-dark, .btn-outline-danger):hover:not(:disabled) {
  background: var(--admin-accent-soft);
  border-color: var(--admin-muted);
}
.payment-confirm-panel .btn:disabled {
  cursor: wait;
  opacity: 0.5;
}
.payment-confirm-panel .btn:focus-visible {
  outline: 2px solid var(--admin-accent);
  outline-offset: 3px;
}
.payment-confirm-panel .btn-dark .sg-spinner {
  border-color: rgb(255 255 255 / 35%);
  border-top-color: #fff;
}

@media (max-width: 640px) {
  .payment-confirm-overlay {
    padding: 14px;
  }
  .payment-confirm-panel {
    max-height: calc(100dvh - 28px);
    padding: 20px;
  }
  .payment-confirm-actions {
    flex-wrap: wrap;
  }
  .payment-confirm-actions .btn {
    flex: 1 1 auto;
  }
}
</style>
