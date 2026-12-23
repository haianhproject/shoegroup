<!-- Chi tiết một đơn hàng trong khu quản lý. Các thay đổi trạng thái vẫn qua hộp xác nhận của danh sách. -->
<script setup>
import { computed, onMounted, ref } from "vue";
import AdminIcon from "./AdminIcon.vue";
import { canManageProducts } from "../../../stores/authStore";
import { refundStatusLabel, remainingOrderValue } from "../../../services/afterSales";
import {
  buildOrderHistory, canonicalAdminOrderStatus, formatDate, formatPrice, formatProductCode,
  getOrderActions, getOrderChannel, getOrderResolutionReason, getOrderStatusPill,
  getPaymentMethodPill, getShipperCode, getTrackingCode, printInvoice,
} from "../adminStore";

const props = defineProps({
  order: { type: Object, required: true },
  busy: Boolean,
});
defineEmits(["back", "action"]);

const backButton = ref(null);
onMounted(() => backButton.value?.focus({ preventScroll: true }));

const online = computed(() => getOrderChannel(props.order) === "Online");
const status = computed(() => getOrderStatusPill(props.order));
const method = computed(() => getPaymentMethodPill(props.order.payment_method));
const cancelled = computed(() => canonicalAdminOrderStatus(props.order.status) === "Đã hủy");
const reason = computed(() => getOrderResolutionReason(props.order));
const history = computed(() => buildOrderHistory(props.order));
const actions = computed(() => {
  const [primary, ...secondary] = getOrderActions(props.order);
  return primary ? [...secondary, primary] : [];
});
const handler = computed(() => {
  const name = String(props.order.handled_by || "").trim();
  return /^(online|web|website|offline|pos|quầy|tại quầy)$/i.test(name) ? "" : name;
});
const products = computed(() => props.order.products || []);
const itemCount = computed(() => products.value.reduce((sum, p) => sum + Number(p.quantity), 0));
const subtotal = computed(() => products.value.reduce((sum, p) => sum + p.price * p.quantity, 0));
const hasRefund = computed(() => Number(props.order.refunded_amount) > 0 || Number(props.order.pending_refund_amount) > 0);
const hasBreakdown = computed(() => Number(props.order.shipping_fee) > 0 || Number(props.order.discount) > 0);
const placeholder = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path d="M12 14h24v20H12z M12 29l8-8 8 8 4-4 4 4" stroke="#92939c" fill="none"/></svg>')}`;
function fallbackImage(event) {
  if (event.target.src !== placeholder) event.target.src = placeholder;
}
</script>

