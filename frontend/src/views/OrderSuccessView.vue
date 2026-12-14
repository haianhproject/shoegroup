<!-- Biên nhận khách hàng, lấy lại theo mã đơn khi mở hoặc tải lại trang. -->
<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Check, ReceiptText, Truck, X } from 'lucide-vue-next'
import { currentUser } from '../stores/authStore'
import { orderState, mapServerOrder, getCustomerOrderCode, formatCurrency, ORDER_STATUS } from '../stores/orderStore'
import { api } from '../services/apiClient'

const route = useRoute()
const owner = computed(() => currentUser.value?.id_user ?? currentUser.value?.id ?? currentUser.value?.UserID)
const reference = computed(() => typeof route.query.orderId === 'string' ? route.query.orderId : '')
const order = ref(null)
const loading = ref(false)
const error = ref(false)
const retry = ref(0)

watch([owner, reference, retry], async ([userId, orderId], _previous, onCleanup) => {
  order.value = null
  loading.value = false
  error.value = false
  if (!userId || !orderId) return

  // Các liên kết cũ từng dùng mã SG trong bộ nhớ trình duyệt.
  const legacy = orderState.orders.find(item => item.id === orderId && String(item.userId) === String(userId))
  const serverId = String(legacy?.serverId ?? orderId.replace(/^SV(?=\d+$)/, ''))
  if (!/^[1-9]\d*$/.test(serverId)) return

  const request = new AbortController()
  onCleanup(() => request.abort())
  loading.value = true
  try {
    const rows = await api.get('/customers/' + userId + '/orders', { signal: request.signal })
    if (request.signal.aborted) return
    if (!Array.isArray(rows)) throw new Error('Dữ liệu đơn hàng không hợp lệ.')
    const found = rows.find(row => String(row.id) === serverId && String(row.user_id) === String(userId))
    if (found) order.value = mapServerOrder(found)
  } catch {
    if (!request.signal.aborted) error.value = true
  } finally {
    if (!request.signal.aborted) loading.value = false
  }
}, { immediate: true, flush: 'sync' })

const shortDate = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
const placedAt = computed(() => order.value && shortDate.format(order.value.createdAt))
const closed = computed(() => ['CANCELLED', 'RETURNED'].includes(order.value?.status))
const bank = computed(() => /chuyển khoản|bank/i.test(order.value?.paymentMethod?.name || ''))
const paid = computed(() => order.value?.payment_status === 'Đã thanh toán')
const itemCount = computed(() => order.value?.items.reduce((total, item) => total + Number(item.quantity || 0), 0) || 0)
</script>

<template>
  <section class="receipt-page" aria-label="Xác nhận đơn hàng">
    <article v-if="order" class="receipt">
      <header class="receipt-heading">
        <span class="receipt-icon" :class="{ closed }">
          <X v-if="closed" :size="22" aria-hidden="true" />
          <Check v-else :size="22" aria-hidden="true" />
        </span>
        <div>
          <h1>{{ closed ? 'Thông tin đơn hàng' : 'Đã đặt hàng' }}</h1>
          <p><span class="receipt-code">#{{ getCustomerOrderCode(order) }}</span><span>{{ placedAt }}</span></p>
        </div>
        <span class="receipt-status" :class="{ closed }">{{ ORDER_STATUS[order.status] || 'Đã ghi nhận' }}</span>
      </header>

      <dl class="receipt-summary">
        <div class="receipt-money">
          <dt>Tổng thanh toán</dt>
          <dd>{{ formatCurrency(order.total) }}</dd>
        </div>
        <div>
          <dt>Phương thức</dt>
          <dd>{{ bank ? 'Chuyển khoản' : 'Thanh toán khi nhận hàng (COD)' }}</dd>
          <small :class="{ 'is-paid': paid }">{{ paid ? (bank ? 'Đã ghi nhận chuyển khoản' : 'Đã thanh toán') : order.payment_status }}</small>
        </div>
      </dl>

      <div v-if="order.shippingAddress || order.shippingMethod.eta" class="receipt-delivery">
        <Truck :size="18" aria-hidden="true" />
        <div>
          <strong>Giao hàng tiêu chuẩn<span v-if="order.shippingMethod.eta"> · {{ order.shippingMethod.eta }}</span></strong>
          <p v-if="order.customer.fullName || order.customer.phone">{{ [order.customer.fullName, order.customer.phone].filter(Boolean).join(' · ') }}</p>
          <p v-if="order.shippingAddress">{{ order.shippingAddress }}</p>
        </div>
        <span>{{ order.shippingFee > 0 ? formatCurrency(order.shippingFee) : 'Miễn phí' }}</span>
      </div>

      <details v-if="itemCount" class="receipt-items">
        <summary>{{ itemCount }} sản phẩm</summary>
        <ul>
          <li v-for="(item, index) in order.items" :key="item.order_detail_id ?? index">
            <span>{{ item.product_name }} × {{ item.quantity }}</span><strong>{{ formatCurrency(item.subtotal) }}</strong>
          </li>
        </ul>
      </details>

      <div class="receipt-actions">
        <router-link :to="{ path: '/account', query: { tab: 'orders' } }" class="btn-sg">
          <ReceiptText :size="17" aria-hidden="true" /> Đơn hàng của tôi
        </router-link>
        <router-link to="/products" class="receipt-link">Tiếp tục mua sắm</router-link>
      </div>
    </article>

    <div v-else class="receipt receipt-empty" :aria-busy="loading">
      <h1 v-if="loading" role="status">Đang tải đơn hàng…</h1>
      <template v-else>
        <h1>{{ error ? 'Chưa tải được đơn hàng' : 'Không tìm thấy đơn hàng' }}</h1>
        <div class="receipt-actions">
          <button v-if="error" type="button" class="btn-sg" @click="retry++">Thử lại</button>
          <router-link :to="{ path: '/account', query: { tab: 'orders' } }" class="receipt-link">Đơn hàng của tôi</router-link>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.receipt-page { padding: clamp(20px, 4vw, 44px) 16px; background: var(--sg-soft); }
