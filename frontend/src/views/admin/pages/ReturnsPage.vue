<!-- Mục đích: Tra cứu đơn để trả hàng và xem lịch sử phiếu trả. -->
<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ChevronRight } from 'lucide-vue-next'
import AdminSearch from '../components/AdminSearch.vue'
import OrderReturnForm from '../../../components/OrderReturnForm.vue'
import AfterSalesPanel from '../../../components/AfterSalesPanel.vue'
import { afterSalesApi, returnStatuses, refundStatusLabel, formatAfterSalesMoney as money } from '../../../services/afterSales'
import { formatOrderCode } from '../../../services/orderCode'
import { refreshOrders } from '../adminStore'

const route = useRoute()
const tab = ref(route.query.tab === 'HISTORY' ? 'HISTORY' : 'NEW')
const scope = ref('ALL')
const search = ref('')
const cases = ref([])
const loading = ref(false)
const error = ref('')
const selected = ref(null)
const date = value => value ? new Date(value).toLocaleString('vi-VN') : '—'
const code = order => order.order_code || formatOrderCode(order.order_id ?? order.id, order.order_date ?? order.created_at ?? order.date)
let pollTimer
let searchTimer
let version = 0

async function loadHistory(background = false) {
  clearTimeout(searchTimer)
  const requestVersion = ++version
  if (!background) loading.value = true
  error.value = ''
  try {
    const rows = await afterSalesApi.list(scope.value, search.value.trim())
    if (requestVersion === version) cases.value = rows
  } catch (reason) {
    if (requestVersion === version) error.value = reason.message || 'Chưa tải được lịch sử trả hàng.'
  } finally {
    if (requestVersion === version) loading.value = false
  }
}

function showDetails(order) {
  selected.value = { id: order.order_id ?? order.id, code: code(order) }
}

function refreshAfterReturn() {
  refreshOrders()
  if (tab.value === 'HISTORY') loadHistory(true)
}

function loadCurrentTab() {
  if (tab.value === 'HISTORY') loadHistory()
  else {
    version++
    clearTimeout(searchTimer)
    loading.value = false
  }
}

watch(tab, loadCurrentTab)
watch(scope, () => loadHistory())
watch(search, () => {
  version++
  clearTimeout(searchTimer)
  loading.value = true
  searchTimer = setTimeout(loadHistory, 250)
})
onMounted(() => {
  loadCurrentTab()
  pollTimer = setInterval(() => {
    if (tab.value === 'HISTORY' && !document.hidden && !selected.value && !loading.value) loadHistory(true)
  }, 30_000)
})
onBeforeUnmount(() => {
  version++
  clearInterval(pollTimer)
  clearTimeout(searchTimer)
})
</script>

