<!-- Mục đích: Bảng điều khiển tổng quan, biểu đồ và chỉ số vận hành của cửa hàng. -->
<script setup>
import { computed, ref, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import Chart from 'chart.js/auto'
import AdminIcon from '../components/AdminIcon.vue'
import {
  rangeOptions, dateRange, setRange, customRange, invalidDateRange, revenueRangeLabel, exportReport,
  statOrders, statRevenue, shippingRevenue, formatPrice,
  trendMode, setTrendMode, buildTrendData, isLoading, ordersInRange,
  avgOrderValue, buildOrderStatusData, paymentRevenueSummary,
  topProductsList, topProductsPeriod, topProductsDate, topProductsMonth, topProductsYear,
  revenuePeriod, revenueByPeriod, ordersLoadError, refreshOrders, lowStockList, lowStockCount
} from '../adminStore'

const trendCanvas = ref(null)
const refreshing = ref(false)
async function reloadOrders() {
  refreshing.value = true
  try { await refreshOrders() } finally { refreshing.value = false }
}
const periodOptions = [{ value: 'day', label: 'Ngày' }, { value: 'month', label: 'Tháng' }, { value: 'year', label: 'Năm' }]
const periodLabel = value => value.split('-').reverse().join('/')
const statusCanvas = ref(null)
const statusData = computed(buildOrderStatusData)
let trendChart = null, statusChart = null
const chartFont = { family: "'Be Vietnam Pro', sans-serif", size: 11 }

function renderTrend(theme) {
  if (!trendCanvas.value) return
  const { labels, data } = buildTrendData()
  if (trendChart) trendChart.destroy()
  trendChart = new Chart(trendCanvas.value, {
    type: 'bar',
    data: {
      labels: labels.map(periodLabel),
      datasets: [
        { label: 'Đơn hàng', data, backgroundColor: theme.bar, hoverBackgroundColor: theme.accent, borderRadius: 5, maxBarThickness: 36 },
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { intersect: false, mode: 'index' },
      plugins: {
        legend: { display: false },
        tooltip: theme.tooltip
      },
      scales: {
        x: { grid: { display: false }, border: { display: false }, ticks: { color: theme.muted, font: chartFont, maxRotation: 0, autoSkip: true, maxTicksLimit: 8 } },
        y: { beginAtZero: true, border: { display: false }, grid: { color: theme.line }, ticks: { precision: 0, color: theme.muted, font: chartFont, padding: 8 } }
      }
    }
  })
}

function renderStatus(tooltip) {
  if (!statusCanvas.value) return
  const { labels, data, colors } = statusData.value
  if (statusChart) statusChart.destroy()
  statusChart = new Chart(statusCanvas.value, {
    type: 'doughnut',
    data: { labels, datasets: [{ data, backgroundColor: colors, borderWidth: 3, borderColor: '#fff', hoverOffset: 4 }] },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false, cutout: '72%',
      plugins: {
        legend: { display: false },
        tooltip
      }
    }
  })
}

function renderAll() {
  const canvas = trendCanvas.value || statusCanvas.value
  if (!canvas) return
  const style = getComputedStyle(canvas)
  const line = style.getPropertyValue('--admin-line').trim()
  const tooltip = {
    backgroundColor: '#fff',
    titleColor: style.color,
    bodyColor: style.color,
    borderColor: line,
    borderWidth: 1,
    padding: 11,
    cornerRadius: 8,
    titleFont: chartFont,
    bodyFont: chartFont,
  }
  renderTrend({
    line,
    tooltip,
    muted: style.getPropertyValue('--admin-muted').trim(),
    accent: style.getPropertyValue('--admin-accent').trim(),
    bar: style.getPropertyValue('--overview-bar-color').trim(),
  })
  renderStatus(tooltip)
}
watch([dateRange, trendMode, isLoading, ordersInRange], () => nextTick(renderAll), { deep: true })
onMounted(() => nextTick(renderAll))
onBeforeUnmount(() => { [trendChart, statusChart].forEach(chart => chart?.destroy()) })
</script>

<template>
  <div class="overview" :aria-busy="isLoading">
    <header class="overview-intro admin-page-head">
      <h1>Tổng quan</h1>
      <div class="overview-filters admin-segments" role="group" aria-label="Chọn khoảng thời gian">
        <button v-for="range in rangeOptions" :key="range.key" type="button" :aria-pressed="dateRange === range.key" @click="setRange(range.key)">{{ range.label }}</button>
      </div>
      <button type="button" class="btn btn-dark overview-export" @click="exportReport">
        <AdminIcon name="download" /> Xuất báo cáo
      </button>
    </header>

    <div v-if="dateRange === 'custom'" class="overview-custom-range">
      <div><label for="overview-date-from">Từ ngày</label><input id="overview-date-from" v-model="customRange.from" type="date" :max="customRange.to || undefined" :aria-invalid="invalidDateRange"></div>
      <span class="overview-date-divider" aria-hidden="true">—</span>
      <div><label for="overview-date-to">Đến ngày</label><input id="overview-date-to" v-model="customRange.to" type="date" :min="customRange.from || undefined" :aria-invalid="invalidDateRange"></div>
    </div>
    <p v-if="invalidDateRange" class="overview-data-error" role="alert">Ngày bắt đầu phải trước hoặc trùng ngày kết thúc.</p>
    <p v-if="isLoading" class="overview-loading" role="status">Đang cập nhật dữ liệu báo cáo…</p>
    <p v-if="ordersLoadError" class="overview-data-error" role="alert">{{ ordersLoadError }} <button type="button" :disabled="refreshing" @click="reloadOrders">{{ refreshing ? 'Đang tải…' : 'Thử tải lại' }}</button></p>

    <section class="overview-stats admin-surface" aria-label="Chỉ số tổng quan">
      <article class="overview-stat">
        <h2 title="Gồm mọi trạng thái, kể cả đơn hủy và đơn trả hàng">Đơn đã tạo</h2>
        <strong>{{ statOrders }}</strong>
      </article>
      <article class="overview-stat overview-revenue">
        <div class="overview-revenue-heading">
          <h2>Doanh thu ghi nhận</h2>
          <span v-if="revenueRangeLabel">{{ revenueRangeLabel }}</span>
        </div>
        <strong>{{ formatPrice(statRevenue) }}</strong>
        <small v-if="shippingRevenue > 0">Trong đó phí vận chuyển {{ formatPrice(shippingRevenue) }}</small>
      </article>
      <article class="overview-stat overview-average">
        <h2>Trung bình mỗi đơn</h2>
        <strong>{{ formatPrice(avgOrderValue) }}</strong>
      </article>
    </section>

    <div class="overview-chart-grid">
      <section class="overview-panel overview-trend">
        <div class="overview-panel-heading">
          <h2>Xu hướng đơn hàng</h2>
          <div class="overview-segments overview-segments-small" role="group" aria-label="Đơn vị biểu đồ">
            <button type="button" :class="{ 'is-active': trendMode === 'day' }" :aria-pressed="trendMode === 'day'" @click="setTrendMode('day')">Ngày</button>
            <button type="button" :class="{ 'is-active': trendMode === 'month' }" :aria-pressed="trendMode === 'month'" @click="setTrendMode('month')">Tháng</button>
          </div>
        </div>
        <div class="overview-chart overview-trend-chart">
          <canvas ref="trendCanvas" role="img" :aria-label="`Số đơn theo ${trendMode === 'day' ? 'ngày' : 'tháng'}, tổng ${statOrders} đơn`"></canvas>
          <div v-if="!isLoading && !statOrders" class="overview-chart-empty"><AdminIcon name="chart" /><strong>Chưa có đơn hàng trong kỳ</strong></div>
        </div>
      </section>
      <section class="overview-panel overview-order-status">
        <div class="overview-panel-heading"><h2>Trạng thái đơn hàng</h2></div>
        <div class="overview-chart overview-status-chart">
          <canvas ref="statusCanvas" role="img" :aria-label="'Biểu đồ trạng thái của ' + statOrders + ' đơn hàng'"></canvas>
          <div v-if="!isLoading && !statOrders" class="overview-chart-empty"><span class="overview-empty-ring" aria-hidden="true"></span><strong>Chưa có dữ liệu</strong></div>
        </div>
        <ul v-if="statusData.labels.length" class="overview-status-legend" aria-label="Số đơn theo trạng thái">
          <li v-for="(label, index) in statusData.labels" :key="label">
            <span :style="{ backgroundColor: statusData.colors[index] }" aria-hidden="true"></span>
            {{ label }} <strong>{{ statusData.data[index] }}</strong>
          </li>
        </ul>
      </section>
    </div>

    <section class="overview-panel">
      <div class="overview-panel-heading"><h2>Doanh thu theo thanh toán</h2></div>
      <div class="overview-payment-channels">
        <div class="overview-payment-channel">
          <h3><AdminIcon name="shop" />Tại cửa hàng</h3>
          <strong class="overview-channel-total">{{ formatPrice(paymentRevenueSummary.pos) }}</strong>
          <dl><div><dt>Tiền mặt</dt><dd>{{ formatPrice(paymentRevenueSummary.posCash) }}</dd></div><div><dt>Chuyển khoản</dt><dd>{{ formatPrice(paymentRevenueSummary.posTransfer) }}</dd></div></dl>
        </div>
        <div class="overview-payment-channel">
          <h3><AdminIcon name="globe" />Trên website</h3>
          <strong class="overview-channel-total">{{ formatPrice(paymentRevenueSummary.online) }}</strong>
          <dl><div><dt>Thu hộ (COD)</dt><dd>{{ formatPrice(paymentRevenueSummary.webCod) }}</dd></div><div><dt>Chuyển khoản</dt><dd>{{ formatPrice(paymentRevenueSummary.webTransfer) }}</dd></div></dl>
        </div>
      </div>
    </section>

    <section class="overview-panel overview-channel-revenue">
      <div class="overview-panel-heading">
        <h2>Doanh thu theo thời gian</h2>
        <div class="overview-segments overview-segments-small" role="group" aria-label="Đơn vị doanh thu">
          <button v-for="period in periodOptions" :key="period.value" type="button" :class="{ 'is-active': revenuePeriod === period.value }" :aria-pressed="revenuePeriod === period.value" @click="revenuePeriod = period.value">{{ period.label }}</button>
        </div>
      </div>
      <div class="overview-table-wrap overview-table-scroll">
        <table class="overview-table">
          <thead><tr><th scope="col">Kỳ ghi nhận</th><th scope="col" class="overview-align-right">Tại cửa hàng (POS)</th><th scope="col" class="overview-align-right">Website (Online)</th><th scope="col" class="overview-align-right">Tổng doanh thu</th></tr></thead>
          <tbody>
            <tr v-if="!revenueByPeriod.length"><td colspan="4"><div class="overview-empty"><strong>{{ isLoading ? 'Đang tải doanh thu…' : 'Chưa có doanh thu được ghi nhận trong kỳ' }}</strong></div></td></tr>
            <tr v-for="row in revenueByPeriod" :key="row.period"><td>{{ periodLabel(row.period) }}</td><td class="overview-align-right">{{ formatPrice(row.pos) }}</td><td class="overview-align-right">{{ formatPrice(row.online) }}</td><td class="overview-align-right overview-quantity">{{ formatPrice(row.total) }}</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <div class="overview-products-grid">
      <section class="overview-panel overview-products">
        <div class="overview-panel-heading"><h2>Sản phẩm bán chạy</h2><span class="overview-neutral-tag">Top 10</span></div>
        <div class="overview-product-filters">
          <label for="top-products-period">Xem theo
            <select id="top-products-period" v-model="topProductsPeriod"><option v-for="period in periodOptions" :key="period.value" :value="period.value">{{ period.label }}</option></select>
          </label>
          <label v-if="topProductsPeriod === 'day'" for="top-products-date">Ngày bán<input id="top-products-date" v-model="topProductsDate" type="date"></label>
          <label v-else-if="topProductsPeriod === 'month'" for="top-products-month">Tháng bán<input id="top-products-month" v-model="topProductsMonth" type="month"></label>
          <label v-else for="top-products-year">Năm bán<input id="top-products-year" v-model="topProductsYear" type="number" min="2000" max="9999" step="1"></label>
        </div>
        <div class="overview-table-wrap overview-table-scroll">
          <table class="overview-table">
            <thead><tr><th scope="col">Hạng</th><th scope="col">Sản phẩm</th><th scope="col">Thương hiệu</th><th scope="col" class="overview-align-right">Đã bán</th></tr></thead>
            <tbody>
              <tr v-if="!topProductsList?.length"><td colspan="4"><div class="overview-empty"><AdminIcon name="box" /><strong>{{ isLoading ? 'Đang tải sản phẩm…' : 'Chưa có sản phẩm bán ra' }}</strong></div></td></tr>
              <tr v-for="(product, index) in topProductsList" :key="product.id"><td><span class="overview-rank" :class="{ 'is-first': index === 0 }">{{ String(index + 1).padStart(2, '0') }}</span></td><td class="overview-product-name" :title="product.name">{{ product.name }}</td><td class="overview-muted">{{ product.brand }}</td><td class="overview-align-right overview-quantity">{{ product.quantity }}</td></tr>
            </tbody>
          </table>
        </div>
      </section>
      <section class="overview-panel overview-inventory">
        <div class="overview-panel-heading"><h2>Sản phẩm hết hàng <span class="overview-stock-count" :class="{ 'has-alert': lowStockCount > 0 }">{{ lowStockCount }}</span></h2></div>
        <div class="overview-table-wrap overview-table-scroll">
          <table class="overview-table">
            <thead><tr><th scope="col">Sản phẩm</th><th scope="col">Màu sắc</th><th scope="col">Kích cỡ</th><th scope="col" class="overview-align-right">Trạng thái</th></tr></thead>
            <tbody>
              <tr v-if="!lowStockList.length"><td colspan="4"><div class="overview-empty"><AdminIcon name="box" /><strong>{{ isLoading ? 'Đang kiểm tra tồn kho…' : 'Không có sản phẩm hết hàng' }}</strong></div></td></tr>
              <tr v-for="variant in lowStockList" :key="variant.id"><td class="overview-product-name" :title="variant.product_name">{{ variant.product_name }}</td><td class="overview-muted">{{ variant.color }}</td><td class="overview-muted">{{ variant.size }}</td><td class="overview-align-right"><span class="overview-stock-label">Hết hàng</span></td></tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.overview { --overview-bar-color: #858cc8; display: flex; flex-direction: column; gap: var(--admin-page-gap); color: var(--admin-ink); }
.overview input, .overview select { font: inherit; }
.overview-data-error { padding: 12px; border: 1px solid var(--admin-danger-line); border-radius: 8px; background: var(--admin-danger-soft); color: var(--admin-danger-dark); font-size: 12px; }
.overview-data-error button { margin-left: 8px; text-decoration: underline; }
.overview-channel-total { display: block; margin: 0 0 12px; font-size: 20px; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.overview-product-filters { display: flex; flex-wrap: wrap; align-items: end; gap: 12px; margin-bottom: 20px; }
.overview-product-filters label { display: flex; flex-direction: column; gap: 6px; color: #61616b; font-size: 11px; }
.overview-product-filters input, .overview-product-filters select { min-width: 120px; padding: 8px 10px; border: 1px solid #dedee3; border-radius: 6px; background: #fff; }
.overview :deep(svg) { width: 18px; height: 18px; flex-shrink: 0; }
.overview button { cursor: pointer; }
.overview button:focus-visible, .overview input:focus-visible { outline: 2px solid var(--admin-accent); outline-offset: 3px; }
.overview > .overview-intro { margin-bottom: 0; }
.overview-filters { margin-left: auto; }
.overview-export :deep(svg) { width: 16px; height: 16px; }
.overview-segments { display: flex; align-items: center; gap: 3px; padding: 4px; border: 1px solid var(--admin-line); border-radius: 9px; background: #fff; }
.overview-segments button { flex-shrink: 0; padding: 9px 15px; border: 0; border-radius: 6px; background: transparent; color: var(--admin-muted); font-size: 11px; font-weight: 500; white-space: nowrap; transition: color .15s, background .15s; }
.overview-segments button:hover { color: var(--admin-accent-dark); background: var(--admin-canvas); }
.overview-segments button.is-active { color: var(--admin-accent-dark); background: var(--admin-accent-soft); font-weight: 600; }
.overview-custom-range { display: flex; align-items: end; gap: 12px; padding: 10px var(--admin-table-edge); border: 1px solid #e7e7eb; border-radius: 10px; background: #fff; }
.overview-custom-range label { margin-right: 10px; color: #61616b; font-size: 11px; font-weight: 500; }
.overview-custom-range input { min-width: 158px; padding: 7px 10px; border: 1px solid #dedee3; border-radius: 6px; background: white; color: #222; font-size: 12px; }
.overview-date-divider { padding-bottom: 9px; color: #999; }
.overview-loading { margin: -10px 0; color: #777780; font-size: 12px; }
.overview-stats {
  display: grid;
  grid-template-columns: minmax(0, .8fr) minmax(0, 1.35fr) minmax(0, 1fr);
  align-items: center;
  padding-block: 15px;
}
.overview-stat { padding-inline: clamp(16px, 2vw, 30px); }
.overview-stat + .overview-stat { border-left: 1px solid var(--admin-line); }
.overview-stat h2 { color: var(--admin-muted); font-size: 13px; font-weight: 500; }
.overview-stat strong {
  display: block;
  margin-top: 4px;
  font-size: clamp(22px, 2vw, 29px);
  font-weight: 680;
  line-height: 1.25;
  letter-spacing: -.035em;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.overview-revenue small { display: block; margin-top: 3px; font-size: 12px; color: var(--admin-muted); }
.overview-revenue strong { color: var(--admin-accent-dark); }
.overview-revenue-heading { display: flex; align-items: baseline; flex-wrap: wrap; gap: 1px 10px; }
.overview-revenue-heading span { color: var(--admin-muted); font-size: 11px; }
.overview-chart-grid { display: grid; grid-template-columns: minmax(0, 1.9fr) minmax(312px, 1fr); gap: var(--admin-page-gap); }
.overview-panel { min-width: 0; overflow: hidden; padding: var(--admin-table-edge); border: 1px solid var(--admin-line); border-radius: var(--admin-radius-panel); background: var(--admin-panel); box-shadow: var(--admin-panel-shadow); }
.overview-panel-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.overview-panel-heading h2 { margin: 0; color: var(--admin-ink); font-size: 15px; font-weight: 650; letter-spacing: -.025em; line-height: 1.5; }
.overview-segments-small { gap: 0; padding: 3px; background: var(--admin-canvas); }
.overview-segments-small button { padding: 6px 11px; font-size: 10px; }
.overview-chart { position: relative; min-width: 0; }
.overview-trend-chart { height: clamp(210px, 38dvh, 285px); }
.overview-order-status { display: flex; flex-direction: column; }
.overview-status-chart { height: clamp(136px, 26dvh, 185px); }
.overview-status-legend { display: flex; flex-wrap: wrap; justify-content: center; gap: 5px 12px; padding: 0; margin: 12px 0 0; color: var(--admin-muted); font-size: 11px; list-style: none; }
.overview-status-legend li { display: flex; align-items: center; gap: 4px; }
.overview-status-legend li span { width: 8px; height: 8px; flex-shrink: 0; border-radius: 50%; }
.overview-status-legend strong { color: var(--admin-ink); }
.overview-chart-empty { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 20px; background: #ffffffed; text-align: center; }
.overview-chart-empty > :deep(svg) { width: 30px; height: 30px; margin-bottom: 6px; color: #b3b3bb; }
.overview-chart-empty strong { color: #5e5e69; font-size: 12px; font-weight: 500; }
.overview-empty-ring { width: 90px; height: 90px; margin-bottom: 12px; border: 13px solid #f0f0f3; border-radius: 50%; }
.overview-payment-channels { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 25px; }
.overview-payment-channel + .overview-payment-channel { padding-left: 25px; border-left: 1px solid #ececf0; }
.overview-payment-channel h3 { display: flex; align-items: center; gap: 8px; margin: 0 0 8px; font-size: 13px; font-weight: 600; }
.overview-payment-channel h3 :deep(svg) { color: #95959f; font-size: 15px; }
.overview-payment-channel dl { display: flex; flex-direction: column; gap: 8px; margin: 0; }
.overview-payment-channel dl > div { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 7px; }
.overview-payment-channel dt { color: var(--admin-muted); font-size: 12px; font-weight: 400; }
.overview-payment-channel dd { margin: 0; overflow-wrap: anywhere; font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; }
.overview-products-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--admin-page-gap); }
.overview-neutral-tag { flex-shrink: 0; padding: 5px 8px; border: 1px solid #e9e9ed; border-radius: 5px; background: #fafafa; color: #777780; font-size: 9px; }
.overview-table-wrap { overflow-x: auto; overscroll-behavior-x: contain; margin: 0 calc(-1 * var(--admin-table-edge)) calc(-1 * var(--admin-table-edge)); }
.overview-table-scroll { max-height: 350px; scrollbar-width: thin; scrollbar-color: #d9d9df transparent; }
.overview-table { width: 100%; border-collapse: collapse; font-size: 11px; }
.overview-table th { position: sticky; top: 0; z-index: 1; padding: 12px var(--admin-table-cell); border-top: 1px solid var(--admin-line); border-bottom: 1px solid var(--admin-line); background: var(--admin-canvas); color: var(--admin-muted); font-size: 11px; font-weight: 600; text-align: left; white-space: nowrap; }
.overview-table td { padding: 12px var(--admin-table-cell); border-bottom: 1px solid var(--admin-line); color: #43434e; vertical-align: middle; }
.overview-table :is(th, td):first-child { padding-inline-start: var(--admin-table-edge); }
.overview-table :is(th, td):last-child { padding-inline-end: var(--admin-table-edge); }
.overview-table tbody tr:last-child td { border-bottom: 0; }
.overview-table tbody tr:hover { background: #fcfcfd; }
.overview-table .overview-align-right { text-align: right; }
.overview-rank { display: inline-flex; align-items: center; justify-content: center; width: 27px; height: 27px; border-radius: 6px; background: #f4f4f6; color: #92929c; font-size: 10px; font-weight: 600; }
.overview-rank.is-first { background: var(--admin-gold-soft); color: var(--admin-gold-ink); }
.overview-product-name { min-width: 125px; max-width: 200px; font-weight: 500; line-height: 1.65; }
.overview-table .overview-muted { color: #92929c; }
.overview-table .overview-quantity { color: #17171d; font-weight: 650; font-variant-numeric: tabular-nums; }
.overview-stock-count { display: inline-flex; align-items: center; justify-content: center; min-width: 21px; min-height: 21px; margin-left: 7px; padding: 2px 6px; border-radius: 5px; background: #f1f1f4; color: #85858e; font-size: 10px; vertical-align: middle; }
.overview-stock-count.has-alert { background: var(--admin-warning-soft); color: var(--admin-warning); }
.overview-stock-label { display: inline-block; padding: 4px 7px; border: 1px solid #f5d8dd; border-radius: 5px; background: #fff5f6; color: #c90019; font-size: 9px; font-weight: 500; white-space: nowrap; }
.overview-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 9px; min-height: 164px; padding: 20px 6px; text-align: center; }
.overview-empty > :deep(svg) { display: flex; align-items: center; justify-content: center; width: 42px; height: 42px; padding: 11px; margin-bottom: 3px; border-radius: 11px; background: #f6f6f8; color: #adadb6; font-size: 19px; }
.overview-empty strong { color: #666671; font-size: 11px; font-weight: 500; }
@media (max-width: 1199px) {
  .overview-chart-grid { grid-template-columns: minmax(0, 1.5fr) minmax(280px, 1fr); }
  .overview-payment-channels { gap: 16px; }
  .overview-payment-channel + .overview-payment-channel { padding-left: 16px; }
  .overview-stat { padding-inline: 14px; }
  .overview-stat h2 { font-size: 12px; }
}
@media (max-width: 991px) {
  .overview-chart-grid, .overview-products-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 760px) {
  .overview-filters { order: 1; width: 100%; }
  .overview-filters button { flex: 1 0 auto; white-space: nowrap; }
  .overview-custom-range label { display: block; margin-bottom: 4px; }
  .overview-custom-range > div { flex: 1; min-width: 0; }
  .overview-custom-range input { width: 100%; min-width: 0; padding: 8px 5px; font-size: 12px; }
  .overview-date-divider { display: none; }
}
@media (max-width: 575px) {
  .overview .overview-filters button { padding-inline: 2px; font-size: 11px; }
  .overview-stats { grid-template-columns: minmax(0, .85fr) minmax(0, 1.3fr); row-gap: 10px; padding-block: 12px; }
  .overview-stat { padding-inline: 12px; }
  .overview-stat strong { font-size: 18px; }
  .overview-revenue-heading span { font-size: 10px; }
  .overview-stats .overview-average {
    grid-column: 1 / -1;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    flex-wrap: wrap;
    padding-top: 7px;
    border-left: 0;
    border-top: 1px solid var(--admin-line);
  }
  .overview-average strong { font-size: 15px; }
  .overview-panel-heading { gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
  .overview-panel-heading h2 { font-size: 13px; }
  .overview-segments-small button { padding: 6px 9px; font-size: 9px; }
  .overview-trend-chart { height: 240px; }
  .overview-table td { font-size: 10px; }
  .overview-payment-channels { grid-template-columns: minmax(0, 1fr); }
  .overview-payment-channel + .overview-payment-channel { padding: 12px 0 0; border-top: 1px solid var(--admin-line); border-left: 0; }
  .overview-channel-total { font-size: 17px; }
}
</style>
