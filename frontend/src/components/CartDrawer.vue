<!-- Mục đích: Ngăn giỏ hàng trượt, cho phép xem và chỉnh sản phẩm trước khi thanh toán. -->
<script setup>
import StoreIllustration from './StoreIllustration.vue'
import { vDialogFocus } from '../directives/dialogFocus'
import { onUnmounted, computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  cartState, cartItems, cartCount, cartSubtotal,
  formatCurrency, increaseQuantity, decreaseQuantity, removeFromCart, clearCart,
  refreshCartAvailability, cartHasUnavailableItems, isCheckingCartStock,
  hideDrawer,
} from '../stores/cartStore'
import { notify } from '../stores/uiStore'
import { isAuthenticated } from '../stores/authStore'
import { api } from '../services/apiClient'
import { effectivePrice, normalizeProduct } from '../composables/useProductVariants'

const router = useRouter()
const route = useRoute()
const isOpen = computed(() => cartState.isDrawerOpen)

let lastUnavailableSignature = ''

const close = () => hideDrawer()

watch(() => route.fullPath, () => {
  if (isOpen.value) hideDrawer()
})

const checkCartStock = async ({ announceCurrent = false } = {}) => {
  const result = await refreshCartAvailability()
  if (!result.ok) return result
  const unavailable = [...result.outOfStock, ...result.insufficient]
  const signature = unavailable.map(item => `${item.id_product_detail}:${item.stockAvailability}:${item.stockQuantity}`).sort().join('|')
  const shouldAnnounce = unavailable.length > 0 && (announceCurrent || result.newlyUnavailable.length > 0) && signature !== lastUnavailableSignature
  if (shouldAnnounce) {
    if (result.outOfStock.length > 0) {
      notify({ type: 'error', title: 'Sản phẩm vừa hết hàng', message: `${result.outOfStock.length} sản phẩm trong giỏ hiện không còn bán hoặc đã hết hàng.` })
    } else {
      notify({ type: 'warning', title: 'Số lượng trong kho đã thay đổi', message: 'Một số sản phẩm không còn đủ số lượng. Vui lòng giảm số lượng.' })
    }
  }
  lastUnavailableSignature = signature
  return result
}

const onVisible = () => { if (document.visibilityState === 'visible' && isOpen.value) checkCartStock() }

watch(isOpen, async (open, _, onCleanup) => {
  if (!open) return
  let active = true
  let stockPollTimer
  onCleanup(() => {
    active = false
    if (stockPollTimer) window.clearInterval(stockPollTimer)
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('focus', onVisible)
  })

  await checkCartStock({ announceCurrent: true })
  if (!active || !isOpen.value) return
  stockPollTimer = window.setInterval(() => checkCartStock(), 30000)
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('focus', onVisible)
  fetchSuggestions()
})

onUnmounted(hideDrawer)

const goCheckout = async () => {
  const stockResult = await checkCartStock({ announceCurrent: true })
  if (!stockResult.ok) { notify({ type: 'warning', title: 'Chưa kiểm tra được tồn kho', message: 'Vui lòng thử lại.' }); return }
  if (stockResult.outOfStock.length || stockResult.insufficient.length || cartHasUnavailableItems.value) {
    notify({ type: 'error', title: 'Chưa thể thanh toán', message: 'Hãy xóa sản phẩm hết hàng hoặc giảm số lượng.' }); return
  }
  if (!isAuthenticated.value) { notify({ type: 'warning', title: 'Cần đăng nhập', message: 'Vui lòng đăng nhập để thanh toán.' }); router.push('/login'); hideDrawer(); return }
  hideDrawer()
  router.push('/checkout')
}

const productLink = item => ({
  name: 'ProductDetail',
  params: { id: item.id_product },
  query: { color: item.color?.color_label || item.color?.color_name },
})
const attrsOf = (item) => {
  return [{ label: 'Cỡ', value: [item.size?.standard,item.size?.size_name].filter(Boolean).join(' ') }, { label: 'Màu', value: item.color?.color_label }].filter(x => x.value)
}
const handleIncrease = async (item) => { const r = await increaseQuantity(item.id_product_detail); if (!r.ok) notify({ type: 'warning', message: r.message }) }
const handleDecrease = async (id) => { const r = await decreaseQuantity(id); if (!r.ok && r.message !== 'Số lượng tối thiểu là 1') notify({ type: 'warning', message: r.message }) }
const handleRemove = async (item) => { const r = await removeFromCart(item.id_product_detail); if (!r.ok) notify({ type: 'warning', message: r.message }) }