<template>
  <div class="returns-page">
    <header class="admin-page-head"><h1>Trả hàng &amp; tiền hoàn</h1></header>

    <section class="admin-list" aria-label="Trả hàng và lịch sử phiếu trả">
      <div class="returns-tabs" role="group" aria-label="Phần trả hàng">
        <button type="button" :aria-pressed="tab === 'NEW'" @click="tab = 'NEW'">Trả theo mã đơn</button>
        <button type="button" :aria-pressed="tab === 'HISTORY'" @click="tab = 'HISTORY'">Lịch sử phiếu trả</button>
      </div>

      <div v-show="tab === 'NEW'" class="returns-entry">
        <OrderReturnForm :initial-code="String(route.query.order || '')" @updated="refreshAfterReturn" @history="showDetails" />
      </div>

      <div v-if="tab === 'HISTORY'" :aria-busy="loading">
        <div class="admin-list-toolbar">
          <AdminSearch v-model="search" label="Tìm phiếu trả" placeholder="Tìm mã phiếu, mã đơn hoặc tên khách…" />
          <select v-model="scope" class="sg-input admin-list-filter" aria-label="Trạng thái phiếu trả">
            <option value="ALL">Tất cả trạng thái</option>
            <option value="CLOSED">Đã hoàn tất</option>
            <option value="OPEN">Chưa hoàn tất</option>
          </select>
          <p v-if="!loading && !error" class="admin-list-counts" role="status"><span><strong>{{ cases.length }}</strong> phiếu trả</span></p>
        </div>

        <p v-if="loading" class="returns-empty" role="status">Đang tải phiếu trả…</p>
        <p v-else-if="error" class="returns-empty" role="alert">
          {{ error }}
          <button type="button" class="admin-list-reset" @click="loadHistory()">Thử lại</button>
        </p>
        <p v-else-if="!cases.length" class="returns-empty">Không có phiếu trả phù hợp.</p>
        <div v-else class="table-responsive" tabindex="0" role="region" aria-label="Bảng lịch sử phiếu trả">
          <table class="table returns-table admin-data-table" role="table">
            <colgroup>
              <col class="returns-col-case"><col><col class="admin-col-status"><col class="returns-col-amount"><col class="admin-col-actions-compact">
            </colgroup>
            <thead role="rowgroup">
              <tr role="row">
                <th scope="col">Mã phiếu trả / Mã đơn</th>
                <th scope="col">Khách hàng &amp; sản phẩm</th>
                <th scope="col">Trạng thái</th>
                <th scope="col" class="text-end">Tiền hoàn</th>
                <th scope="col">Thao tác</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr v-for="item in cases" :key="item.id" role="row">
                <td class="returns-case" role="cell">
                  <strong class="admin-record-code">{{ item.return_code || 'Phiếu trả' }}</strong>
                  <small>{{ code(item) }}</small>
                  <small>{{ date(item.created_at) }}</small>
                </td>
                <td class="returns-customer" role="cell">
                  <strong>{{ item.customer_name || 'Khách hàng' }}</strong>
                  <small v-for="(product, index) in item.items" :key="index">{{ product.name }} · {{ product.color }} / {{ product.size }} · Đã trả {{ product.good_quantity + product.damaged_quantity }}</small>
                </td>
                <td class="returns-state" role="cell"><span class="returns-status" :class="{ 'is-closed': item.status === 'COMPLETED' }">{{ returnStatuses[item.status] || item.status }}</span></td>
                <td class="returns-value text-end" role="cell">
                  <strong class="returns-amount">{{ money(item.refund_amount) }}</strong>
                  <small v-if="item.refund_status === 'SUCCESS'">{{ refundStatusLabel(item.refund_method) }}</small>
                </td>
                <td class="returns-action" role="cell">
                  <button type="button" class="btn btn-light returns-details" :aria-label="item.return_code ? `Chi tiết phiếu trả ${item.return_code}` : 'Chi tiết phiếu trả'" @click="showDetails(item)">Chi tiết <ChevronRight :size="14" aria-hidden="true" /></button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <AfterSalesPanel
      v-if="selected" :key="selected.id" :order-id="selected.id" :order-code="selected.code"
      admin start-open @updated="refreshAfterReturn" @close="selected = null"
    />
  </div>
</template>

<style scoped>
.returns-tabs {
  display: flex;
  gap: 16px;
  padding-inline: 16px;
  border-bottom: 1px solid var(--admin-line);
}
.returns-tabs button {
  min-height: 44px;
  padding: 0 3px;
  border-bottom: 2px solid transparent;
  color: var(--admin-muted);
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
}
.returns-tabs button[aria-pressed="true"] { border-bottom-color: var(--admin-accent); color: var(--admin-accent); }
.returns-tabs button:hover { color: var(--admin-accent); }
.returns-entry { padding: 16px; }
.returns-empty { padding: 26px 16px; text-align: center; color: var(--admin-muted); font-size: 13px; }
.returns-table { --admin-table-min: 786px; }
.returns-col-case { width: 206px; }
.returns-col-amount { width: 126px; }
.returns-table small { display: block; color: var(--admin-muted); font-size: 11px; }
.returns-amount { white-space: nowrap; font-variant-numeric: tabular-nums; }
.returns-status { display: inline-block; border-radius: 6px; background: #f1f5f9; padding: 4px 7px; color: #475569; font-size: 11px; }
.returns-status.is-closed { background: #edf7ef; color: #246647; }
.returns-table .returns-details { padding: 5px 8px; white-space: nowrap; }

@media (max-width: 767px) {
  .returns-table { --admin-table-min: 0px; }
  .returns-table, .returns-table tbody { display: block; }
  .returns-table colgroup { display: none; }
  .returns-table thead { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .returns-table tbody tr {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas: "case status" "customer customer" "value action";
    align-items: start;
    gap: 5px 10px;
    padding: 12px var(--admin-table-edge);
    border-bottom: 1px solid var(--admin-line);
  }
  .returns-table tbody tr:last-child { border-bottom: 0; }
  .returns-page .returns-table > tbody > tr > td { display: block; padding: 0; border: 0; overflow-wrap: anywhere; }
  .returns-case { grid-area: case; }
  .returns-customer { grid-area: customer; }
  .returns-state { grid-area: status; justify-self: end; }
  .returns-page .returns-table tbody .returns-value { grid-area: value; align-self: center; text-align: left; }
  .returns-action { grid-area: action; align-self: center; }
}
</style>
