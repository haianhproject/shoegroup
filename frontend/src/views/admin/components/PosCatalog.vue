<script setup>
import { computed, ref, watch } from 'vue'
import { Plus, Search, RotateCcw } from 'lucide-vue-next'
import PosQuantity from './PosQuantity.vue'
import {
  posSearch, posVariants, posSizeFilter, posColorFilter, posSizeOptions, posColorOptions,
  groupPosProducts, addToCart, formatPrice, fetchCatalog, catalogReady, catalogLoading, catalogError,
} from '../adminStore'

defineProps({ locked: Boolean, placeholder: String })
const onlyInStock = ref(false)
const selected = ref({})
const qty = ref({})
const list = ref(null)
const filtered = computed(() => !!(posSizeFilter.value || posColorFilter.value || posSearch.value.trim() || onlyInStock.value))
const variants = computed(() => onlyInStock.value ? posVariants.value.filter(v => v.stock > 0) : posVariants.value)
const products = computed(() => groupPosProducts(variants.value, selected.value))

function resetFilters() {
  posSizeFilter.value = ''
  posColorFilter.value = ''
  posSearch.value = ''
  onlyInStock.value = false
}
watch([posSearch, posSizeFilter, posColorFilter, onlyInStock], () => {
  if (list.value) list.value.scrollTop = 0
})
function selectColor(current, choice) {
  const sameSize = choice.sizes.find(v => v.standard === current.standard && v.size === current.size && v.stock > 0)
  selected.value[current.product_id] = (sameSize || choice.first).id
}
function count(v) {
  return Math.min(qty.value[v.id] || 1, v.stock)
}
async function add(v) {
  if (await addToCart(v, count(v))) delete qty.value[v.id]
}
</script>

<template>
  <section class="admin-list pos-catalog-panel" aria-label="Danh sách sản phẩm tại quầy">
    <div class="pos-catalog-toolbar">
      <label class="pos-search-box">
        <Search :size="16" aria-hidden="true" />
        <input v-model="posSearch" type="search" class="sg-input" aria-label="Tìm sản phẩm bán tại quầy" placeholder="Tìm tên, mã SP, SKU…">
      </label>
      <select id="pos-size-filter" v-model="posSizeFilter" class="sg-input" :class="{ filtered: posSizeFilter }" aria-label="Kích cỡ">
        <option value="">Kích cỡ</option>
        <option v-for="size in posSizeOptions" :key="size.value" :value="size.value">{{ size.label }}</option>
      </select>
      <select id="pos-color-filter" v-model="posColorFilter" class="sg-input" :class="{ filtered: posColorFilter }" aria-label="Màu sắc">
        <option value="">Màu sắc</option>
        <option v-for="color in posColorOptions" :key="color" :value="color">{{ color }}</option>
      </select>
      <button type="button" class="pos-stock-toggle" :aria-pressed="onlyInStock" @click="onlyInStock = !onlyInStock">
        <span aria-hidden="true"></span>Còn hàng
      </button>
      <button v-if="filtered" type="button" class="reset-filters" title="Xóa bộ lọc" aria-label="Xóa bộ lọc" @click="resetFilters">
        <RotateCcw :size="15" aria-hidden="true" />
      </button>
    </div>
    <div ref="list" class="pos-products-scroll">
      <div v-if="catalogError" class="pos-products-empty" role="alert">
        <p>{{ catalogError }}</p>
        <button type="button" class="btn btn-sm btn-light border" :disabled="catalogLoading" @click="fetchCatalog()">
          {{ catalogLoading ? 'Đang tải…' : 'Tải lại sản phẩm' }}
        </button>
      </div>
      <div v-else-if="!catalogReady" class="pos-products-empty" role="status">Đang tải sản phẩm và tồn kho…</div>
      <div v-else-if="!products.length" class="pos-products-empty">
        <p>{{ filtered ? 'Không tìm thấy sản phẩm phù hợp.' : 'Chưa có sản phẩm đang bán.' }}</p>
        <button v-if="filtered" type="button" class="btn btn-sm btn-light" @click="resetFilters">Xem tất cả sản phẩm</button>
      </div>
      <article v-for="{ id, choices, sizes, variant: v } in products" :key="id"
        class="pos-product-card" :class="{ 'is-unavailable': !v.stock }" :data-product="id">
        <img :src="v.image || placeholder" class="pos-product-image" :alt="v.product_name" loading="lazy" @error.once="$event.target.src = placeholder">
        <h3 :title="v.product_name">{{ v.product_name }}</h3>
        <strong class="unit-price">{{ formatPrice(v.price) }}</strong>
        <div class="variant-info">
          <div v-if="choices.length > 1" class="swatches" role="group" :aria-label="'Màu ' + v.product_name">
            <button v-for="choice in choices" :key="choice.first.color" type="button"
              :aria-label="choice.first.color" :title="choice.first.color" :aria-pressed="choice.first.color === v.color"
              @click="selectColor(v, choice)">
              <i class="color-dot" :style="{ backgroundColor: choice.first.color_hex || '#c4c5cf' }"></i>
            </button>
          </div>
          <i v-else-if="v.color" class="color-dot" :style="{ backgroundColor: v.color_hex || '#c4c5cf' }"></i>
          <span v-if="v.color" class="color-name">{{ v.color }}</span>
          <span v-if="v.sku" class="pos-product-sku" :title="v.sku">{{ v.sku }}</span>
        </div>
        <span class="pos-stock-count" :class="{ low: v.stock > 0 && v.stock <= 3 }">
          {{ v.no_variant ? 'Chưa có biến thể' : v.stock > 0 ? 'Còn ' + v.stock : 'Hết hàng' }}
        </span>
        <div class="product-controls">
          <div v-if="!v.no_variant" class="size-options" role="group" :aria-label="'Cỡ ' + v.product_name">
            <button v-for="size in sizes" :key="size.id" type="button"
              :aria-pressed="v.id === size.id" :class="{ 'sold-out': !size.stock }"
              :title="size.sku + ' · ' + formatPrice(size.price) + ' · Còn ' + size.stock"
              :aria-label="size.standard + ' ' + size.size + ', ' + size.color + ', còn ' + size.stock"
              @click="selected[id] = size.id">
              <small>{{ size.standard }}</small> {{ size.size }}
            </button>
          </div>
          <div class="pos-product-actions">
            <PosQuantity :value="count(v)" :max="v.stock" :disabled="locked"
              :label="'thêm ' + v.product_name + ', cỡ ' + v.size + ', màu ' + v.color" @change="qty[v.id] = $event" />
            <button type="button" @click="add(v)" :disabled="locked || !v.stock" class="pos-add-button"
              :aria-label="'Thêm ' + v.product_name + ' ' + v.color + ' ' + (v.size || '')">
              <Plus :size="15" aria-hidden="true" /> Thêm
            </button>
          </div>
        </div>
      </article>
    </div>
    <span class="sr-only" role="status">{{ products.length }} sản phẩm, {{ variants.length }} biến thể</span>
  </section>
