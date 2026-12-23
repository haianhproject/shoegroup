<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { Search, RotateCcw, ArrowRight, CheckCircle2 } from 'lucide-vue-next'
import { afterSalesApi, refundStatusLabel, formatAfterSalesMoney as money } from '../services/afterSales'
const props = defineProps({ initialCode: String })
const emit = defineEmits(['updated', 'history'])
const code = ref(props.initialCode || '')
const order = ref(null)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const saved = ref(null)
const form = reactive({ lines: [], reason: '', method: 'CASH', key: '' })
const selected = computed(() => form.lines.filter(i => i.quantity > 0))
const validQuantity = i => Number.isSafeInteger(i.quantity) && i.quantity >= 0 && i.quantity <= i.remaining_quantity
const validLines = computed(() => selected.value.length > 0 && form.lines.every(validQuantity))
const wholeOrder = computed(() => validLines.value && form.lines.every(i => i.quantity === i.remaining_quantity))
const shipping = computed(() => Number(order.value?.shipping_fee || 0))
const goods = computed(() => Number(order.value?.goods_total ?? Math.max(0, Number(order.value?.total || 0) - shipping.value)))
const remaining = computed(() => Number(order.value?.remaining_refundable_amount || 0))

// Làm tròn lũy kế theo từng dòng để các lần trả cộng lại đúng tiền hàng đã giảm giá.
function lineRefund(i) {
  const cumulative = qty => Math.round(Number(i.net_line_total) * qty / i.quantity_original)
  return cumulative(i.returned_quantity + i.quantity) - cumulative(i.returned_quantity)
}
const refund = computed(() => validLines.value ? selected.value.reduce((sum, i) => sum + lineRefund(i), 0) : 0)
const incompatibleApi = computed(() => wholeOrder.value && Number(order.value?.shipping_refundable_amount) > 0)
const ready = computed(() => order.value?.can_request && validLines.value && !incompatibleApi.value
  && ['CASH', 'BANK'].includes(form.method) && refund.value <= remaining.value)
