<script setup>
import { computed, ref, watch } from 'vue'
import { ShoppingBag, X } from '@lucide/vue'
import { vDialogFocus } from '../directives/dialogFocus'
import { effectivePrice, normalizeProduct } from '../composables/useProductVariants'
import { formatCurrency } from '../stores/cartStore'
import ProductPicker from './ProductPicker.vue'

const props = defineProps({ product: { type: Object, required: true } })
const shoe = computed(() => normalizeProduct(props.product))
const link = computed(() => ({
  name: 'ProductDetail', params: { id: shoe.value.id_product },
  query: shoe.value.preview ? { color: shoe.value.preview.color } : {},
}))
const price = computed(() => effectivePrice(shoe.value.preview || shoe.value))
const badge = computed(() => {
  if (!shoe.value.in_stock) return 'Hết hàng'
  const original = shoe.value.preview?.price
  if (price.value < original) {
    const percent = (1 - price.value / original) * 100
    return percent >= 1 ? '−' + Math.round(percent) + '%' : 'Ưu đãi'
  }
  return shoe.value.is_new ? 'Mới' : ''
})
const open = ref(false)
const failed = ref(false)
watch(shoe, () => { open.value = false; failed.value = false })
</script>

<template>
  <article class="shoe-card" :class="{ 'shoe-card-oos': !shoe.in_stock }">
    <router-link :to="link" class="shoe-image-link" tabindex="-1" aria-hidden="true">
      <img v-if="shoe.cover && !failed" :src="shoe.cover" :alt="shoe.product_name" loading="lazy" decoding="async" @error="failed = true">
      <span v-else>Đang cập nhật ảnh</span>
      <span v-if="badge" class="shoe-tag">{{ badge }}</span>
    </router-link>
    <div class="shoe-sub">{{ [shoe.brand_name, shoe.sport].filter(Boolean).join(' · ') }}</div>
    <router-link :to="link" class="shoe-name">{{ shoe.product_name }}</router-link>
    <div class="shoe-colors">{{ shoe.colors.map(c => c.name).join(' / ') }}</div>
    <div class="shoe-footer">
      <div class="shoe-price">
        <strong>{{ shoe.variablePrice ? 'Từ ' : '' }}{{ formatCurrency(price) }}</strong>
        <s v-if="price < shoe.preview?.price">{{ formatCurrency(shoe.preview.price) }}</s>
      </div>
      <button v-if="shoe.in_stock" class="shoe-add-to-cart" type="button"
        :aria-label="'Mua nhanh ' + shoe.product_name" title="Mua nhanh" @click="open = true">
        <ShoppingBag :size="19" :stroke-width="1.8"/>
      </button>
    </div>
  </article>
  <Teleport to="body">
    <Transition name="picker-fade">
      <div v-if="open" class="vm-overlay" @click.self="open = false">
        <div v-dialog-focus="() => open = false" class="quick-box" role="dialog" aria-modal="true"
          :aria-label="'Mua nhanh ' + shoe.product_name">
          <button class="close-quick" type="button" aria-label="Đóng" @click="open = false"><X :size="21"/></button>
          <div class="quick-scroll"><ProductPicker :product="shoe" quick @close="open = false"/></div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.shoe-card { display:flex; flex-direction:column; min-width:0; color:var(--sg-ink) }
.shoe-image-link { position:relative; display:grid; place-items:center; border-radius:var(--sg-r-lg); aspect-ratio:1; width:100%; overflow:hidden; background:#f5f5f5; color:var(--sg-muted); font-size:12px }
.shoe-image-link img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; transition:transform .32s ease }
.shoe-tag { position:absolute; left:10px; top:10px; background:var(--sg-primary); color:#fff; font-size:12px; font-weight:600; border-radius:6px; padding:5px 9px }
.shoe-card-oos img { opacity:.66 }
.shoe-card-oos .shoe-tag { background:white; color:var(--sg-ink-3) }
.shoe-sub,.shoe-colors { color:var(--sg-muted); font-size:13px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.shoe-sub { margin:13px 0 4px; font-size:11px; letter-spacing:.07em; font-weight:600; text-transform:uppercase }
.shoe-name { color:inherit; font-weight:600; line-height:1.4; font-size:16px; overflow-wrap:anywhere }
.shoe-name:hover { color:var(--sg-primary) }
.shoe-colors { margin:4px 0 8px }
.shoe-footer { margin-top:auto; min-height:44px; display:flex; align-items:center; justify-content:space-between; gap:4px }
.shoe-price { display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 8px; color:var(--sg-primary); font-size:17px; line-height:1.3; overflow-wrap:anywhere }
.shoe-price s { font-size:12px; color:var(--sg-muted) }
.shoe-add-to-cart,.close-quick { display:grid; place-items:center; flex:none; width:44px; height:44px; border-radius:50%; background:var(--sg-primary-soft); color:var(--sg-primary); cursor:pointer; transition:background .2s,color .2s }
.shoe-add-to-cart:hover { background:var(--sg-primary); color:#fff }
.vm-overlay { position:fixed; inset:0; z-index:1100; display:grid; place-items:center; padding:16px; background:#0a203877; backdrop-filter:blur(4px) }
.quick-box { position:relative; width:min(900px,100%); min-width:0; border-radius:18px; background:white; overflow:hidden }
.quick-scroll { max-height:calc(100dvh - 32px); overflow:auto; overscroll-behavior:contain }
.close-quick { position:absolute; top:8px; right:8px; z-index:4; background:white; box-shadow:var(--sg-shadow-sm) }
.picker-fade-enter-active,.picker-fade-leave-active { transition:opacity .18s }
.picker-fade-enter-from,.picker-fade-leave-to { opacity:0 }
@media (hover:hover) { .shoe-card:hover .shoe-image-link img { transform:scale(1.035) } }
@media (max-width:800px) {
  .vm-overlay { align-items:end; padding:0; grid-template-columns:minmax(0,1fr) }
  .quick-box { border-radius:18px 18px 0 0; width:min(100%,520px) }
  .quick-scroll { max-height:94dvh }
}
@media (max-width:600px) {
  .shoe-name,.shoe-price { font-size:14px }
  .shoe-sub { font-size:10px }
  .shoe-colors { font-size:12px }
}
@media (prefers-reduced-motion:reduce) {
  .shoe-image-link img,.picker-fade-enter-active,.picker-fade-leave-active { transition:none }
  .shoe-card:hover .shoe-image-link img { transform:none }
}
</style>