.receipt { width: min(100%, 700px); margin-inline: auto; padding: 24px; background: #fff; border: 1px solid var(--sg-line); border-radius: var(--sg-r-lg); color: var(--sg-ink); }
.receipt-heading { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }
.receipt-icon { width: 42px; height: 42px; flex: 0 0 auto; display: grid; place-items: center; border-radius: 12px; background: #e7f5ed; color: #216944; }
.receipt-icon.closed { background: #fff0f1; color: #963045; }
.receipt h1 { font-family: var(--sg-body); font-weight: 700; font-size: clamp(20px, 3vw, 27px); line-height: 1.25; }
.receipt-heading p { display: flex; flex-wrap: wrap; gap: 4px 12px; margin-top: 5px; font-size: 12px; color: var(--sg-muted); }
.receipt-code { font-weight: 650; color: var(--sg-primary); }
.receipt-status { margin-left: auto; padding: 4px 9px; background: var(--sg-primary-soft); color: var(--sg-primary-hover); border-radius: 999px; font-size: 11px; font-weight: 600; }
.receipt-status.closed { color: #963045; background: #fff0f1; }
.receipt-summary { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 16px 0 12px; }
.receipt-summary > div { padding: 11px 13px; border: 1px solid var(--sg-line); background: var(--sg-soft); border-radius: var(--sg-r); min-width: 0; }
.receipt-summary dt { color: var(--sg-muted); font-size: 12px; }
.receipt-summary dd { margin-top: 3px; font-size: 14px; font-weight: 600; }
.receipt-money dd { font-size: clamp(19px, 4vw, 24px); color: var(--sg-primary); }
.receipt-summary small { display: block; margin-top: 3px; font-size: 11px; color: var(--sg-muted); }
.receipt-summary small.is-paid { color: #216944; }
.receipt-delivery { display: flex; gap: 10px; padding: 10px 0 12px; font-size: 13px; }
.receipt-delivery > svg { flex-shrink: 0; margin-top: 2px; color: var(--sg-primary); }
.receipt-delivery > div { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.receipt-delivery > span { white-space: nowrap; font-weight: 600; }
.receipt-delivery p { color: var(--sg-muted); font-size: 12px; margin-top: 3px; }
.receipt-items { padding: 9px 0 0; border-top: 1px solid var(--sg-line); font-size: 12px; color: var(--sg-muted); }
.receipt-items summary { width: fit-content; cursor: pointer; color: var(--sg-primary); }
.receipt-items ul { display: grid; gap: 6px; max-height: 130px; overflow-y: auto; margin: 8px 0 0; padding: 0; }
.receipt-items li { display: flex; gap: 12px; justify-content: space-between; list-style: none; }
.receipt-items strong { white-space: nowrap; }
.receipt-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-top: 16px; }
.receipt-actions .btn-sg { display: inline-flex; align-items: center; gap: 8px; }
.receipt-link { padding: 9px 0; color: var(--sg-primary); font-size: 13px; font-weight: 600; text-decoration: none; }
.receipt-link:hover { text-decoration: underline; }
@media (max-width: 540px) {
  .receipt { padding: 16px; }
  .receipt-summary { gap: 7px; }
  .receipt-summary > div { padding: 9px; }
  .receipt-status { margin-left: 0; }
}
</style>
