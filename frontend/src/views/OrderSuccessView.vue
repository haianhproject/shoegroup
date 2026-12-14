<!-- Biên nhận khách hàng, lấy lại theo mã đơn khi mở hoặc tải lại trang. -->
<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import ReceiptPaper from '../components/ReceiptPaper.vue'
import { currentUser } from '../stores/authStore'
import { orderState, mapServerOrder, getCustomerOrderCode, ORDER_STATUS } from '../stores/orderStore'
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

const shortDate = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
})
const placedAt = computed(() => order.value && shortDate.format(order.value.createdAt))
const bank = computed(() => /chuyển khoản|bank/i.test(order.value?.paymentMethod?.name || ''))
const paid = computed(() => order.value?.payment_status === 'Đã thanh toán')
const receiptItems = computed(() => order.value?.items.map(item => ({
  key: item.order_detail_id,
  name: item.product_name,
  variant: [item.color.color_label, item.size.size_name && 'Cỡ ' + item.size.size_name].filter(Boolean).join(' · '),
  quantity: item.quantity,
  unitPrice: item.unitPrice,
})) ?? [])
</script>

<template>
  <section class="receipt-page" aria-label="Xác nhận đơn hàng">
    <div v-if="order" class="order-receipt">
      <ReceiptPaper
        title="Biên nhận đơn hàng"
        heading-id="order-receipt-title"
        heading-tag="h1"
        :code="getCustomerOrderCode(order)"
        :date="placedAt"
        :timestamp="new Date(order.createdAt).toISOString()"
        :items="receiptItems"
        :subtotal="order.subtotal"
        :shipping="order.shippingFee"
        :discount="order.discount"
        :total="order.total"
      >
        <template #details>
          <div v-if="order.customer.fullName || order.customer.phone || order.shippingAddress">
            <dt>Người nhận</dt>
            <dd>
              {{ [order.customer.fullName, order.customer.phone].filter(Boolean).join(' · ') }}
              <small v-if="order.shippingAddress">{{ order.shippingAddress }}</small>
            </dd>
          </div>
          <div v-if="order.shippingMethod.eta">
            <dt>Giao hàng</dt>
            <dd>Tiêu chuẩn · {{ order.shippingMethod.eta }}</dd>
          </div>
          <div>
            <dt>Thanh toán</dt>
            <dd>
              {{ bank ? 'Chuyển khoản' : 'Thanh toán khi nhận hàng (COD)' }}
              <small :class="{ 'receipt-paid': paid }">{{ order.payment_status }}</small>
            </dd>
          </div>
          <div>
            <dt>Trạng thái đơn</dt>
            <dd>{{ ORDER_STATUS[order.status] || 'Đã ghi nhận' }}</dd>
          </div>
        </template>
      </ReceiptPaper>
      <footer class="order-receipt-actions">
        <router-link to="/products" class="receipt-link">Tiếp tục mua</router-link>
        <router-link :to="{ path: '/account', query: { tab: 'orders' } }" class="btn-sg">Đơn hàng của tôi</router-link>
      </footer>
    </div>

    <div v-else class="order-receipt receipt-empty" :aria-busy="loading">
      <h1 v-if="loading" role="status">Đang tải đơn hàng…</h1>
      <template v-else>
        <h1>{{ error ? 'Chưa tải được đơn hàng' : 'Không tìm thấy đơn hàng' }}</h1>
        <div class="order-receipt-actions">
          <button v-if="error" type="button" class="btn-sg" @click="retry++">Thử lại</button>
          <router-link :to="{ path: '/account', query: { tab: 'orders' } }" class="receipt-link">Đơn hàng của tôi</router-link>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.receipt-page { min-height: calc(100dvh - var(--sg-header-height, 68px)); padding: clamp(10px, 3dvh, 28px) 12px; background: var(--sg-soft); }
.order-receipt { width: min(100%, 400px); margin-inline: auto; overflow: hidden; background: #fff; border: 1px solid var(--sg-line); border-top: 2px solid var(--sg-primary); border-radius: 12px; box-shadow: 0 8px 28px rgb(28 55 71 / 7%); }
.order-receipt-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 10px clamp(12px, 3vw, 22px); border-top: 1px solid var(--sg-line); }
.order-receipt-actions .btn-sg, .receipt-link { display: inline-flex; align-items: center; justify-content: center; min-height: 38px; padding: 7px 11px; font-size: 13px; text-align: center; text-decoration: none; }
.receipt-link { color: var(--sg-primary); font-weight: 600; }
.receipt-link:hover { background: var(--sg-soft); border-radius: 7px; }
.receipt-empty { padding: 18px; }
.receipt-empty h1 { margin: 0 0 8px; font-size: 18px; font-weight: 700; }
.receipt-empty .order-receipt-actions { padding: 8px 0 0; }
</style>