<template>
  <article class="payment-detail" aria-labelledby="detail-title">
    <header class="detail-bar">
      <button ref="backButton" type="button" class="btn btn-white back" aria-label="Quay lại"
        title="Quay lại danh sách" @click="$emit('back')">
        <i class="icon icon-arrow-left" aria-hidden="true"></i>
      </button>
      <div class="order-identity">
        <div class="title-line">
          <h1 id="detail-title"><span class="sr-only">Chi tiết đơn </span>{{ getTrackingCode(order) || '#' + order.id }}</h1>
          <span class="order-pill" :class="status.cls">{{ status.label }}</span>
        </div>
        <div class="order-context">
          <span><AdminIcon :name="online ? 'globe' : 'shop'" />{{ online ? 'Online' : 'Tại quầy' }}</span>
          <span aria-label="Ngày tạo">{{ formatDate(order.date) }}</span>
          <span v-if="handler" title="Nhân viên xử lý"><AdminIcon name="user" />{{ handler }}</span>
        </div>
      </div>
      <button type="button" class="btn btn-sm btn-white print" aria-label="In hóa đơn"
        title="In hóa đơn" @click="printInvoice(order)">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
          <path d="M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6zM17 11.5h1.5"/>
        </svg>
        <span>In hóa đơn</span>
      </button>
      <div v-if="actions.length" class="detail-actions">
        <button v-for="action in actions" :key="action.key" type="button" class="btn btn-sm"
          :class="action.class" :disabled="busy" @click="$emit('action', order, action)">
          {{ action.text }}
        </button>
      </div>
    </header>

    <div v-if="reason" class="detail-alert" :class="{ cancelled }">
      <i class="icon icon-exclamation-triangle" aria-hidden="true"></i>
      <div>
        <strong>{{ cancelled ? 'Lý do hủy đơn' : 'Lý do giao thất bại' }}</strong>
        {{ reason }}
        <p v-if="actions.length && ['Về kho', 'Giao hàng thất bại'].includes(order.status)">
          Hẹn giao lại nếu chưa liên hệ được khách.<template v-if="canManageProducts"> Nếu khách từ chối nhận, chọn Hoàn kho &amp; hủy đơn.</template>
        </p>
      </div>
    </div>
    <div v-if="order.stock_issue_status === 'NEEDS_REVIEW'" class="detail-alert">
      <i class="icon icon-exclamation-triangle" aria-hidden="true"></i>
      <div>
        <strong>Cần xử lý tồn kho</strong>
        {{ order.stock_issue_reason || 'Kiểm tra lại biến thể trước khi tiếp tục xử lý.' }}
        Nếu hủy đơn, hệ thống chỉ hoàn kho một lần.
      </div>
    </div>

    <section class="detail-summary admin-surface" aria-label="Khách hàng và thanh toán">
      <div class="recipient">
        <div class="contact">
          <AdminIcon name="user" />
          <strong>{{ order.customer_name || 'Khách lẻ' }}</strong>
          <a v-if="order.customer_phone" :href="'tel:' + order.customer_phone" title="Gọi khách hàng">
            <i class="icon icon-telephone" aria-hidden="true"></i>{{ order.customer_phone }}
          </a>
          <span v-if="order.address_changed" class="changed-address">Đã đổi địa chỉ</span>
        </div>
        <div v-if="online" class="recipient-line">
          <i class="icon icon-geo-alt" aria-hidden="true"></i>
          <span>{{ order.customer_address || 'Chưa có địa chỉ nhận hàng' }}</span>
        </div>
        <div v-if="online" class="recipient-line pickup">
          <i class="icon icon-truck" aria-hidden="true"></i>
          <span>Mã lấy hàng <b>{{ getShipperCode(order) }}</b></span>
        </div>
        <div v-if="order.cash_given != null" class="cash-tender">
          <span>Tiền khách đưa <b>{{ formatPrice(order.cash_given) }}</b></span>
          <span>Trả lại khách <b>{{ formatPrice(order.cash_given - order.total) }}</b></span>
        </div>
        <div v-if="order.note" class="recipient-line order-memo">
          <i class="icon icon-receipt" aria-hidden="true"></i><span>{{ order.note }}</span>
        </div>
      </div>
      <div class="payment-overview">
        <div class="grand-total"><span>Tổng tiền</span><strong>{{ formatPrice(order.total) }}</strong></div>
        <div><span>Phương thức</span><span class="order-pill" :class="method.cls">{{ method.code }}</span></div>
      </div>
      <div v-if="hasRefund" class="payment-extras">
        <div v-if="Number(order.refunded_amount) > 0"><span>Đã hoàn tiền</span><b>{{ formatPrice(order.refunded_amount) }}</b></div>
        <div v-if="Number(order.pending_refund_amount) > 0" class="pending">
          <span>Chờ hoàn tiền</span><b>{{ formatPrice(order.pending_refund_amount) }}</b>
        </div>
        <div v-if="!cancelled && order.return_count && order.net_shipping_fee > 0 && remainingOrderValue(order) >= order.net_shipping_fee">
          <span>Phí vận chuyển không hoàn</span><b>{{ formatPrice(order.net_shipping_fee) }}</b>
        </div>
        <div><span>Giá trị còn lại</span><b>{{ formatPrice(remainingOrderValue(order)) }}</b></div>
        <router-link v-if="canManageProducts && Number(order.pending_refund_amount) > 0"
          :to="{ path: '/admin/panel/returns', query: { order: String(order.id) } }"
          class="btn btn-outline-dark btn-sm">Xem hồ sơ hoàn tiền</router-link>
      </div>
    </section>

    <div class="detail-body">
      <section class="admin-surface detail-items" aria-labelledby="items-title">
        <header class="items-heading">
          <h2 id="items-title"><AdminIcon name="box" />Sản phẩm <span>{{ itemCount }}</span></h2>
          <span class="pricing-heading">Đơn giá × SL</span>
          <span class="pricing-heading">Thành tiền</span>
        </header>
        <p v-if="!products.length" class="no-items">Chưa có thông tin sản phẩm.</p>
        <div v-for="(p, index) in products" :key="p.order_detail_id ?? index" class="detail-item">
          <img :src="p.image || placeholder" alt="" width="52" height="52" @error="fallbackImage" />
          <div class="item-info">
            <strong>{{ p.name || 'Sản phẩm' }}</strong>
            <p class="item-options">
              <span v-if="p.color">{{ p.color }}</span>
              <span v-if="p.size">Cỡ {{ p.size }}</span>
            </p>
            <p class="item-references">
              <span v-if="formatProductCode(p.product_id)">{{ formatProductCode(p.product_id) }}</span>
              <span v-if="p.sku">SKU {{ p.sku }}</span>
            </p>
          </div>
          <span class="unit-price">{{ formatPrice(p.price) }} <b>× {{ p.quantity }}</b></span>
          <strong class="line-price">{{ formatPrice(p.price * p.quantity) }}</strong>
          <p v-if="p.returned_quantity || p.historical_returned_quantity" class="returned">
            Đã trả {{ Number(p.returned_quantity || 0) + Number(p.historical_returned_quantity || 0) }}/{{ p.quantity }}
            · {{ p.refunded_quantity ? 'Đã hoàn tiền ' + p.refunded_quantity + ' sản phẩm' : 'Chờ hoàn tiền' }}
          </p>
        </div>
        <div v-if="hasBreakdown" class="breakdown">
          <div v-if="products.length"><span>Tiền hàng</span><b>{{ formatPrice(subtotal) }}</b></div>
          <div v-if="Number(order.discount) > 0" class="discount"><span>Giảm giá</span><b>−{{ formatPrice(order.discount) }}</b></div>
          <div v-if="Number(order.shipping_fee) > 0"><span>Phí giao hàng</span><b>{{ formatPrice(order.shipping_fee) }}</b></div>
        </div>
        <div v-if="order.completed_refunds?.length" class="refund-lines">
          <div v-for="refund in order.completed_refunds" :key="refund.id">
            <span>{{ refundStatusLabel(refund.refund_method) }}
              <small v-if="refund.completed_at">{{ formatDate(refund.completed_at) }}</small>
            </span>
            <b>{{ formatPrice(refund.amount) }}</b>
          </div>
        </div>
      </section>

      <section class="admin-surface detail-history" aria-labelledby="history-title">
        <h2 id="history-title"><i class="icon icon-clock-history" aria-hidden="true"></i>Lịch sử đơn hàng</h2>
        <ol>
          <li v-for="step in history" :key="step.key" :class="[{ done: step.done }, step.tone]">
            <span class="step-dot" aria-hidden="true"></span>
            <span><span class="sr-only">{{ step.done ? 'Đã ghi nhận' : 'Chưa thực hiện' }} · </span>{{ step.label }}</span>
            <span v-if="step.date" class="step-date">{{ formatDate(step.date) }}</span>
          </li>
        </ol>
      </section>
    </div>
  </article>
