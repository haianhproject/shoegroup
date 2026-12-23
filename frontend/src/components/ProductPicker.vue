<!-- Dùng chung phần chọn giày cho mua nhanh và trang chi tiết. -->
<script setup>
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Minus, Plus, ShoppingBag, X } from '@lucide/vue'
import { vDialogFocus } from '../directives/dialogFocus'
import { api } from '../services/apiClient'
import { normalizeProduct, useProductVariants, effectivePrice } from '../composables/useProductVariants'
import { addToCart, cartState, formatCurrency, showDrawer } from '../stores/cartStore'
import { notify } from '../stores/uiStore'

const props = defineProps({ product: { type: Object, required: true }, quick: Boolean })
const emit = defineEmits(['close'])
const router = useRouter()
const product = shallowRef(props.product)
const busy = ref(false)
const lifetime = new AbortController()
onBeforeUnmount(() => lifetime.abort())
const error = ref('')
const failedImage = ref(false)
const viewingPhoto = ref(false)
function closePhoto() { viewingPhoto.value = false }
const { selectedColor, selectedSize, selectedVariant, colors, availableSizes, quantity,
  selectColor, selectSize, sizeStock, currentPrice, buildCartPayload } = useProductVariants(product)
const photo = computed(() => selectedColor.value?.image || product.value.image_url)
const inCart = computed(() => selectedVariant.value ? cartState.items.reduce((sum, item) =>
  Number(item.variant_id) === selectedVariant.value.id ? sum + Number(item.quantity) : sum, 0) : 0)
const remaining = computed(() => Math.max(0, (selectedVariant.value?.stock || 0) - inCart.value))
const ready = computed(() => !busy.value && !!selectedVariant.value && remaining.value >= quantity.value)
const stockText = computed(() => {
  if (!product.value.in_stock || !colorAvailable(selectedColor.value)) return 'Màu này hiện đã hết hàng'
  if (!selectedSize.value) return 'Chọn cỡ giày để tiếp tục'
  if (!remaining.value) return 'Bạn đã có đủ số lượng còn lại trong giỏ'
  return inCart.value ? 'Đã có ' + inCart.value + ' trong giỏ · Có thể thêm ' + remaining.value : 'Còn ' + remaining.value + ' đôi'
})
function colorAvailable(color) {
  return product.value.variants.some(v => v.color === color?.name && v.stock > 0)
}
watch(() => props.product, row => { product.value = row })
watch(photo, () => { failedImage.value = false; closePhoto() })
watch([selectedColor, selectedSize, quantity], () => { error.value = '' }, { flush: 'sync' })