function seed(snapshot) {
  order.value = snapshot
  Object.assign(form, {
    lines: snapshot.items.map(i => ({
      ...i, quantity_original: Number(i.quantity), returned_quantity: Number(i.returned_quantity || 0),
      remaining_quantity: Number(i.remaining_quantity), quantity: 0,
    })),
    reason: '', method: /bank|chuyển khoản/i.test(snapshot.payment_method || '') ? 'BANK' : 'CASH',
    key: crypto.randomUUID(),
  })
}
async function lookup() {
  if (busy.value || loading.value || !code.value.trim()) return
  loading.value = true
  error.value = ''
  saved.value = null
  order.value = null
  try {
    seed(await afterSalesApi.lookup(code.value.trim()))
  } catch (e) {
    error.value = e.message || 'Không tìm thấy đơn hàng.'
  } finally {
    loading.value = false
  }
}
async function save() {
  if (busy.value) return
  if (!ready.value) {
    error.value = validLines.value ? 'Vui lòng kiểm tra hình thức hoàn tiền và tải lại đơn hàng.'
      : 'Nhập số lượng cần trả cho ít nhất một sản phẩm. Số lượng phải là số nguyên, không vượt phần còn được trả.'
    return
  }
  busy.value = true
  error.value = ''
  const body = {
    simple: true, request_key: form.key, reason: form.reason.trim(), refund_method: form.method,
    items: selected.value.map(i => ({ order_detail_id: i.order_detail_id, quantity: i.quantity })),
  }
  try {
    saved.value = await afterSalesApi.register(order.value.order_id, body)
    order.value = { ...order.value, can_request: false }
    emit('updated')
  } catch (e) {
    error.value = e.message || 'Chưa nhận được kết quả. Giữ nguyên phiếu và thử lại để tránh ghi nhận trùng.'
  } finally {
    busy.value = false
  }
}
onMounted(() => { if (code.value) lookup() })
watch(() => props.initialCode, value => {
  if (value && !busy.value) { code.value = value; lookup() }
})
</script>
<template>
  <div class="return-entry">
    <form class="entry-lookup" @submit.prevent="lookup">
      <label for="return-order-code" class="sr-only">Mã đơn hàng</label>
      <div>
        <Search :size="16" aria-hidden="true" />
        <input id="return-order-code" v-model="code" maxlength="100" placeholder="Nhập mã đơn SGVN…" :disabled="busy || loading" required>
      </div>
      <button class="btn btn-dark" type="submit" :disabled="busy || loading || !code.trim()">{{ loading ? 'Đang tìm…' : 'Tìm đơn' }}<ArrowRight :size="15" aria-hidden="true" /></button>
    </form>
    <p v-if="error" class="entry-note danger" role="alert">{{ error }}</p>
    <div v-if="saved" class="entry-success" role="status">
      <CheckCircle2 :size="24" />
      <div>
        <strong>{{ saved.refund_amount > 0 ? 'Đã nhận trả và hoàn tiền' : 'Đã nhận trả hàng' }}</strong>
        <p>Phiếu {{ saved.return_code || saved.return_id }} · {{ money(saved.refund_amount) }}
          <template v-if="saved.refund_amount > 0"> · {{ refundStatusLabel(saved.refund_method) }}</template>
        </p>
        <p v-if="saved.shipping_refund_amount > 0">Phiếu cũ đã hoàn phí vận chuyển {{ money(saved.shipping_refund_amount) }}</p>
        <p v-else-if="shipping > 0">Phí vận chuyển {{ money(shipping) }} được giữ lại trong doanh thu.</p>
        <button type="button" @click="emit('history', order)">Xem lịch sử trả hàng</button>
      </div>
    </div>
    <template v-if="order && !saved">
      <header class="entry-order">
        <div><strong>{{ order.order_code }}</strong> <span>{{ order.status }}</span></div>
        <button type="button" :disabled="busy" @click="emit('history', order)">Lịch sử trả hàng</button>
      </header>
      <p v-if="!order.can_request" class="entry-note">
        {{ order.items.length && order.items.every(i => !i.remaining_quantity) ? 'Đã trả hết sản phẩm trong đơn.' : 'Đơn hiện chưa thể nhận trả thêm.' }}
      </p>
      <form v-else novalidate @submit.prevent="save">
        <fieldset :disabled="busy" class="entry-layout">
          <div class="entry-products">
            <div class="entry-line entry-labels" aria-hidden="true"><span>Sản phẩm</span><span>Số lượng trả</span><span>Tiền hoàn</span></div>
            <div v-for="i in form.lines" :key="i.order_detail_id" class="entry-line" :class="{ exhausted: !i.remaining_quantity }">
              <div>
                <strong>{{ i.name }}</strong>
                <small>{{ [i.color, i.size].filter(Boolean).join(' / ') }} · Mua {{ i.quantity_original }}<template v-if="i.returned_quantity"> · Đã trả {{ i.returned_quantity }}</template></small>
              </div>
              <label>
                <input v-model.number="i.quantity" type="number" inputmode="numeric" min="0" :max="i.remaining_quantity" step="1"
                  :disabled="!i.remaining_quantity" @focus="$event.target.select()" @keydown.enter.prevent
                  :aria-invalid="!validQuantity(i)" :aria-label="'Số lượng trả ' + i.name + ' ' + i.color + ' ' + i.size">
                <span>/ {{ i.remaining_quantity }}</span>
              </label>
              <strong>{{ validQuantity(i) ? money(lineRefund(i)) : '—' }}</strong>
              <small v-if="!validQuantity(i)" class="danger">Nhập số nguyên từ 0 đến {{ i.remaining_quantity }}.</small>
            </div>
            <label class="entry-field">Ghi chú (không bắt buộc)
              <textarea v-model="form.reason" maxlength="500" rows="2" placeholder="Lý do trả hàng hoặc nội dung trao đổi với khách" />
            </label>
          </div>
          <aside class="entry-refund-summary">
            <h2>Chi tiết tiền hoàn</h2>
            <dl>
              <div><dt>Tổng tiền đơn</dt><dd>{{ money(order.total) }}</dd></div>
              <div><dt>Trừ phí vận chuyển</dt><dd>{{ shipping > 0 ? '−' : '' }}{{ money(shipping) }}</dd></div>
              <div class="entry-goods"><dt>Tiền hàng sau giảm giá</dt><dd>{{ money(goods) }}</dd></div>
              <template v-if="goods > remaining">
                <div><dt>Đã trừ ở các lần trước</dt><dd>−{{ money(goods - remaining) }}</dd></div>
                <div><dt>Còn được hoàn</dt><dd>{{ money(remaining) }}</dd></div>
              </template>
            </dl>
            <div class="entry-total" aria-live="polite"><span>Hoàn lần này</span><strong>{{ money(refund) }}</strong></div>
            <p v-if="shipping > 0">Phí vận chuyển không hoàn và vẫn tính vào doanh thu.</p>
            <label class="entry-field">Hình thức hoàn tiền
              <select v-model="form.method"><option value="CASH">Tiền mặt</option><option value="BANK">Chuyển khoản</option></select>
            </label>
            <p v-if="incompatibleApi" class="danger" role="alert">API cũ vẫn hoàn phí vận chuyển. Cập nhật API và tìm lại đơn trước khi trả hết hàng.</p>
            <p v-else-if="validLines && refund > remaining" class="danger" role="alert">Tiền hoàn vượt phần còn lại. Vui lòng tải lại đơn.</p>
            <p v-else>{{ selected.length ? 'Chỉ xác nhận khi đã nhận lại hàng và trả tiền cho khách.' : 'Nhập số lượng cần trả. Giữ 0 cho sản phẩm khách không trả.' }}</p>
            <button class="entry-submit" type="submit" :disabled="busy || !ready">
              <RotateCcw :size="16" />{{ busy ? 'Đang lưu…' : 'Xác nhận trả hàng và hoàn tiền' }}
            </button>
          </aside>
        </fieldset>
      </form>
    </template>
  </div>
