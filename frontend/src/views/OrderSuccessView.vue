<!-- Xác nhận sau khi đặt hàng và tra đơn chính chủ khi tải lại trang. -->
<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ArrowRight, Check, Package } from 'lucide-vue-next'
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
          <Check v-else :size="30" :stroke-width="2.7" aria-hidden="true" />
        </span>
        <h1 id="confirmation-title">{{ closed ? 'Chi tiết đơn hàng' : 'Cảm ơn bạn đã đặt hàng' }}</h1>
        <p v-if="confirmation.status === 'PENDING'">ShoeGroup đã nhận đơn và sẽ xác nhận trước khi giao.</p>
        <p v-else-if="confirmation.status === 'CONFIRMED'">Cửa hàng đang chuẩn bị đơn của bạn.</p>
        <p v-else-if="confirmation.status === 'SHIPPING'">Đơn hàng đang trên đường giao đến bạn.</p>
      </header>

      <div class="confirmation-summary-heading">
        <h2><Package :size="17" aria-hidden="true" /> Thông tin đơn hàng</h2>
        <span class="confirmation-status" :class="{ 'is-recorded': confirmation.status === 'PENDING', 'is-closed': closed }">
          {{ confirmation.status === 'PENDING' ? 'Đã ghi nhận' : confirmation.statusLabel }}
        </span>
      </div>

      <dl class="confirmation-details">
        <div class="confirmation-reference">
          <dt>Mã đơn hàng</dt>
          <dd><strong>#{{ confirmation.code || confirmation.id }}</strong></dd>
        </div>
        <div class="confirmation-total">
          <dt>Tổng tiền</dt>
          <dd>{{ formatCurrency(confirmation.total) }}</dd>
        </div>
        <div v-if="!closed && confirmation.address" class="confirmation-detail">
          <dt>Giao đến</dt>
          <dd>
            {{ confirmation.address }}
            <small v-if="waitingForDelivery && confirmation.eta">Dự kiến giao {{ confirmation.eta }}</small>
          </dd>
        </div>
        <div class="confirmation-detail">
          <dt>Thanh toán</dt>
          <dd>
            {{ confirmation.method }}
            <small v-if="confirmation.paymentStatus" :class="{ 'is-paid': paid }">{{ confirmation.paymentStatus }}</small>
          </dd>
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
  padding: clamp(28px, 6dvh, 48px) 20px 32px;
  background: linear-gradient(#fff, var(--sg-soft));
  color: var(--sg-ink);
}

.order-confirmation {
  max-width: 620px;
  margin-inline: auto;
}

.confirmation-heading { margin-bottom: clamp(20px, 4dvh, 32px); text-align: center; }
.confirmation-icon {
  display: grid;
  width: 60px;
  height: 60px;
  place-items: center;
  margin: 0 auto 16px;
  border-radius: 50%;
  background: #188247;
  box-shadow: 0 0 0 7px #e6f4ec;
  color: #fff;
}
.confirmation-icon.is-closed { background: var(--sg-primary); box-shadow: 0 0 0 7px var(--sg-primary-soft); }
.confirmation-heading h1 {
  margin: 0;
  font: 800 clamp(30px, 4.2vw, 42px) / 1.08 var(--sg-display);
  text-transform: uppercase;
}
.confirmation-heading p { margin: 8px auto 0; color: var(--sg-muted); font-size: 14px; }

.confirmation-summary-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--sg-line);
}
.confirmation-summary-heading h2 { display: flex; align-items: center; gap: 7px; margin: 0; font-size: 15px; font-weight: 700; }
.confirmation-summary-heading svg { color: var(--sg-primary); }
.confirmation-status { padding: 3px 9px; border-radius: 999px; background: var(--sg-primary-soft); color: var(--sg-primary); font-size: 12px; font-weight: 650; }
.confirmation-status.is-recorded { background: #e7f5ec; color: #246147; }
.confirmation-status.is-closed { background: #ecf0f3; color: var(--sg-muted); }

.confirmation-details {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  column-gap: 12px;
  margin: 0;
  border-bottom: 1px solid var(--sg-line);
  font-size: 14px;
}
.confirmation-details > div { min-width: 0; padding-block: 11px; }
.confirmation-details dt, .confirmation-details small { color: var(--sg-muted); }
.confirmation-details dd { margin: 0; font-weight: 550; overflow-wrap: anywhere; }
.confirmation-reference dt, .confirmation-total dt { margin-bottom: 3px; font-size: 13px; }
.confirmation-reference strong { font-size: 16px; font-weight: 700; }
.confirmation-total { text-align: right; }
.confirmation-total dd { color: var(--sg-primary); font-size: clamp(19px, 3.2vw, 24px); line-height: 1.2; font-weight: 750; }
.confirmation-detail {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: minmax(86px, 25%) minmax(0, 1fr);
  gap: 8px 12px;
  border-top: 1px solid var(--sg-line);
}
.confirmation-detail small { display: block; margin-top: 3px; font-size: 12px; }
.confirmation-detail small.is-paid { color: #246147; font-weight: 600; }

.confirmation-actions { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 8px 18px; margin-top: 20px; }
.confirmation-actions .btn-sg { display: inline-flex; align-items: center; justify-content: center; min-height: 42px; gap: 8px; }
.confirmation-link { display: inline-flex; align-items: center; min-height: 42px; color: var(--sg-primary); font-size: 14px; font-weight: 650; text-decoration: none; }
.confirmation-link:hover { text-decoration: underline; text-underline-offset: 3px; }
.confirmation-empty { text-align: center; }
.confirmation-empty h1 { margin: 0; font-family: var(--sg-body); font-size: 22px; }

@media (max-width: 480px) {
  .confirmation-page { padding: 22px 16px 18px; }
  .confirmation-heading { margin-bottom: 20px; }
  .confirmation-heading h1 { font-size: clamp(26px, 8.4vw, 30px); }
  .confirmation-icon { width: 48px; height: 48px; margin-bottom: 13px; }
  .confirmation-icon svg { width: 26px; height: 26px; }
  .confirmation-heading p, .confirmation-details { font-size: 13px; }
  .confirmation-details { grid-template-columns: minmax(0, 1fr) fit-content(42%); column-gap: 8px; }
  .confirmation-details > div { padding-block: 9px; }
  .confirmation-reference strong { font-size: 14px; }
  .confirmation-detail { grid-template-columns: 72px minmax(0, 1fr); column-gap: 8px; }
  .confirmation-actions { gap: 2px 14px; margin-top: 15px; }
  .confirmation-actions .btn-sg { width: 100%; min-height: 44px; padding-block: 10px; }
}
</style>