async function submit(buyNow) {
  if (!ready.value) return
  const before = product.value
  const chosen = selectedVariant.value
  busy.value = true
  error.value = ''
  try {
    const latest = normalizeProduct(await api.get('/v2/products/' + before.id_product, { signal: lifetime.signal }))
    if (lifetime.signal.aborted || product.value !== before || selectedVariant.value !== chosen) return
    const fresh = latest.variants.find(v => v.id === chosen.id)
    if (!fresh || fresh.color !== chosen.color || fresh.size !== chosen.size ||
        fresh.standard !== chosen.standard || fresh.stock < quantity.value + inCart.value ||
        effectivePrice(fresh) !== effectivePrice(chosen)) {
      product.value = latest
      selectColor(latest.colors.find(c => c.name === chosen.color) || selectedColor.value)
      error.value = 'Giá hoặc tồn kho vừa thay đổi. Vui lòng kiểm tra và chọn lại cỡ.'
      return
    }
    const payload = buildCartPayload()
    if (!payload || !latest.in_stock) return
    payload.stockQuantity = fresh.stock
    const result = await addToCart(payload)
    if (!result.ok) { error.value = result.message; return }
    emit('close')
    if (buyNow) {
      notify({ type: 'success', title: 'Đã thêm vào giỏ', message: chosen.color + ' · ' + selectedSize.value, duration: 1800 })
      router.push('/checkout')
    } else {
      showDrawer()
    }
    quantity.value = 1
  } catch (err) {
    error.value = err.status === 404 ? 'Sản phẩm đã ngừng kinh doanh.' : 'Chưa kiểm tra được tồn kho. Vui lòng thử lại.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="picker" :class="{ quick }">
    <button v-if="photo && !failedImage" type="button" class="picture"
      :aria-label="'Xem ảnh lớn ' + product.product_name" aria-haspopup="dialog" @click="viewingPhoto = true">
      <img :src="photo" :alt="product.product_name + ' · ' + selectedColor?.name" @error="failedImage = true">
    </button>
    <div v-else class="picture">Đang cập nhật ảnh</div>
    <section class="choices">
      <div class="meta">{{ [product.brand_name, product.sport || product.category_name].filter(Boolean).join(' · ') }}</div>
      <component :is="quick ? 'h2' : 'h1'" class="title">{{ product.product_name }}</component>
      <div class="price" aria-live="polite">
        <strong>{{ currentPrice.variable ? 'Từ ' : '' }}{{ formatCurrency(currentPrice.value) }}</strong>
        <s v-if="currentPrice.value < currentPrice.original">{{ formatCurrency(currentPrice.original) }}</s>
      </div>
      <fieldset :disabled="busy">
        <legend>Màu sắc</legend>
        <div class="colors">
          <button v-for="color in colors" :key="color.name" type="button" :aria-pressed="selectedColor?.name === color.name"
            :title="color.name" :class="{ depleted: !colorAvailable(color) }" @click="selectColor(color)">
            <img v-if="color.image" :src="color.image" alt="">
            <i v-else :style="{ background: color.hex }"></i>{{ color.name }}
          </button>
        </div>
      </fieldset>
      <fieldset :disabled="busy">
        <legend>Chọn kích cỡ</legend>
        <div class="sizes">
          <button v-for="size in availableSizes" :key="size" type="button" :aria-pressed="size === selectedSize"
            :disabled="!sizeStock(size)" @click="selectSize(size)">{{ size }}</button>
        </div>
      </fieldset>
      <div class="quantity">
        <div>
          <button type="button" aria-label="Giảm số lượng" :disabled="busy || quantity <= 1" @click="quantity--"><Minus :size="15"/></button>
          <span>{{ quantity }}</span>
          <button type="button" aria-label="Tăng số lượng" :disabled="busy || quantity >= remaining" @click="quantity++"><Plus :size="15"/></button>
        </div>
        <span role="status">{{ stockText }}</span>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="actions" :class="{ ready }">
        <button type="button" :disabled="!ready" @click="submit(false)"><ShoppingBag :size="17"/> Thêm vào giỏ</button>
        <button type="button" :disabled="!ready" @click="submit(true)">{{ busy ? 'Đang kiểm tra…' : 'Mua ngay' }}</button>
      </div>
      <div v-if="!quick" class="more">
        <details>
          <summary>Thông tin sản phẩm</summary>
          <p v-if="product.description">{{ product.description }}</p>
          <p v-for="item in [product.category_name, product.material_name].filter(Boolean)" :key="item">{{ item }}</p>
        </details>
        <details>
          <summary>Giao hàng và trả hàng</summary>
          <p>Giao hàng toàn quốc. Theo dõi đơn và yêu cầu trả hàng trong 14 ngày từ khi nhận tại mục Đơn hàng của tôi.</p>
        </details>
      </div>
    </section>
  </div>
  <Teleport to="body">
    <div v-if="viewingPhoto" v-dialog-focus="closePhoto" class="photo-viewer"
      role="dialog" aria-modal="true" :aria-label="product.product_name" @click="closePhoto">
      <button class="close-photo" type="button" aria-label="Đóng ảnh"><X :size="24" /></button>
      <img :src="photo" :alt="product.product_name + ' · ' + selectedColor?.name">
    </div>
  </Teleport>
</template>

<style scoped>
.picker { display:grid; grid-template-columns:minmax(0,1.1fr) minmax(0,1fr); gap:clamp(24px,4vw,64px); align-items:start; color:var(--sg-ink); font-family:var(--sg-body); }
.picture { position:relative; display:grid; place-items:center; aspect-ratio:1; overflow:hidden; border-radius:var(--sg-r-lg); background:#f5f5f5; width:100%; }
.picture img { width:auto; height:auto; max-width:100%; max-height:100%; object-fit:contain; border-radius:inherit; }
.picker:not(.quick) .picture {
  aspect-ratio:auto; width:fit-content; max-width:100%; justify-self:center;
}
.picker:not(.quick) .picture img { max-height:min(74dvh, 640px); }
.picker .picture:not(button) { min-height:200px; width:100%; color:var(--sg-muted); }
.picker button.picture { border:0; padding:0; border-radius:var(--sg-r-lg); cursor:zoom-in }
.photo-viewer {
  position:fixed; inset:0; z-index:2000; display:grid; place-items:center;
  background:rgb(9 19 31 / 92%); cursor:zoom-out; overscroll-behavior:contain;
}
.photo-viewer img {
  width:auto; height:auto; max-width:96vw; max-height:94dvh;
  object-fit:contain; border-radius:6px;
}
.photo-viewer .close-photo {
  position:absolute; top:max(12px,env(safe-area-inset-top)); right:14px;
  width:44px; border:0; border-radius:50%; color:#fff; background:rgb(9 19 31 / 70%);
}
.photo-viewer .close-photo:focus-visible { outline:2px solid #fff; outline-offset:2px }
.choices { min-width:0; }
.meta { font-size:12px; font-weight:650; text-transform:uppercase; letter-spacing:.08em; color:var(--sg-muted); }
.title { margin:7px 0 12px; text-wrap:balance; overflow-wrap:anywhere; }
.price { display:flex; align-items:baseline; flex-wrap:wrap; gap:10px; color:var(--sg-primary); font-size:25px; }
.price s { font-size:15px; color:var(--sg-muted); }
fieldset { margin:20px 0 0; min-width:0; padding:0; border:0 }
legend { margin-bottom:8px; font-size:14px; font-weight:650 }
button { display:inline-flex; align-items:center; justify-content:center; min-height:44px; gap:7px; border:1px solid var(--sg-line); border-radius:var(--sg-r); font:600 14px var(--sg-body); cursor:pointer; transition:background .16s,border-color .16s; }
button:disabled { cursor:default; opacity:.55 }
button:enabled:hover { border-color:var(--sg-primary) }
.colors { display:flex; gap:8px; flex-wrap:wrap }
.colors button { padding:5px 12px 5px 5px }
.colors :is(img,i) { width:40px; height:36px; border-radius:5px; object-fit:cover }
.depleted { opacity:.65 }
button[aria-pressed=true] { box-shadow:inset 0 0 0 1px var(--sg-primary); border-color:var(--sg-primary); background:var(--sg-primary-soft); color:var(--sg-primary) }
.sizes { display:grid; grid-template-columns:repeat(auto-fill,minmax(72px,1fr)); gap:7px }
.sizes button { font-size:13px }
.sizes button[aria-pressed=true], .actions button:last-child { color:white; background:var(--sg-primary); border-color:var(--sg-primary) }
.sizes button:disabled { background:var(--sg-soft); text-decoration:line-through; color:var(--sg-muted) }
.quantity, .quantity>div { display:flex; gap:12px; align-items:center; font-size:13px }
.quantity { margin:18px 0; color:var(--sg-muted) }
.quantity>div { border:1px solid var(--sg-line); border-radius:var(--sg-r); color:var(--sg-ink); gap:4px }
.quantity button { border:0; width:42px }
.quantity>div span { min-width:20px; text-align:center; font-weight:650 }
[role=alert] { font-size:14px; color:#ac2931; margin-bottom:10px }
.actions { display:grid; grid-template-columns:1.15fr 1fr; gap:10px; background:white }
.actions button { height:50px; color:var(--sg-primary); border-color:var(--sg-primary); font-weight:700 }
.actions button:last-child:enabled:hover { background:var(--sg-primary-hover) }
.more { margin-top:22px; border-bottom:1px solid var(--sg-line) }
.more details { border-top:1px solid var(--sg-line); padding:14px 0; font-size:14px }
.more summary { cursor:pointer; font-weight:600 }
.more p { margin:9px 0; color:var(--sg-muted); line-height:1.65 }
.quick { grid-template-columns:42% minmax(0,1fr); gap:22px; padding:24px; align-items:center }
.quick .title { font:700 23px/1.24 var(--sg-body); margin-top:6px }
.quick .meta { padding-right:36px }
.quick button.picture { background:transparent; }
.quick .picture { grid-template: minmax(0,1fr) / minmax(0,1fr); }
.quick .price { font-size:21px }
.quick fieldset { margin-top:13px }
@media (min-width:801px) {
  .picker:not(.quick) { max-width:1120px; margin-inline:auto; }
  .picker:not(.quick) .picture { position:sticky; top:calc(var(--sg-header-height) + 20px) }
}
@media (max-width:800px) {
  .picker { grid-template-columns:minmax(0,1fr); gap:18px }
  .picture { justify-self:center }
  .picker:not(.quick) .picture img { max-height:min(48dvh, 400px); max-width:min(100%, 84vw) }
  .picker.quick { padding:0; gap:0 }
  .quick .picture { width:min(100%,28dvh); margin-top:16px; }
  .quick .meta { padding-right:0 }
  .quick .choices { padding:14px 16px 0 }
  .quick .title { font-size:20px; margin:4px 0 }
  .quantity { margin:12px 0 }
  .picker:not(.quick) .actions:not(.ready) { position:static; padding-top:0; box-shadow:none }
  .actions { position:sticky; bottom:0; z-index:2; padding:10px 0 max(10px,env(safe-area-inset-bottom)); box-shadow:0 -10px 12px -6px #fff }
  .actions button { font-size:13px; height:46px }
  .sizes { grid-template-columns:repeat(auto-fill,minmax(65px,1fr)) }
  fieldset { margin-top:14px }
}
@media (prefers-reduced-motion:reduce) { button {transition:none} }
</style>
