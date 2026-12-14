<!-- Xác nhận sau khi đặt hàng và tra đơn chính chủ khi tải lại trang. -->
<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ArrowRight, CircleCheck, Package } from 'lucide-vue-next'
import { currentUser } from '../stores/authStore'
import { orderState, mapServerOrder, getCustomerOrderCode, getCustomerOrderStatusLabel, formatCurrency, ORDER_STATUS } from '../stores/orderStore'
import { takeCheckoutConfirmation } from '../services/checkoutAttempt'
import { api } from '../services/apiClient'

const route = useRoute()
const owner = computed(() => currentUser.value?.id_user ?? currentUser.value?.id ?? currentUser.value?.UserID)
const reference = computed(() => typeof route.query.orderId === 'string' ? route.query.orderId : '')
const confirmation = ref(null)
const loading = ref(false)
const error = ref(false)
const retry = ref(0)

watch([owner, reference, retry], async ([userId, orderId], _previous, onCleanup) => {
  confirmation.value = null
  loading.value = false
  error.value = false
  if (!userId || !orderId) return

  // Liên kết cũ có thể chứa mã cục bộ trước khi có mã máy chủ.
  const legacy = orderState.orders.find(item => item.id === orderId && String(item.userId) === String(userId))
  const serverId = String(legacy?.serverId ?? orderId.replace(/^SV(?=\d+$)/, ''))
  if (!/^[1-9]\d*$/.test(serverId)) return

  const placed = takeCheckoutConfirmation(userId, serverId)
  if (placed) {
    confirmation.value = { ...placed, statusLabel: ORDER_STATUS[placed.status] }
    return
  }

  const request = new AbortController()
  onCleanup(() => request.abort())
  loading.value = true
  try {
    const rows = await api.get('/customers/' + userId + '/orders', { signal: request.signal })
    if (request.signal.aborted) return
    if (!Array.isArray(rows)) throw new Error('Dữ liệu đơn hàng không hợp lệ.')
    const found = rows.find(row => String(row.id) === serverId && String(row.user_id) === String(userId))
    if (!found) return
    const order = mapServerOrder(found)
    const bank = /chuyển khoản|bank/i.test(order.paymentMethod.name)
    confirmation.value = {
      id: serverId,
      code: getCustomerOrderCode(order),
      status: order.status,
      statusLabel: getCustomerOrderStatusLabel(order),
      address: order.shippingAddress,
      eta: order.shippingMethod.eta,
      total: order.total,
      method: bank ? 'Chuyển khoản' : 'Thanh toán khi nhận hàng (COD)',
      paymentStatus: order.payment_status,
    }
  } catch {
    if (!request.signal.aborted) error.value = true
  } finally {
    if (!request.signal.aborted) loading.value = false
  }
}, { immediate: true, flush: 'sync' })

const closed = computed(() => ['CANCELLED', 'RETURNED'].includes(confirmation.value?.status))
const paid = computed(() => confirmation.value?.paymentStatus === 'Đã thanh toán')
const waitingForDelivery = computed(() => ['PENDING', 'CONFIRMED', 'SHIPPING'].includes(confirmation.value?.status))
</script>

<template>
  <section class="confirmation-page" aria-label="Xác nhận đơn hàng">
    <article v-if="confirmation" class="order-confirmation" aria-labelledby="confirmation-title">
      <header class="confirmation-heading">
        <span class="confirmation-icon" :class="{ 'is-closed': closed }">
          <Package v-if="closed" :size="28" aria-hidden="true" />
          <CircleCheck v-else :size="28" aria-hidden="true" />
        </span>
        <div>
          <h1 id="confirmation-title">{{ closed ? 'Thông tin đơn hàng' : 'Đặt hàng thành công' }}</h1>
          <p v-if="confirmation.status === 'PENDING'">ShoeGroup đã nhận đơn và sẽ xác nhận trước khi giao.</p>
          <p v-else-if="confirmation.status === 'CONFIRMED'">Cửa hàng đang chuẩn bị đơn của bạn.</p>
          <p v-else-if="confirmation.status === 'SHIPPING'">Đơn hàng đang trên đường giao đến bạn.</p>
        </div>
      </header>

      <div class="confirmation-reference">
        <div>
          <span>Mã đơn hàng</span>
          <strong>#{{ confirmation.code || confirmation.id }}</strong>
        </div>
        <span class="confirmation-status" :class="{ 'is-closed': closed }">{{ confirmation.statusLabel }}</span>
      </div>

      <dl class="confirmation-details">
        <div v-if="!closed && confirmation.address">
          <dt>Giao đến</dt>
          <dd>
            {{ confirmation.address }}
            <small v-if="waitingForDelivery && confirmation.eta">Dự kiến {{ confirmation.eta }}</small>
          </dd>
        </div>
        <div>
          <dt>Thanh toán</dt>
          <dd>
            {{ confirmation.method }}
            <small v-if="confirmation.paymentStatus" :class="{ 'is-paid': paid }">{{ confirmation.paymentStatus }}</small>
          </dd>
        </div>
        <div>
          <dt>Tổng tiền</dt>
          <dd class="confirmation-amount">{{ formatCurrency(confirmation.total) }}</dd>
        </div>
      </dl>

      <footer class="confirmation-actions">
        <router-link :to="{ path: '/account', query: { tab: 'orders', orderId: confirmation.id } }" class="btn-sg">
          {{ closed ? 'Xem chi tiết đơn hàng' : 'Theo dõi đơn hàng' }} <ArrowRight :size="16" aria-hidden="true" />
        </router-link>
        <router-link to="/products" class="confirmation-link">Tiếp tục mua sắm</router-link>
      </footer>
    </article>

    <div v-else class="order-confirmation confirmation-empty" :aria-busy="loading">
      <h1 v-if="loading" role="status">Đang tải đơn hàng…</h1>
      <template v-else>
        <h1>{{ error ? 'Chưa tải được đơn hàng' : 'Không tìm thấy đơn hàng' }}</h1>
        <div class="confirmation-actions">
          <button v-if="error" type="button" class="btn-sg" @click="retry++">Thử lại</button>
          <router-link :to="{ path: '/account', query: { tab: 'orders' } }" class="confirmation-link">Đơn hàng của tôi</router-link>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.confirmation-page {
  min-height: calc(100dvh - var(--sg-header-height, 68px));
  padding: clamp(16px, 4dvh, 34px) 14px 30px;
  background: var(--sg-soft);
}