</template>

<style scoped>
.pos-catalog-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  container: catalog / inline-size;
}
.pos-catalog-toolbar {
  display: flex;
  align-items: center;
  padding: 11px 14px;
  gap: 7px;
  border-bottom: 1px solid var(--admin-line);
}
.pos-search-box { position: relative; flex: 1; min-width: 0; }
.pos-search-box svg { position: absolute; top: 50%; left: 10px; transform: translateY(-50%); color: var(--admin-muted); }
.pos-catalog-toolbar .sg-input { min-height: 36px; height: 36px; padding: 5px 8px; font-size: 12px; }
.pos-catalog-toolbar input.sg-input { padding-left: 32px; }
.pos-catalog-toolbar select.sg-input { width: 88px; cursor: pointer; text-overflow: ellipsis; }
.pos-catalog-toolbar select.filtered { border-color: var(--admin-accent-line); background-color: var(--admin-accent-soft); color: var(--admin-accent-dark); }
.pos-stock-toggle, .reset-filters {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--admin-line);
  border-radius: 8px;
  min-height: 36px;
  padding-inline: 9px;
  gap: 6px;
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
}
.pos-stock-toggle span { width: 7px; height: 7px; border-radius: 50%; background: var(--admin-success); }
.pos-stock-toggle[aria-pressed=true] { border-color: var(--admin-success); background: var(--admin-success-soft); color: var(--admin-success-ink); }
.pos-stock-toggle:hover, .reset-filters:hover { border-color: var(--admin-accent); }
.pos-products-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: #cfcfd5 transparent;
}
.pos-products-empty { display: grid; justify-items: center; gap: 12px; padding: 48px 18px; text-align: center; color: var(--admin-muted); font-size: 13px; }
.pos-product-card {
  display: grid;
  grid-template-columns: 78px minmax(0, 1fr) auto;
  align-items: center;
  padding: 12px 15px;
  gap: 3px 13px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.pos-product-card + .pos-product-card { border-top: 1px solid #e9e9ee; }
.pos-product-card:hover { background: #fafafe; }
.pos-product-image { grid-row: span 3; width: 78px; height: 78px; object-fit: contain; background: var(--admin-canvas); border-radius: 10px; }
.pos-product-card h3 {
  font-size: 14px;
  font-weight: 620;
  margin: 0;
  letter-spacing: -.015em;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.unit-price, .pos-stock-count { text-align: right; }
.unit-price { font-size: 14px; font-weight: 650; }
.pos-stock-count { font-size: 11.5px; color: var(--admin-success-ink); }
.pos-stock-count.low { color: var(--admin-warning); }
.is-unavailable .pos-stock-count { color: var(--admin-danger); }
.variant-info { display: flex; align-items: center; gap: 6px; min-width: 0; min-height: 21px; }
.color-dot { display: block; flex: none; width: 13px; height: 13px; border-radius: 50%; border: 1px solid #10102230; }
.swatches { display: flex; gap: 3px; flex-wrap: wrap; }
.swatches button { display: grid; place-items: center; width: 22px; height: 22px; border: 1.5px solid transparent; border-radius: 50%; cursor: pointer; }
.swatches button[aria-pressed=true] { border-color: var(--admin-accent); }
.swatches button:hover { background-color: var(--admin-accent-soft); }
.color-name { font-size: 12px; color: var(--admin-ink); overflow-wrap: anywhere; }
.pos-product-sku { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11.5px; color: var(--admin-muted); }
.color-name + .pos-product-sku { border-left: 1px solid var(--admin-line); padding-left: 7px; }
.product-controls, .pos-product-actions, .size-options, .pos-add-button { display: flex; align-items: center; }
.product-controls { grid-column: 2 / -1; gap: 6px 10px; flex-wrap: wrap; margin-top: 4px; }
.size-options { flex: 1 1 130px; flex-wrap: wrap; gap: 4px; }
.size-options button {
  min-height: 30px;
  border: 1px solid var(--admin-line);
  padding: 3px 8px;
  border-radius: 7px;
  font-weight: 600;
  background: #fff;
  cursor: pointer;
}
.size-options small { font-size: 10px; font-weight: 450; color: var(--admin-muted); }
.size-options button[aria-pressed=true] { background: var(--admin-accent-soft); border-color: var(--admin-accent); color: var(--admin-accent-dark); }
.size-options button:hover { border-color: var(--admin-accent); }
.size-options .sold-out { color: #80818a; text-decoration: line-through; }
.pos-product-actions { margin-left: auto; gap: 7px; }
.pos-add-button {
  height: 32px;
  gap: 4px;
  background: var(--admin-accent);
  color: #fff;
  font-weight: 600;
  border-radius: 8px;
  padding-inline: 11px;
  cursor: pointer;
}
.pos-add-button:hover:not(:disabled) { background: var(--admin-accent-dark); }
@container catalog (max-width: 510px) {
  .pos-catalog-toolbar { display: grid; grid-template-columns: 1fr 1fr auto auto; padding: 9px 11px; gap: 6px; }
  .pos-search-box { grid-column: 1 / -1; }
  .pos-catalog-toolbar select.sg-input { width: 100%; }
  .pos-product-card { padding: 10px 12px; grid-template-columns: 54px minmax(0, 1fr) auto; gap: 3px 9px; }
  .pos-product-image { grid-row: span 2; width: 54px; height: 54px; }
  .product-controls { grid-column: 1 / -1; }
  .pos-product-card h3, .unit-price { font-size: 13px; }
  .pos-product-card h3 { white-space: normal; overflow-wrap: anywhere; }
  .size-options { flex-basis: 98px; }
  .size-options button { padding-inline: 6px; }
}
@container catalog (max-width: 390px) {
  .pos-catalog-toolbar { padding-inline: 9px; gap: 5px; }
  .pos-stock-toggle { padding-inline: 6px; }
  .pos-stock-toggle span { display: none; }
  .reset-filters { padding-inline: 6px; }
  .pos-catalog-toolbar select.sg-input { padding-inline: 3px; }
  .variant-info { flex-wrap: wrap; }
  .pos-product-sku { width: 100%; }
  .color-name + .pos-product-sku { border: none; padding-left: 0; }
}
</style>