// Gợi ý mẫu còn hàng ngoài giỏ hiện tại.
const featured = ref([])
const suggestions = computed(() => featured.value
  .filter(p => !cartState.items?.some(item => Number(item.id_product) === Number(p.id)))
  .slice(0, 3))
const fetchSuggestions = async () => {
  if (featured.value.length) return
  try {
    const result = await api.get('/v2/products/featured?limit=4')
    const products = result.data || result
    if (Array.isArray(products)) {
      featured.value = products
        .filter(p => p.in_stock !== false)
        .filter(p => ![false, 0, '0'].includes(p.active ?? p.IsActive))
        .map(normalizeProduct).map(p => ({
          id: p.id_product, name: p.product_name, image: p.cover, variable: p.variablePrice,
          price: effectivePrice(p.preview || p), color: p.preview?.color,
        }))
    }
  } catch { featured.value = [] }
}

const addSuggestedToCart = async (p) => {
  // điều hướng sang chi tiết để chọn size/màu đầy đủ
  hideDrawer()
  router.push({ name: 'ProductDetail', params: {id: p.id}, query: {color:p.color} })
}
</script>

<template>
  <teleport to="body">
    <transition name="drawer-fade">
      <div v-if="isOpen" class="cart-drawer-overlay" @click.self="close">
        <aside v-dialog-focus="close" class="cart-drawer" role="dialog" aria-modal="true" aria-labelledby="cart-drawer-title" @click.stop @keydown.esc="close">
          <!-- Header -->
          <div class="drawer-header">
            <h2 id="cart-drawer-title" class="drawer-title">Giỏ hàng của bạn ({{ cartCount }})</h2>
            <button class="drawer-close" @click="close" aria-label="Đóng">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
            </button>
          </div>

          <!-- Body -->
          <div class="drawer-body">
            <div v-if="cartCount === 0" class="empty-state flex flex-col items-center justify-center text-center px-6 py-24">
              <StoreIllustration kind="bag" class="mb-5" />
              <h3 class="figma-display text-2xl font-bold text-slate-900 mb-2">Giỏ hàng của bạn đang trống</h3>
              <p class="text-sm text-slate-500 max-w-xs mb-7 leading-relaxed">Hãy lựa chọn cho mình đôi giày yêu thích để bắt đầu hành trình phong cách mới.</p>
              <router-link to="/products" class="btn-sg-warm inline-flex items-center gap-2" @click="close">
                <span>Khám phá sản phẩm ngay</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
              </router-link>
            </div>

            <div v-else class="cart-compact-list">
              <div class="cart-compact-item" :class="{ 'is-unavailable': item.isOutOfStock || item.hasInsufficientStock }" v-for="item in cartItems" :key="item.id_product_detail">
                <router-link :to="productLink(item)" class="cc-img" @click="close">
                  <img :src="item.color?.image || item.product?.image_url" :alt="item.product?.product_name">
                  <span v-if="item.isOutOfStock" class="cc-oos">HẾT HÀNG</span>
                </router-link>
                <div class="cc-info">
                  <div class="cc-heading">
                    <div class="cc-heading-copy">
                      <router-link :to="productLink(item)" class="cc-name" @click="close">{{ item.product?.product_name }}</router-link>
                      <div class="cc-variant">{{ attrsOf(item).map(a=>a.value).join(' / ') || '—' }}</div>
                    </div>
                    <div class="cc-price">{{ formatCurrency(item.subtotal) }}</div>
                  </div>
                  <div v-if="item.isOutOfStock" class="cc-alert">Biến thể đã hết hàng.</div>
                  <div v-else-if="item.hasInsufficientStock" class="cc-alert warn">Kho chỉ còn {{ item.stockQuantity }}.</div>
                  <router-link
                    v-if="item.isOutOfStock || item.hasInsufficientStock"
                    :to="productLink(item)"
                    class="cc-choose-variant"
                    @click="close"
                  ><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="mr-1 inline-block"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 21h5v-5"/></svg>Chọn biến thể khác</router-link>
                  <div class="cc-actions">
                    <div class="qty-compact">
                      <button :disabled="item.isOutOfStock || item.quantity <= 1" @click="handleDecrease(item.id_product_detail)" :aria-label="`Giảm số lượng ${item.product?.product_name}`">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 12h14"/></svg>
                      </button>
                      <span>{{ item.quantity }}</span>
                      <button :disabled="item.isOutOfStock || item.hasInsufficientStock || item.quantity >= Number(item.stockQuantity || 0)" @click="handleIncrease(item)" :aria-label="`Tăng số lượng ${item.product?.product_name}`">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 5v14M5 12h14"/></svg>
                      </button>
                    </div>
                    <div class="cc-unit-actions">
                      <span v-if="item.quantity > 1" class="cc-unit">{{ formatCurrency(item.unitPrice) }} / đôi</span>
                      <button class="cc-remove" @click="handleRemove(item)" :aria-label="`Xóa ${item.product?.product_name}`" title="Xóa">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6"/></svg>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <button class="btn-clear-compact" @click="clearCart">Xóa toàn bộ giỏ hàng</button>

              <!-- Gợi ý 3 sản phẩm -->
              <div class="suggest-box">
                <div class="suggest-head">
                  <span>GỢI Ý DÀNH CHO BẠN</span>
                  <router-link to="/products" class="suggest-link" @click="close">Xem thêm</router-link>
                </div>
                <div v-if="suggestions.length" class="suggest-grid-3">
                  <button v-for="p in suggestions" :key="p.id" class="suggest-card-3" @click="addSuggestedToCart(p)">
                    <span class="suggest-img">
                      <img :src="p.image" :alt="p.name" />
                    </span>
                    <span class="suggest-name">{{ p.name }}</span>
                    <span class="suggest-price">{{ p.variable ? 'Từ ' : '' }}{{ formatCurrency(p.price) }}</span>
                  </button>
                </div>
                <div v-else class="suggest-grid">
                  <router-link to="/products" class="suggest-card" @click="close">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>
                    <span>Khám phá thêm</span>
                  </router-link>
                  <router-link to="/products?filter=new" class="suggest-card" @click="close">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>
                    <span>Sản phẩm mới</span>
                  </router-link>
                </div>
              </div>
            </div>
          </div>

          <!-- Footer -->
          <div v-if="cartCount > 0" class="drawer-footer">
            <div class="footer-row">
              <span class="text-sm text-slate-500">Tạm tính ({{ cartCount }} sản phẩm)</span>
              <strong class="text-base text-slate-900 font-bold">{{ formatCurrency(cartSubtotal) }}</strong>
            </div>
            <div class="footer-row footer-shipping">
              <span class="text-xs text-slate-400">Phí vận chuyển</span>
              <span class="text-xs font-semibold text-slate-600">Tính khi thanh toán</span>
            </div>
            <button class="btn-checkout" :disabled="isCheckingCartStock || cartHasUnavailableItems" @click="goCheckout">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="mr-2 inline-block"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>{{ isCheckingCartStock ? 'ĐANG KIỂM TRA...' : 'Tiếp tục thanh toán' }}
            </button>
            <p class="footer-hint">Nhập mã giảm giá và chọn cách nhận hàng khi thanh toán.</p>
          </div>
        </aside>
      </div>
    </transition>
  </teleport>