</template>
<style scoped>
.return-entry { color: var(--admin-ink); }
.return-entry p { font-size: 12px; line-height: 1.7; color: var(--admin-muted); margin: 8px 0 14px; }
.entry-lookup { display: flex; gap: 8px; max-width: 540px; }
.entry-lookup > div { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; padding-inline: 10px; border: 1px solid var(--admin-line); border-radius: 8px; }
.entry-lookup > div:focus-within { border-color: var(--admin-accent); box-shadow: 0 0 0 3px var(--admin-focus-ring); }
.entry-lookup > div svg { flex-shrink: 0; color: var(--admin-muted); }
.entry-lookup input { min-width: 0; width: 100%; border: 0; background: transparent; padding-block: 8px; font: inherit; font-size: 12px; }
.entry-lookup > div input:focus-visible { outline: 0; }
.entry-lookup > button { min-width: 90px; }
.entry-success { margin-top: 14px; }
.entry-submit { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 40px; padding: 8px 14px; border-radius: 8px; background: var(--admin-accent); color: #fff; font-size: 12px; font-weight: 600; cursor: pointer; }
.entry-order, .entry-total, .entry-refund-summary dl > div {
  display: flex; justify-content: space-between; align-items: baseline; gap: 10px;
}
.entry-order {
  flex-wrap: wrap; align-items: center; margin-top: 12px; padding-block: 12px;
  border-block: 1px solid var(--admin-line); font-size: 13px;
}
.entry-order span { font-size: 12px; color: var(--admin-muted); margin-left: 8px; }
.entry-order button, .entry-success button { font-size: 12px; font-weight: 600; color: var(--admin-accent); cursor: pointer; }
.entry-order button:hover, .entry-success button:hover { text-decoration: underline; }
.entry-layout {
  display: grid; grid-template-columns: minmax(0, 1fr) minmax(310px, 35%);
  align-items: start; gap: 22px; min-width: 0; padding: 14px 0 4px; margin: 0; border: 0;
}
.entry-products { min-width: 0; }
.entry-line {
  display: grid; grid-template-columns: minmax(0, 1fr) 96px minmax(105px, auto);
  align-items: center; gap: 8px; padding: 10px 0; border-bottom: 1px solid var(--admin-line);
  font-size: 13px;
}
.entry-line strong { font-weight: 600; overflow-wrap: anywhere; }
.entry-line > :nth-child(3) { font-variant-numeric: tabular-nums; text-align: right; }
.entry-line small { display: block; margin-top: 3px; font-size: 11px; color: var(--admin-muted); }
.entry-line label { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--admin-muted); }
.entry-labels { color: var(--admin-muted); font-size: 12px; padding-block: 6px; }
.entry-line.exhausted { color: var(--admin-muted); }
.entry-field { display: grid; gap: 5px; margin-top: 14px; font-size: 12px; font-weight: 500; }
.entry-line input, .entry-field select, .entry-field textarea {
  background: #fff; color: var(--admin-ink); font: inherit; font-size: 13px;
  width: 100%; min-width: 0; padding: 8px 10px; border: 1px solid var(--admin-line); border-radius: 7px;
}
.entry-line input { max-width: 60px; padding: 7px; }
.entry-line input:disabled { background: #f5f6f9; }
.entry-field textarea { resize: vertical; }
.entry-refund-summary {
  padding: 15px; border-radius: 10px; background: #f7f8fa; border: 1px solid var(--admin-line);
}
.entry-refund-summary h2 { margin-bottom: 12px; font-size: 15px; font-weight: 650; }
.entry-refund-summary dl { display: grid; gap: 8px; margin: 0; font-size: 12px; }
.entry-refund-summary dt { color: var(--admin-muted); }
.entry-refund-summary dd { font-weight: 550; font-variant-numeric: tabular-nums; white-space: nowrap; }
.entry-goods dt { color: var(--admin-ink); }
.entry-total { border-top: 1px solid var(--admin-line); margin-top: 12px; padding-top: 10px; font-size: 13px; font-weight: 600; flex-wrap: wrap; }
.entry-total strong { font-variant-numeric: tabular-nums; font-size: 20px; color: var(--admin-accent-dark); }
.entry-refund-summary p { font-size: 11.5px; margin: 6px 0 10px; line-height: 1.5; }
.entry-submit { width: 100%; }
.return-entry button:disabled { opacity: .55; cursor: not-allowed; }
.entry-note, .entry-success { padding: 12px; border: 1px solid var(--admin-line); border-radius: 8px; }
.return-entry .danger { grid-column: 1/-1; color: #ab2941; }
.entry-success { display: flex; gap: 12px; color: #21643e; background: #f2faf5; font-size: 14px; }
.entry-success p { margin: 4px 0; }
.return-entry :focus-visible { outline: 2px solid var(--admin-accent); outline-offset: 2px; }
@media (max-width: 830px), (min-width: 1024px) and (max-width: 1140px) {
  .entry-layout { grid-template-columns: minmax(0, 1fr); gap: 14px; }
}
@media (max-width: 550px) {
  .entry-line { grid-template-columns: minmax(0, 1fr) 82px; gap: 5px; }
  .entry-line > strong { grid-column: 1/-1; text-align: left; }
  .entry-line > strong::before { content: "Tiền hoàn "; font-size: 12px; font-weight: 400; color: var(--admin-muted); }
  .entry-labels span:last-child { display: none; }
  .entry-order span { display: block; margin: 4px 0 0; }
  .entry-refund-summary { padding: 12px; }
}
</style>