</template>

<style scoped>
.payment-detail {
  container: detail / inline-size;
  --inset: 18px;
  --side: clamp(300px, 34%, 420px);
  --gap: 14px;
  min-width: 0;
  font-size: 13px;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
.payment-detail p { margin: 0; }
.payment-detail :is(b, strong) { font-weight: 650; }
.detail-bar, .title-line, .order-context, .order-context > span, .detail-actions, .contact,
.contact a, .recipient-line, .payment-detail h2 { display: flex; align-items: center; }
.detail-bar {
  position: sticky;
  top: calc(0px - var(--admin-gutter));
  z-index: 3;
  gap: 9px;
  margin-top: -8px;
  padding-block: 8px 13px;
  background: var(--admin-canvas);
}
.detail-bar .btn { min-height: 36px; margin: 0; }
.detail-bar .back { width: 36px; padding: 0; margin-right: 3px; font-size: 16px; }
.order-identity { min-width: 0; margin-right: auto; }
.title-line { flex-wrap: wrap; gap: 5px 12px; }
.payment-detail .title-line h1 { font-size: clamp(19px, 2.3cqi, 25px); letter-spacing: -.032em; }
.title-line .order-pill { border: none; border-radius: 20px; gap: 6px; padding-inline: 10px; white-space: normal; }
.title-line .order-pill::before { content: ""; flex: none; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.order-context { margin-top: 3px; flex-wrap: wrap; gap: 2px 9px; font-size: 12px; color: var(--admin-muted); }
.order-context > span { gap: 5px; }
.order-context > span + span::before { content: ""; width: 3px; height: 3px; background: #a0a1aa; border-radius: 50%; margin-right: 4px; }
.order-context svg { width: 14px; height: 14px; }
.detail-actions { gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.detail-actions .btn-outline-danger { color: var(--admin-danger-dark); border-color: var(--admin-danger-line); }
.detail-actions .btn-outline-danger:hover { background: var(--admin-danger-soft); }
.detail-alert {
  display: flex;
  gap: 8px;
  margin-bottom: 10px;
  padding: 9px 14px;
  border: 1px solid var(--admin-warning-line);
  border-radius: 10px;
  background: var(--admin-warning-soft);
  color: var(--admin-warning);
}
.detail-alert .icon { flex: none; margin-top: 2px; font-size: 16px; }
.detail-alert strong { margin-right: 6px; }
.detail-alert p { font-size: 12px; }
.detail-alert.cancelled { background: var(--admin-danger-soft); color: var(--admin-danger-dark); border-color: var(--admin-danger-line); }

.detail-summary, .detail-body { display: grid; grid-template-columns: minmax(0, 1fr) var(--side); }
.detail-summary { align-items: center; padding-block: 15px; }
.recipient, .payment-overview { display: grid; gap: 7px; min-width: 0; padding-inline: var(--inset); }
.contact { flex-wrap: wrap; gap: 6px 10px; }
.contact strong { font-size: 15px; }
.contact a { gap: 5px; color: var(--admin-accent-dark); font-weight: 550; }
.contact a:hover { text-decoration: underline; }
.contact a .icon { font-size: 14px; }
.changed-address { background: var(--admin-warning-soft); color: var(--admin-warning); font-size: 11px; font-weight: 550; padding: 2px 7px; border-radius: 5px; }
.recipient-line { align-items: flex-start; gap: 10px; }
.recipient-line .icon, .contact svg { flex-shrink: 0; width: 17px; height: 17px; margin-top: 2px; color: var(--admin-muted); font-size: 17px; }
.pickup { color: var(--admin-muted); font-size: 12px; }
.pickup b { color: var(--admin-ink); margin-left: 5px; }
.cash-tender { display: flex; flex-wrap: wrap; gap: 6px 22px; color: var(--admin-muted); font-size: 12px; }
.cash-tender b { margin-left: 5px; color: var(--admin-ink); }
.order-memo { white-space: pre-line; font-size: 12px; }
.payment-overview { align-self: stretch; align-content: center; border-left: 1px solid var(--admin-line); gap: 6px; }
.payment-overview > div, .breakdown > div, .refund-lines > div {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 3px 12px;
  color: var(--admin-muted);
}
.payment-overview b, .breakdown b, .refund-lines b { color: var(--admin-ink); }
.payment-overview .grand-total { color: var(--admin-ink); font-weight: 550; }
.grand-total strong { font-size: 22px; letter-spacing: -.03em; line-height: 1.35; }
.payment-extras {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 20px;
  margin: 13px var(--inset) 0;
  padding-top: 12px;
  border-top: 1px solid var(--admin-line);
  font-size: 12px;
  color: var(--admin-muted);
}
.payment-extras > div { display: flex; align-items: center; gap: 8px; }
.payment-extras b { color: var(--admin-ink); }
.payment-extras .pending, .payment-extras .pending b { color: var(--admin-warning); }
.detail-body { align-items: start; gap: var(--gap); margin-top: var(--gap); }
.detail-items, .detail-history { min-width: 0; }
.payment-detail h2 { font-size: 14px; font-weight: 640; gap: 8px; letter-spacing: -.015em; margin: 0; }
.payment-detail h2 :is(.icon, svg) { color: var(--admin-accent); font-size: 17px; flex-shrink: 0; }
.items-heading, .detail-history h2 { min-height: 46px; padding: 10px var(--inset); border-bottom: 1px solid var(--admin-line); }
.items-heading, .detail-item {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr) 114px 108px;
  column-gap: 12px;
  align-items: center;
}
.items-heading h2 { grid-column: span 2; }
.items-heading h2 span { padding: 2px 6px; border-radius: 6px; background: var(--admin-accent-soft); color: var(--admin-accent-dark); font-size: 11px; }
.pricing-heading { color: var(--admin-muted); font-size: 12px; text-align: right; }
.detail-item { padding: 11px var(--inset); row-gap: 5px; }
.detail-item + .detail-item, .breakdown, .refund-lines { border-top: 1px solid var(--admin-line); }
.detail-item img { width: 52px; height: 52px; border-radius: 8px; object-fit: cover; background: var(--admin-canvas); }
.item-info { min-width: 0; }
.item-info p:not(:empty) { margin-top: 2px; }
.item-info span + span::before { content: "·"; margin-inline: 6px; color: #85858b; }
.item-options { font-size: 12px; }
.item-references { font-size: 11px; color: var(--admin-muted); }
.unit-price, .line-price { text-align: right; }
.unit-price { color: var(--admin-muted); font-size: 12px; }
.unit-price b { color: var(--admin-ink); }
.returned { grid-column: 2 / -1; font-size: 12px; color: var(--admin-accent-dark); }
.no-items { padding: var(--inset); color: var(--admin-muted); }
.breakdown, .refund-lines { display: grid; gap: 6px; padding: 11px var(--inset); font-size: 12px; }
.breakdown { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px 16px; }
.breakdown > div { gap: 8px; }
.breakdown .discount b { color: var(--admin-success-ink); }
.refund-lines small { display: block; font-size: 11px; }

.detail-history ol { margin: 0; padding: 8px var(--inset) 10px; list-style: none; }
.detail-history li {
  position: relative;
  display: grid;
  grid-template-columns: 12px minmax(0, 1fr) auto;
  gap: 8px;
  align-items: center;
  min-height: 32px;
  padding-block: 5px;
  font-size: 12px;
  color: var(--admin-muted);
}
.detail-history li:not(:last-child)::before {
  content: "";
  position: absolute;
  left: 5px;
  top: 50%;
  height: 100%;
  width: 1px;
  background: var(--admin-line);
}
.step-dot { z-index: 1; width: 10px; height: 10px; margin-left: 1px; background: #fff; border-radius: 50%; border: 1.5px solid #c6c6ce; }
.done .step-dot { border-color: #fff; background: var(--admin-accent); box-shadow: 0 0 0 1px var(--admin-accent); }
.detail-history li.done { color: var(--admin-ink); font-weight: 550; }
.done:is(.delivery, .payment) .step-dot { background: var(--admin-success); box-shadow: 0 0 0 1px var(--admin-success); }
.done.cancelled .step-dot { background: var(--admin-danger); box-shadow: 0 0 0 1px var(--admin-danger); }
.done.refund .step-dot { background: #7051a2; box-shadow: 0 0 0 1px #7051a2; }
.step-date { font-size: 11px; color: var(--admin-muted); font-weight: 400; }

@container detail (min-width: 871px) {
  .item-info strong, .line-price { font-size: 14px; }
  .contact strong { font-size: 16px; }
  .detail-history li { font-size: 13px; }
  .breakdown, .item-references { font-size: 12px; }
}
@container detail (max-width: 870px) {
  .detail-body, .detail-summary { --inset: 14px; --side: 280px; }
  .detail-bar .print { width: 36px; padding: 0; }
  .print span { display: none; }
  .detail-bar { flex-wrap: wrap; }
  .items-heading { display: flex; }
  .breakdown { display: grid; grid-template-columns: minmax(0, 1fr); }
  .breakdown > div { justify-content: space-between; }
  .payment-extras { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); }
  .payment-extras > div { justify-content: space-between; }
  .pricing-heading { display: none; }
  .detail-item { grid-template-columns: 46px minmax(0, 1fr) auto; column-gap: 10px; }
  .detail-item img { width: 46px; height: 46px; }
  .detail-item img, .item-info { grid-row: span 2; }
  .unit-price { grid-column: 3; grid-row: 2; align-self: start; }
  .line-price { grid-column: 3; grid-row: 1; align-self: end; }
}
@container detail (max-width: 690px) {
  .detail-bar { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: start; gap: 8px; padding-bottom: 10px; }
  .detail-bar .back { margin: 0; }
  .detail-actions { grid-column: 1 / -1; gap: 6px; }
  .detail-actions .btn { flex: 1 1 auto; min-height: 38px; padding-inline: 9px; }
  .title-line { gap: 4px 8px; }
  .payment-detail .title-line h1 { font-size: 17px; }
  .order-context { font-size: 11px; }
  .detail-summary, .detail-body { grid-template-columns: minmax(0, 1fr); }
  .detail-summary { padding-block: 12px; }
  .detail-body { margin-top: 10px; gap: 10px; }
  .cash-tender { display: grid; }
  .cash-tender span { display: flex; justify-content: space-between; }
  .payment-overview {
    grid-row: 1;
    margin: 0 var(--inset) 11px;
    border: 0;
    border-bottom: 1px solid var(--admin-line);
    padding: 0 0 10px;
  }
  .grand-total strong { font-size: 20px; }
  .detail-items, .payment-overview, .recipient { font-size: 12px; }
  .contact strong { font-size: 14px; }
  .recipient { gap: 6px; }
  .detail-item { grid-template-columns: 46px minmax(0, 1fr) minmax(80px, auto); }
}
@container detail (max-width: 430px) {
  .detail-item { grid-template-columns: 44px minmax(0, 1fr) auto; align-items: start; gap: 6px 9px; }
  .detail-item img { width: 44px; height: 44px; }
  .item-info { grid-row: 1; grid-column: 2 / -1; }
  .unit-price { grid-row: 2; grid-column: 2; text-align: left; }
  .line-price { grid-row: 2; grid-column: 3; }
  .title-line .order-pill { font-size: 11px; min-height: 21px; padding: 2px 7px; }
}
@media (max-height: 520px) {
  .detail-bar { position: static; }
}
</style>