.order-confirmation {
  width: min(100%, 720px);
  margin-inline: auto;
  padding: clamp(18px, 4vw, 32px);
  border: 1px solid var(--sg-line);
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 10px 32px rgb(28 55 71 / 7%);
  color: var(--sg-ink);
}
.confirmation-heading { display: flex; align-items: center; gap: 14px; margin-bottom: 22px; }
.confirmation-icon { display: grid; place-items: center; width: 52px; height: 52px; flex: 0 0 auto; border-radius: 14px; color: #236148; background: #eaf6ee; }
.confirmation-icon.is-closed { color: var(--sg-primary); background: var(--sg-primary-soft); }
.order-confirmation h1 { margin: 0; font-family: var(--sg-body); font-size: clamp(23px, 3.7vw, 32px); line-height: 1.2; font-weight: 750; }
.confirmation-heading p { margin: 5px 0 0; font-size: 14px; color: var(--sg-muted); }

.confirmation-reference { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; padding: 12px 15px; border: 1px solid var(--sg-line); border-radius: 10px; background: var(--sg-soft); }
.confirmation-reference > div { display: flex; align-items: baseline; flex-wrap: wrap; gap: 3px 10px; min-width: 0; }
.confirmation-reference > div > span { color: var(--sg-muted); font-size: 13px; }
.confirmation-reference strong { color: var(--sg-primary); font-size: 16px; overflow-wrap: anywhere; }
.confirmation-status { padding: 3px 8px; border-radius: 6px; color: var(--sg-primary); background: var(--sg-primary-soft); font-size: 12px; font-weight: 650; }
.confirmation-status.is-closed { color: var(--sg-muted); background: #fff; }

.confirmation-details { margin: 12px 0 0; }
.confirmation-details > div { display: grid; grid-template-columns: minmax(98px, 25%) minmax(0, 1fr); gap: 12px; padding: 9px 0; border-bottom: 1px solid var(--sg-line); font-size: 14px; }
.confirmation-details dt, .confirmation-details small { color: var(--sg-muted); }
.confirmation-details dd { margin: 0; font-weight: 550; overflow-wrap: anywhere; }
.confirmation-details small { display: block; margin-top: 2px; font-size: 12px; font-weight: 550; }
.confirmation-details small.is-paid { color: #236148; }
.confirmation-details .confirmation-amount { font-size: 19px; line-height: 1.3; color: var(--sg-primary); font-weight: 720; }
.confirmation-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 18px; margin-top: 18px; }
.confirmation-actions .btn-sg { display: inline-flex; align-items: center; justify-content: center; gap: 8px; }
.confirmation-link { padding: 8px 0; color: var(--sg-primary); font-size: 14px; font-weight: 650; text-decoration: none; }
.confirmation-link:hover { text-decoration: underline; }
.confirmation-empty h1 { font-size: 22px; }

@media (max-width: 510px) {
  .confirmation-heading { align-items: start; gap: 10px; margin-bottom: 16px; }
  .confirmation-icon { width: 42px; height: 42px; border-radius: 11px; }
  .confirmation-icon svg { width: 23px; height: 23px; }
  .confirmation-heading p { font-size: 13px; }
  .confirmation-reference { padding: 9px 11px; }
  .confirmation-details > div { grid-template-columns: minmax(76px, 26%) minmax(0, 1fr); gap: 8px; font-size: 13px; }
  .confirmation-actions { gap: 6px 14px; margin-top: 14px; }
  .confirmation-actions .btn-sg { width: 100%; }
  .confirmation-actions .confirmation-link { margin-inline: auto; }
}
</style>