</template>

<style scoped>
.cart-drawer-overlay {
  position: fixed;
  inset: 0;
  z-index: 3200;
  display: flex;
  justify-content: flex-end;
  background: rgba(14,14,14,.4);
  backdrop-filter: blur(2px);
}
.cart-drawer {
  width: 440px;
  max-width: 100vw;
  height: 100dvh;
  background: #fff;
  display: flex;
  flex-direction: column;
  box-shadow: -20px 0 60px -20px rgba(0,0,0,.35);
  animation: slideIn .28s cubic-bezier(.16,1,.3,1);
}
@keyframes slideIn { from { transform: translateX(100%); } to { transform: translateX(0); } }
.drawer-fade-enter-active, .drawer-fade-leave-active { transition: opacity .22s ease; }
.drawer-fade-enter-from, .drawer-fade-leave-to { opacity: 0; }
.drawer-fade-enter-active .cart-drawer, .drawer-fade-leave-active .cart-drawer { transition: transform .28s cubic-bezier(.16,1,.3,1); }
.drawer-fade-enter-from .cart-drawer { transform: translateX(100%); }
.drawer-fade-leave-to .cart-drawer { transform: translateX(100%); }

.drawer-header { display: flex; align-items: center; justify-content: space-between; padding: 20px 24px; border-bottom: 1px solid #E5E5E5; flex-shrink: 0; }
.drawer-title { font-family: var(--sg-body); font-weight: 700; font-size: 20px; letter-spacing: -.025em; margin: 0; color: #0E0E0E; }
.drawer-close { width: 36px; height: 36px; border: 0; background: #F0F0F0; border-radius: 999px; display: flex; align-items: center; justify-content: center; cursor: pointer; color: #0E0E0E; transition: background .2s ease; }
.drawer-close:hover { background: #E5E5E5; }

.drawer-body { flex: 1; overflow-y: auto; padding: 0; }
.drawer-body::-webkit-scrollbar { width: 6px; }
.drawer-body::-webkit-scrollbar-thumb { background: #d1d5db; border-radius: 999px; }
.empty-state { text-align: center; padding: 96px 24px; color: #737373; }
.empty-state i { font-size: 2.2rem; color: #ccc; display: block; margin-bottom: 12px; }
.empty-state h3 { font-family: var(--sg-body); font-size: 1.25rem; font-weight: 500; color: #0E0E0E; margin: 0 0 4px; }
.empty-state p { font-size: .875rem; margin: 0 0 20px; }
.btn-sg-dark { background: #0E0E0E; color: #fff; border: 1px solid #0E0E0E; padding: 12px 24px; border-radius: 8px; font-weight: 600; font-size: .8125rem; text-decoration: none; display: inline-block; transition: background .2s ease; }
.btn-sg-dark:hover { background: #333; }

.cart-compact-list { padding: 0 24px; }
.cart-compact-item { display: flex; gap: 14px; padding: 20px 0; border-bottom: 1px solid #E5E5E5; }
.cart-compact-item.is-unavailable { opacity: .6; background: #FAFAFA; margin: 0 -24px; padding-left: 24px; padding-right: 24px; }
.cc-img { width: 80px; height: 80px; background: #F0F0F0; border: 0; border-radius: 8px; overflow: hidden; flex-shrink: 0; position: relative; display: block; }
.cc-img img { width: 100%; height: 100%; object-fit: cover; object-position:var(--shoe-focus,50% 50%); }
.cc-oos { position: absolute; inset: 50% auto auto 50%; transform: translate(-50%,-50%); background: #0A0A0A; color: #fff; font-size: .6rem; font-weight: 800; padding: 3px 6px; white-space: nowrap; }
.cc-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.cc-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.cc-heading-copy { min-width: 0; }
.cc-name { font-family: var(--sg-body); font-weight: 650; font-size: 14px; overflow-wrap:anywhere; color: #0E0E0E; text-decoration: none; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.cc-variant { font-size: .75rem; color: #737373; margin-top: 3px; }
.cc-alert { font-size: .74rem; font-weight: 700; color: #0A0A0A; background: #f5f5f5; border-left: 2px solid #0A0A0A; padding: 4px 8px; }
.cc-alert.warn { border-color: #f59e0b; background: #fffbeb; color: #92400e; }
.cc-choose-variant { align-self: flex-start; color: #0A0A0A; font-size: .73rem; font-weight: 800; text-decoration: underline; text-underline-offset: 3px; }
.cc-choose-variant:hover { color: #b91c1c; }
.cc-actions { display: flex; flex-wrap:wrap; align-items: center; justify-content: space-between; gap: 8px; margin-top: 10px; }
.qty-compact { display: inline-flex; align-items: center; border: 1px solid #E5E5E5; border-radius: 8px; overflow: hidden; background: #fff; }
.qty-compact button { width: 28px; height: 28px; border: 0; background: transparent; display: flex; align-items: center; justify-content: center; cursor: pointer; color: #0A0A0A; }
.qty-compact button:disabled { opacity: .3; cursor: not-allowed; }
.qty-compact span { width: 32px; text-align: center; font-weight: 700; font-size: .84rem; border-left: 1px solid #eee; border-right: 1px solid #eee; line-height: 28px; }
.cc-price { font-weight: 600; font-size: .9375rem; color: #0E0E0E; white-space: nowrap; }
.cc-unit-actions { display: inline-flex; align-items: center; gap: 12px; }
.cc-unit { font-size: .7rem; color: #737373; white-space: nowrap; }
.cc-remove { border: 0; background: transparent; color: #999; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; cursor: pointer; border-radius: 4px; flex-shrink: 0; }
.cc-remove:hover { color: #0A0A0A; background: #f5f5f5; }

.btn-clear-compact { border: 0; background: transparent; color: #777; font-size: .76rem; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; margin: 12px 0 4px; cursor: pointer; padding: 0; }
.btn-clear-compact:hover { color: #0A0A0A; }

.suggest-box { margin: 8px 0 24px; border: 1px solid #E5E5E5; border-radius: 12px; padding: 16px; background: #FAFAFA; }
.suggest-head { display: flex; justify-content: space-between; align-items: center; font-size: .78rem; font-weight: 800; letter-spacing: .04em; color: #0A0A0A; margin-bottom: 10px; }
.suggest-link { font-size: .76rem; font-weight: 600; color: #0A0A0A; text-decoration: underline; }
.suggest-grid-3 { display: grid; grid-template-columns: repeat(3,1fr); gap: 10px; }
.suggest-card-3 { background: transparent; border: 0; border-radius: 0; overflow: hidden; padding: 0; display: flex; flex-direction: column; text-align: left; cursor: pointer; }
.suggest-img { width:100%; border-radius:8px; position: relative; display: block; aspect-ratio: 1; background: #f9fafb; overflow: hidden; }
.suggest-img img { width: 100%; height: 100%; object-fit: cover; object-position:var(--shoe-focus,50% 50%); }
.suggest-name { font-family: var(--sg-body); font-size: .75rem; font-weight: 500; color: #0E0E0E; padding: 6px 0 0; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-height: 2.5em; }
.suggest-price { font-size: .75rem; font-weight: 600; margin-top:auto; color: var(--sg-primary); overflow-wrap:anywhere; padding: 2px 0 0; }
.suggest-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.suggest-card { border: 1px dashed #d1d5db; border-radius: 6px; background: #fff; height: 72px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; text-decoration: none; color: #0A0A0A; font-size: .78rem; font-weight: 600; }

.drawer-footer { border-top: 1px solid #E5E5E5; padding: 20px 24px; background: #fff; flex-shrink: 0; }
.footer-row { display: flex; justify-content: space-between; font-size: .875rem; color: #0E0E0E; margin-bottom: 6px; }
.footer-shipping { color: #737373; margin-bottom: 16px; }
.btn-checkout { width: 100%; background: var(--sg-primary); color: #fff; border: 1px solid var(--sg-primary); border-radius: 8px; padding: 14px 18px; font-weight: 800; font-size: .88rem; letter-spacing: .02em; cursor: pointer; margin-top: 10px; box-shadow: 0 4px 14px rgb(27 94 132 / 0.25); transition: all .2s; }
.btn-checkout:hover:not(:disabled) { background: var(--sg-primary-hover); border-color: var(--sg-primary-hover); transform: translateY(-1px); box-shadow: 0 8px 20px rgb(27 94 132 / 0.35); }
.btn-checkout:disabled { opacity: .45; cursor: not-allowed; box-shadow: none; }
.footer-hint { text-align: center; font-size: .6875rem; color: #737373; margin: 12px 0 0; }

@media (max-width: 480px) {
  .cart-drawer { width:100vw }
  .drawer-header { padding:10px 16px }
  .drawer-close, .cc-remove, .qty-compact button { width:44px; height:44px }
  .cc-remove { color:var(--sg-muted) }
  .drawer-footer { padding:14px 16px max(14px,env(safe-area-inset-bottom)) }
  .cart-compact-list { padding:0 16px }
  .cart-compact-item.is-unavailable { margin:0 -16px; padding-inline:16px }
  .cc-heading { flex-wrap:wrap }
  .cc-price { color:var(--sg-primary) }
  .suggest-box { padding:12px }
  .cc-unit { display:none }
  .cc-actions { margin-top:6px }
}
@media (prefers-reduced-motion: reduce) {
  .cart-drawer, .cart-drawer-overlay { animation:none; transition:none }
}
</style>
