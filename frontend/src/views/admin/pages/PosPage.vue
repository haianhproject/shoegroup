<!-- Mục đích: Màn hình bán hàng tại quầy, lập đơn và thanh toán trực tiếp. -->
<!-- Trang: Bán Hàng Tại Quầy (POS) -->
<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  Banknote, CheckCircle2, Landmark, Plus, Printer,
  ReceiptText, RotateCcw, Search, ShoppingBag, Trash2, UserCheck,
} from 'lucide-vue-next'
import ReceiptPaper from '../../../components/ReceiptPaper.vue'
import { vDialogFocus } from '../../../directives/dialogFocus'
import PosCouponSelect from '../components/PosCouponSelect.vue'
import {
  activePosOrder, resetPosOrder,
  posSearch, posVariants, addToCart, removeCartItem,
  posSizeFilter, posColorFilter, posSizeOptions, posColorOptions,
  posSubtotal, posDiscountAmount, posGrandTotal, posChange, getDisplayName,
  posCustomerSearch, posCustomerResults, selectedPosCustomer, setPosCustomerType, pickPosCustomer,
  posCustomerSaving, savePosCustomerPhone,
  checkoutPos, confirmPosCheckout, posConfirmModal, formatPrice, formatDate, validateCartItemQty, posSubmitting,
  posInvoiceModal, posInvoiceCompletedAt, closePosInvoice, openLastPosInvoice, printPosInvoice,
  posCartBusy, posCartReady, loadPosCart, posCartItemMax, fetchAllData,
  posPendingCarts, posCartId, switchPosCart, addPendingPosCart, closePendingPosCart, usePosExactCash,
} from '../adminStore'

const qtyInputs = ref({})
const posInitialized = ref(false)
const closingCart = ref(null)
const onlyInStock = ref(false)
const customerDropdownOpen = ref(false)
const editingAccountCustomer = ref(false)
const customerBox = ref(null)
const customerSearchInput = ref(null)

const posControlsLocked = computed(() => !posInitialized.value || posCartBusy.value || posSubmitting.value || posCustomerSaving.value || posConfirmModal.open || !!closingCart.value || !posCartReady.value)
const needsCustomerPhone = computed(() => selectedPosCustomer.value && !String(selectedPosCustomer.value.phone || '').trim())
const tabLabel = cart => cart.local ? `Phiếu ${cart.code}` : cart.code
const activeInvoiceCode = computed(() => {
  const cart = posPendingCarts.value.find(cart => cart.id === posCartId.value)
  return cart ? tabLabel(cart) : ''
})
const visibleVariants = computed(() => (onlyInStock.value ? posVariants.value.filter(v => v.stock > 0) : posVariants.value))
const hasProductFilters = computed(() => Boolean(posSizeFilter.value || posColorFilter.value || posSearch.value.trim() || onlyInStock.value))
const totalCartUnits = computed(() => activePosOrder.value.cart.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0))
const receiptItems = computed(() => posInvoiceModal.items.map(item => ({
  key: item.product_variant_id,
  name: item.name,
  variant: [item.sku, item.color, item.size && 'Cỡ ' + item.size].filter(Boolean).join(' · '),
  quantity: item.quantity,
  unitPrice: item.price,
})))

function tabItemCount(cart) {
  if (String(cart.id) === String(posCartId.value)) return totalCartUnits.value
  return Number(cart.item_count) || 0
}
function resetProductFilters() {
  posSizeFilter.value = ''
  posColorFilter.value = ''
  posSearch.value = ''
  onlyInStock.value = false
}
function selectAccountCustomer(c) {
  pickPosCustomer(c)
  posCustomerSearch.value = ''
  customerDropdownOpen.value = false
  editingAccountCustomer.value = false
}
async function startChangeCustomer() {
  editingAccountCustomer.value = true
  customerDropdownOpen.value = true
  posCustomerSearch.value = ''
  await nextTick()
  customerSearchInput.value?.focus()
}
function cancelCustomerSearch() {
  customerDropdownOpen.value = false
  editingAccountCustomer.value = false
  posCustomerSearch.value = ''
}
function onCustomerFocusOut(event) {
  if (!customerBox.value?.contains(event.relatedTarget)) {
    customerDropdownOpen.value = false
    if (selectedPosCustomer.value) editingAccountCustomer.value = false
  }
}
function onDocumentPointerDown(event) {
  if (customerBox.value && !customerBox.value.contains(event.target)) {
    customerDropdownOpen.value = false
    if (selectedPosCustomer.value) editingAccountCustomer.value = false
  }
}

async function requestCloseCart(cart) {
  if (posControlsLocked.value) return
  if (Number(cart.item_count) > 0 || (String(cart.id) === String(posCartId.value) && activePosOrder.value.cart.length)) {
    closingCart.value = { id: cart.id, code: cart.code }
  } else await closePendingPosCart(cart.id)
}
function dismissCloseCart() {
  if (!posCartBusy.value) closingCart.value = null
}
async function confirmCloseCart() {
  if (!closingCart.value || posCartBusy.value) return
  await closePendingPosCart(closingCart.value.id)
  closingCart.value = null
}
const productPlaceholder = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160"><rect width="240" height="160" fill="#f4f4f5"/><text x="120" y="85" text-anchor="middle" fill="#71717a" font-size="14">ShoeGroup</text></svg>')}`
function clampQuantity(value, max) {
  return Math.min(max, Math.max(1, Math.floor(Number(value) || 1)))
}
function updateProductQty(v, event) {
  const quantity = clampQuantity(event.target.value, v.stock)
  qtyInputs.value[v.id] = quantity
  event.target.value = quantity
}
async function updateCartQty(c, event) {
  const input = event.target
  input.value = clampQuantity(input.value, posCartItemMax(c))
  await validateCartItemQty(c, input.value)
  input.value = activePosOrder.value.cart.find(item => item.key === c.key)?.quantity ?? c.quantity
}
async function addWithQty(v) {
  if (await addToCart(v, clampQuantity(qtyInputs.value[v.id] ?? 1, v.stock))) delete qtyInputs.value[v.id]
}
function imageError(event) {
  event.target.onerror = null
  event.target.src = productPlaceholder
}
function updateCustomerPhone(event) {
  const phone = event.target.value.replace(/\D/g, '').slice(0, 10)
  activePosOrder.value.customer_phone = phone
  event.target.value = phone
}
watch(posVariants, variants => {
  for (const v of variants) {
    if (qtyInputs.value[v.id] !== undefined) qtyInputs.value[v.id] = clampQuantity(qtyInputs.value[v.id], v.stock)
  }
})
watch([posCartId, () => activePosOrder.value.customer_type], () => {
  customerDropdownOpen.value = false
  editingAccountCustomer.value = false
})

let cartRefresh
onMounted(async () => {
  document.addEventListener('pointerdown', onDocumentPointerDown)
  await fetchAllData(true)
  await loadPosCart()
  posInitialized.value = true
  cartRefresh = setInterval(() => { if (!posControlsLocked.value) loadPosCart() }, 60000)
})
onUnmounted(() => {
  clearInterval(cartRefresh)
  document.removeEventListener('pointerdown', onDocumentPointerDown)
})
</script>

<template>
  <div class="fade-in pos-page">
    <header class="admin-page-head pos-header">
      <h1>Bán hàng tại quầy</h1>
      <div class="pos-tabs-bar" role="tablist" aria-label="Hóa đơn chờ">
        <div v-for="cart in posPendingCarts" :key="cart.id" class="pos-pending-tab" :class="{ 'is-active': cart.id === posCartId }" role="presentation">
          <button type="button" role="tab" :aria-selected="cart.id === posCartId" :disabled="posControlsLocked" @click="switchPosCart(cart.id)" class="pos-pending-label">
            <span>{{ tabLabel(cart) }}</span>
            <span v-if="tabItemCount(cart) > 0" class="pos-pending-count">{{ tabItemCount(cart) }}</span>
          </button>
          <button v-if="posPendingCarts.length > 1 || cart.item_count > 0" type="button" class="pos-pending-close" :aria-label="`Xóa phiếu chờ ${cart.code}`" :title="`Xóa phiếu chờ ${cart.code}`" :disabled="posControlsLocked" @click="requestCloseCart(cart)">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <button type="button" class="btn btn-light pos-pending-add" title="Thêm hóa đơn chờ" aria-label="Thêm hóa đơn chờ" :disabled="posControlsLocked" @click="addPendingPosCart">
          <Plus :size="15" aria-hidden="true" />
        </button>
      </div>
    </header>

    <div v-if="!posCartReady" class="pos-sync-notice" role="status">
      <span>{{ posCartBusy ? 'Đang tải giỏ tại quầy...' : 'Giỏ chưa được đồng bộ. Tải lại để tiếp tục bán hàng.' }}</span>
      <button type="button" class="btn btn-sm btn-light border" :disabled="posCartBusy" @click="loadPosCart()">Tải lại giỏ</button>
    </div>

    <div class="pos-layout">
      <!-- CỘT TRÁI: DANH MỤC SẢN PHẨM -->
      <section class="admin-list pos-catalog-panel" aria-label="Danh sách sản phẩm tại quầy">
        <div class="pos-catalog-toolbar">
          <div class="admin-list-search pos-search-box">
            <Search :size="15" aria-hidden="true" />
            <input v-model="posSearch" type="search" class="sg-input" aria-label="Tìm sản phẩm bán tại quầy" placeholder="Tìm tên, SKU, màu, size, thương hiệu...">
          </div>
          <select id="pos-size-filter" v-model="posSizeFilter" class="sg-input admin-list-filter pos-filter-select" aria-label="Kích cỡ">
            <option value="">Tất cả kích cỡ</option>
            <option v-for="size in posSizeOptions" :key="size.value" :value="size.value">{{ size.label }}</option>
          </select>
          <select id="pos-color-filter" v-model="posColorFilter" class="sg-input admin-list-filter pos-filter-select" aria-label="Màu sắc">
            <option value="">Tất cả màu sắc</option>
            <option v-for="color in posColorOptions" :key="color" :value="color">{{ color }}</option>
          </select>
          <button type="button" class="pos-stock-toggle" :class="{ 'is-active': onlyInStock }" :aria-pressed="onlyInStock" @click="onlyInStock = !onlyInStock">Còn hàng</button>
          <button v-if="hasProductFilters" type="button" class="admin-list-reset" @click="resetProductFilters">Xóa bộ lọc</button>
          <p class="admin-list-counts" role="status">
            <span><strong>{{ visibleVariants.length }}</strong> mẫu</span>
          </p>
        </div>

        <div class="pos-products-scroll">
          <div v-if="visibleVariants.length === 0" class="pos-products-empty">
            <p class="mb-2">Không tìm thấy sản phẩm phù hợp.</p>
            <button v-if="hasProductFilters" type="button" class="btn btn-sm btn-light border" @click="resetProductFilters">Xem tất cả sản phẩm</button>
          </div>
          <div v-else class="pos-products-grid">
            <article v-for="v in visibleVariants" :key="v.id" class="pos-product-card" :class="{ 'is-unavailable': v.stock <= 0 }">
              <div class="pos-product-top">
                <img :src="v.image || productPlaceholder" class="pos-product-image" :alt="v.product_name" loading="lazy" @error="imageError">
                <div class="pos-product-info">
                  <h3 class="pos-product-name" :title="v.product_name">{{ v.product_name }}</h3>
                  <div class="pos-product-attributes">
                    <span><i class="pos-color-dot" :style="{ background: v.color_hex || '#d1d5db' }"></i>{{ v.color || 'Chưa cập nhật' }}</span>
                    <span>{{ v.standard }} <strong>{{ v.size || '—' }}</strong></span>
                  </div>
                  <p class="pos-product-sku" aria-label="Mã biến thể">{{ v.sku || '—' }}</p>
                </div>
              </div>
              <div class="pos-product-footer">
                <div class="pos-product-price-col">
                  <strong>{{ formatPrice(v.price) }}</strong>
                  <span class="pos-stock-count" :class="{ 'is-empty': v.stock <= 0, 'is-low': v.stock > 0 && v.stock <= 3 }">
                    {{ v.no_variant ? 'Chưa có biến thể' : v.stock > 0 ? `Còn ${v.stock}` : 'Hết hàng' }}
                  </span>
                </div>
                <div class="pos-product-actions">
                  <div class="pos-quantity-control pos-qty-compact">
                    <button type="button" :disabled="posControlsLocked || v.stock <= 0 || (qtyInputs[v.id] ?? 1) <= 1" @click="qtyInputs[v.id] = Math.max(1, (qtyInputs[v.id] ?? 1) - 1)" :aria-label="'Giảm số lượng ' + v.product_name">−</button>
                    <input type="number" min="1" :max="v.stock" step="1" inputmode="numeric" :value="qtyInputs[v.id] ?? (v.stock > 0 ? 1 : 0)" :disabled="posControlsLocked || v.stock <= 0" @input="updateProductQty(v, $event)" :aria-label="'Số lượng thêm ' + v.product_name + ', size ' + v.size + ', màu ' + v.color">
                    <button type="button" :disabled="posControlsLocked || v.stock <= 0 || (qtyInputs[v.id] ?? 1) >= v.stock" @click="qtyInputs[v.id] = Math.min(v.stock, (qtyInputs[v.id] ?? 1) + 1)" :aria-label="'Tăng số lượng ' + v.product_name">+</button>
                  </div>
                  <button type="button" @click="addWithQty(v)" :disabled="posControlsLocked || v.stock <= 0" class="btn btn-dark pos-add-button">
                    <Plus :size="14" aria-hidden="true" />
                    <span>Thêm</span>
                  </button>
                </div>
              </div>
            </article>
          </div>
        </div>
      </section>

      <!-- CỘT PHẢI: PHIẾU BÁN HÀNG & THANH TOÁN -->
      <section class="admin-surface pos-ticket-panel" aria-label="Thông tin hóa đơn tại quầy">
        <header class="pos-ticket-head">
          <div class="pos-ticket-title">
            <h2 class="pos-current-code">{{ activeInvoiceCode || 'Phiếu chờ' }}</h2>
            <span class="pos-cashier-tag" :title="'Nhân viên ' + getDisplayName">{{ getDisplayName }}</span>
          </div>
          <div class="pos-current-actions">
            <button
              v-if="posInvoiceModal.orderId"
              type="button" class="btn btn-sm btn-white border"
              :title="'Xem lại hóa đơn #' + posInvoiceModal.orderId"
              :aria-label="'Xem lại hóa đơn #' + posInvoiceModal.orderId"
              @click="openLastPosInvoice"
            ><ReceiptText :size="15" aria-hidden="true" /></button>
            <button
              type="button" :disabled="posControlsLocked" class="btn btn-sm btn-white border"
              title="Làm mới đơn và hoàn kho" aria-label="Làm mới đơn và hoàn kho" @click="resetPosOrder()"
            ><RotateCcw :size="15" aria-hidden="true" /></button>
          </div>
        </header>

        <!-- Khách hàng gọn trên 1 khối -->
        <div ref="customerBox" class="pos-customer-box" @focusout="onCustomerFocusOut">
          <div class="pos-customer-head">
            <span class="pos-section-label">Khách hàng</span>
            <div class="pos-segmented" role="group" aria-label="Loại khách hàng">
              <button type="button" @click="setPosCustomerType('Có tài khoản')" :disabled="posControlsLocked" :aria-pressed="activePosOrder.customer_type === 'Có tài khoản'" :class="{ 'is-active': activePosOrder.customer_type === 'Có tài khoản' }">Có tài khoản</button>
              <button type="button" @click="setPosCustomerType('Khách lẻ')" :disabled="posControlsLocked" :aria-pressed="activePosOrder.customer_type === 'Khách lẻ'" :class="{ 'is-active': activePosOrder.customer_type === 'Khách lẻ' }">Khách lẻ</button>
            </div>
          </div>

          <div v-if="activePosOrder.customer_type === 'Khách lẻ'" class="pos-guest-fields">
            <div>
              <label for="pos-guest-name" class="pos-micro-label">Tên khách <span class="form-required">*</span></label>
              <input id="pos-guest-name" v-model="activePosOrder.customer_name" type="text" class="sg-input pos-input-sm" placeholder="Tên khách hàng" maxlength="100" autocomplete="name" :disabled="posControlsLocked" required>
            </div>
            <div>
              <label for="pos-guest-phone" class="pos-micro-label">Số điện thoại <span class="form-required">*</span></label>
              <input id="pos-guest-phone" :value="activePosOrder.customer_phone" @input="updateCustomerPhone" type="tel" inputmode="numeric" class="sg-input pos-input-sm" placeholder="0901234567" maxlength="10" autocomplete="tel" :disabled="posControlsLocked" required>
            </div>
          </div>

          <div v-else class="pos-account-customer">
            <template v-if="selectedPosCustomer && !editingAccountCustomer">
              <div class="pos-selected-pill">
                <UserCheck :size="15" class="pos-selected-icon" aria-hidden="true" />
                <div class="pos-selected-meta">
                  <strong>{{ selectedPosCustomer.name }}</strong>
                  <span v-if="!needsCustomerPhone">{{ selectedPosCustomer.phone }}</span>
                </div>
                <button type="button" class="pos-link-btn" :disabled="posControlsLocked" @click="startChangeCustomer">Đổi</button>
              </div>
              <form v-if="needsCustomerPhone" class="pos-phone-fix" @submit.prevent="savePosCustomerPhone">
                <input id="pos-customer-phone" :value="activePosOrder.customer_phone" @input="updateCustomerPhone" type="tel" inputmode="numeric" class="sg-input pos-input-sm" placeholder="Nhập SĐT (VD: 0901234567)" maxlength="10" autocomplete="tel" aria-label="Số điện thoại khách hàng" :disabled="posControlsLocked" required>
                <button type="submit" class="btn btn-dark pos-btn-compact" :disabled="posControlsLocked">
                  {{ posCustomerSaving ? 'Đang lưu…' : 'Lưu SĐT' }}
                </button>
              </form>
            </template>

            <div v-else class="pos-customer-search-wrap">
              <div class="pos-customer-search-row">
                <div class="pos-search-field">
                  <Search :size="14" class="pos-search-icon" aria-hidden="true" />
                  <input
                    id="pos-customer-search" ref="customerSearchInput" v-model="posCustomerSearch"
                    type="search" class="sg-input pos-input-sm pos-input-with-icon"
                    aria-label="Tìm khách hàng" placeholder="Tìm tên hoặc SĐT..."
                    :disabled="posControlsLocked"
                    @focus="customerDropdownOpen = true" @input="customerDropdownOpen = true"
                    @keydown.esc.stop="cancelCustomerSearch"
                  >
                </div>
                <button v-if="selectedPosCustomer" type="button" class="pos-link-btn" @click="cancelCustomerSearch">Hủy</button>
              </div>
              <div v-if="customerDropdownOpen && posCustomerSearch.trim()" class="pos-customer-dropdown" role="listbox" aria-label="Kết quả khách hàng">
                <div v-if="posCustomerResults.length === 0" class="pos-customer-empty">Không có khách phù hợp.</div>
                <button
                  v-for="c in posCustomerResults" :key="c.id" type="button" role="option"
                  :aria-selected="String(activePosOrder.customer_id) === String(c.id)"
                  :disabled="posControlsLocked"
                  class="pos-customer-option" :class="{ 'is-selected': String(activePosOrder.customer_id) === String(c.id) }"
                  @mousedown.prevent @click="selectAccountCustomer(c)"
                >
                  <span class="pos-customer-avatar" aria-hidden="true">{{ (c.name || '?').charAt(0).toUpperCase() }}</span>
                  <span class="pos-customer-option-meta">
                    <strong>{{ c.name }}</strong>
                    <small>{{ c.phone || 'Chưa có SĐT' }}</small>
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Giỏ hàng cuộn độc lập -->
        <div class="pos-cart-section">
          <div class="pos-cart-head">
            <span class="pos-section-label">Sản phẩm trong đơn</span>
            <span v-if="totalCartUnits > 0" class="pos-cart-badge is-has">{{ totalCartUnits }} sp</span>
          </div>

          <div v-if="activePosOrder.cart.length === 0" class="pos-cart-empty">
            <ShoppingBag :size="18" aria-hidden="true" />
            <span>Chưa có sản phẩm trong đơn</span>
          </div>

          <div v-else class="pos-cart-lines">
            <div v-for="(c, i) in activePosOrder.cart" :key="c.key" class="pos-cart-line">
              <img :src="c.image || productPlaceholder" class="pos-cart-image" :alt="c.name" @error="imageError">
              <div class="pos-cart-description">
                <p class="pos-cart-name" :title="c.name">{{ c.name }}</p>
                <p class="pos-cart-variant">{{ c.color }} · {{ c.standard || 'EU' }} {{ c.size }}<span v-if="c.sku"> · {{ c.sku }}</span></p>
                <div class="pos-cart-price-row">
                  <span>{{ formatPrice(c.price) }}</span>
                  <strong v-if="c.quantity > 1">· {{ formatPrice((Number(c.price) || 0) * (Number(c.quantity) || 0)) }}</strong>
                </div>
              </div>
              <div class="pos-cart-controls">
                <div class="pos-quantity-control pos-qty-compact">
                  <button type="button" :disabled="posControlsLocked || c.quantity <= 1" @click="validateCartItemQty(c, c.quantity - 1)" :aria-label="'Giảm số lượng ' + c.name">−</button>
                  <input type="number" min="1" :max="posCartItemMax(c)" step="1" inputmode="numeric" :value="c.quantity" :disabled="posControlsLocked" @input="$event.target.value = clampQuantity($event.target.value, posCartItemMax(c))" @change="updateCartQty(c, $event)" :aria-label="'Số lượng trong giỏ ' + c.name">
                  <button type="button" :disabled="posControlsLocked || c.quantity >= posCartItemMax(c)" @click="validateCartItemQty(c, c.quantity + 1)" :aria-label="'Tăng số lượng ' + c.name">+</button>
                </div>
                <button type="button" @click="removeCartItem(i)" :disabled="posControlsLocked" class="pos-remove-button" :aria-label="'Xóa ' + c.name + ' khỏi giỏ và hoàn kho'" :title="'Xóa ' + c.name">
                  <Trash2 :size="14" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Thanh toán ghim đáy -->
        <footer class="pos-checkout-footer">
          <PosCouponSelect :disabled="posControlsLocked" compact drop-up />

          <div class="pos-totals-box">
            <div class="pos-totals-subrow">
              <span>Tạm tính <b>{{ formatPrice(posSubtotal) }}</b></span>
              <span class="pos-discount-val">Giảm giá <b>- {{ formatPrice(posDiscountAmount) }}</b></span>
            </div>
            <div class="pos-grand-row"><span>Tổng thanh toán</span><strong>{{ formatPrice(posGrandTotal) }}</strong></div>
          </div>

          <div class="pos-payment-row">
            <div class="pos-segmented pos-payment-segmented" role="group" aria-label="Phương thức thanh toán">
              <button type="button" :disabled="posControlsLocked" :aria-pressed="activePosOrder.payment_method === 'Tiền mặt'" :class="{ 'is-active': activePosOrder.payment_method === 'Tiền mặt' }" @click="activePosOrder.payment_method = 'Tiền mặt'">
                <Banknote :size="14" aria-hidden="true" /> Tiền mặt
              </button>
              <button type="button" :disabled="posControlsLocked" :aria-pressed="activePosOrder.payment_method === 'Chuyển khoản'" :class="{ 'is-active': activePosOrder.payment_method === 'Chuyển khoản' }" @click="activePosOrder.payment_method = 'Chuyển khoản'">
                <Landmark :size="14" aria-hidden="true" /> Chuyển khoản
              </button>
            </div>
          </div>

          <div v-if="activePosOrder.payment_method === 'Tiền mặt'" class="pos-cash-box">
            <div class="pos-cash-grid">
              <label for="pos-cash-given" class="pos-cash-label">Khách đưa <span class="form-required" aria-hidden="true">*</span></label>
              <div class="pos-cash-input-wrap">
                <input id="pos-cash-given" v-model.number="activePosOrder.cash_given" type="number" min="0" max="1000000000000" step="1" required inputmode="numeric" class="sg-input pos-input-sm pos-cash-input" :class="{ 'has-reset': activePosOrder.cash_given_auto === false }" :disabled="posControlsLocked">
                <button v-if="activePosOrder.cash_given_auto === false" type="button" class="pos-cash-exact-btn" :disabled="posControlsLocked" title="Dùng số tiền mặc định" aria-label="Dùng số tiền mặc định" @click="usePosExactCash()">
                  <RotateCcw :size="12" aria-hidden="true" />
                </button>
              </div>
              <div class="pos-change-pill" :class="posChange >= 0 ? 'is-ok' : 'is-short'" role="status">
                <small>{{ posChange >= 0 ? 'Trả lại' : 'Còn thiếu' }}</small>
                <strong>{{ formatPrice(Math.abs(posChange)) }}</strong>
              </div>
            </div>
          </div>

          <p v-if="posCartBusy" class="pos-busy-hint" role="status">Đang cập nhật giỏ và tồn kho...</p>

          <button type="button" @click="checkoutPos()" :disabled="posControlsLocked || activePosOrder.cart.length === 0" class="btn btn-dark w-full pos-submit-btn">
            <CheckCircle2 :size="16" aria-hidden="true" />
            <span>{{ posSubmitting ? 'Đang xử lý...' : 'Tạo đơn / Thanh toán' }}</span>
          </button>
        </footer>
      </section>
    </div>

    <!-- Xác nhận thanh toán -->
    <div v-if="posConfirmModal.open" class="custom-modal-overlay" @click.self="posConfirmModal.open = false">
      <div v-dialog-focus="() => { posConfirmModal.open = false }" class="custom-modal-box p-4" role="dialog" aria-modal="true" aria-label="Xác nhận thanh toán" style="max-width:420px">
        <h6 class="font-bold mb-3">Xác nhận thanh toán</h6>
        <p>Bạn có muốn thanh toán phiếu {{ activeInvoiceCode }} không?</p>
        <p class="font-bold">{{ formatPrice(posGrandTotal) }} · {{ activePosOrder.payment_method }}</p>
        <p v-if="activePosOrder.payment_method === 'Tiền mặt'">Khách đưa {{ formatPrice(activePosOrder.cash_given) }} · Trả lại {{ formatPrice(posChange) }}</p>
        <div class="flex justify-end gap-2 mt-3"><button type="button" class="btn btn-light border" @click="posConfirmModal.open = false">Quay lại</button><button type="button" class="btn btn-dark" @click="confirmPosCheckout" :disabled="posSubmitting">Xác nhận</button></div>
      </div>
    </div>

    <!-- Xác nhận xóa phiếu chờ -->
    <div v-if="closingCart" class="custom-modal-overlay" @click.self="dismissCloseCart()">
      <div v-dialog-focus="dismissCloseCart" class="custom-modal-box p-4" role="dialog" aria-modal="true" aria-labelledby="pos-close-title" style="max-width:420px">
        <h6 id="pos-close-title" class="font-bold mb-3">Xóa phiếu chờ {{ closingCart.code }}?</h6>
        <p class="text-sm text-gray-600 mb-4">Các sản phẩm đang giữ sẽ được trả lại tồn kho. Thông tin nhập cho hóa đơn này sẽ được xóa.</p>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-light border" :disabled="posCartBusy" @click="dismissCloseCart()">Giữ hóa đơn</button>
          <button type="button" class="btn btn-dark" :disabled="posCartBusy" @click="confirmCloseCart()">{{ posCartBusy ? 'Đang xóa...' : 'Xóa hóa đơn & hoàn kho' }}</button>
        </div>
      </div>
    </div>

    <!-- Hóa đơn bán hàng -->
    <div v-if="posInvoiceModal.open" class="custom-modal-overlay" @click.self="closePosInvoice">
      <section v-dialog-focus="closePosInvoice" class="custom-modal-box fade-in-scale pos-invoice-dialog" role="dialog" aria-modal="true" aria-labelledby="pos-invoice-title">
        <div class="pos-invoice-body">
          <ReceiptPaper
            title="Hóa đơn bán hàng"
            heading-id="pos-invoice-title"
            :code="posInvoiceModal.code"
            :date="posInvoiceCompletedAt ? 'Hoàn tất ' + formatDate(posInvoiceCompletedAt) : ''"
            :timestamp="posInvoiceCompletedAt || ''"
            :items="receiptItems"
            :subtotal="posInvoiceModal.subtotal"
            :discount="posInvoiceModal.discount"
            :total="posInvoiceModal.total"
          >
            <template #details>
              <div>
                <dt>Khách hàng</dt>
                <dd>
                  {{ posInvoiceModal.customer_name || 'Khách lẻ' }}
                  <small v-if="posInvoiceModal.customer_phone">{{ posInvoiceModal.customer_phone }}</small>
                </dd>
              </div>
              <div><dt>Thu ngân</dt><dd>{{ posInvoiceModal.handled_by || 'Quầy' }}</dd></div>
              <div>
                <dt>Thanh toán</dt>
                <dd>{{ posInvoiceModal.payment_method }}<small class="receipt-paid">Đã thanh toán</small></dd>
              </div>
            </template>
            <template v-if="posInvoiceModal.cash_given != null" #settlement>
              <div><dt>Tiền khách đưa</dt><dd>{{ formatPrice(posInvoiceModal.cash_given) }}</dd></div>
              <div><dt>Tiền trả lại</dt><dd>{{ formatPrice(posInvoiceModal.change) }}</dd></div>
            </template>
          </ReceiptPaper>
        </div>

        <footer class="pos-invoice-footer">
          <button type="button" class="btn btn-light border" @click="closePosInvoice">Đóng</button>
          <button type="button" class="btn btn-dark" @click="printPosInvoice">
            <Printer :size="17" aria-hidden="true" /> In hóa đơn
          </button>
        </footer>
      </section>
    </div>
  </div>
</template>

<style scoped>
.pos-page { min-width: 0; }

/* Header gọn 1 dòng gồm tiêu đề + phiếu chờ */
.pos-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 14px;
  margin-bottom: 10px;
}
.pos-header h1 { font-size: clamp(21px, 1.9vw, 26px); }
.pos-tabs-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  overflow-x: auto;
  scrollbar-width: thin;
}
.pos-pending-tab {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  border: 1px solid var(--admin-line);
  border-radius: 9px;
  background: var(--admin-panel);
  color: var(--admin-muted);
  overflow: hidden;
  transition: border-color .15s ease, background-color .15s ease, color .15s ease;
}
.pos-pending-tab:hover { border-color: #c8c8d2; color: var(--admin-ink); }
.pos-pending-tab.is-active {
  border-color: var(--admin-accent-line);
  background: var(--admin-accent-soft);
  color: var(--admin-accent-dark);
}
.pos-pending-label,
.pos-pending-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 34px;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.pos-pending-label {
  gap: 6px;
  padding: 5px 6px 5px 11px;
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
}
.pos-pending-label:only-child { padding-inline: 12px; }
.pos-pending-count {
  min-width: 18px;
  padding: 1px 5px;
  border-radius: 999px;
  background: rgb(83 87 138 / 12%);
  color: var(--admin-accent-dark);
  font-size: 10.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.pos-pending-close {
  width: 28px;
  min-height: 28px;
  margin: 2px;
  border-radius: 6px;
  opacity: .72;
}
.pos-pending-close:hover:not(:disabled) { background: var(--admin-canvas); opacity: 1; }
.pos-pending-tab.is-active .pos-pending-close:hover:not(:disabled) { background: var(--admin-accent-line); }
.pos-page .btn.pos-pending-add { width: 34px; min-height: 34px; height: 34px; padding: 0; }
.pos-pending-label:focus-visible,
.pos-pending-close:focus-visible { outline: 2px solid currentColor; outline-offset: -3px; }
.pos-pending-label:disabled,
.pos-pending-close:disabled { cursor: not-allowed; opacity: .55; }

.pos-sync-notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
  padding: 9px 14px;
  border: 1px solid var(--admin-warning-line);
  border-radius: 10px;
  background: var(--admin-warning-soft);
  color: var(--admin-warning);
  font-size: 12.5px;
}

/* Khung 2 cột chia màn hình */
.pos-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  align-items: stretch;
}
@media (min-width: 1024px) and (min-height: 600px) {
  .pos-layout {
    grid-template-columns: minmax(0, 1fr) minmax(350px, 405px);
    height: calc(100dvh - var(--admin-topbar-height) - (var(--admin-gutter) * 2) - 80px);
    min-height: 360px;
  }
  .pos-ticket-panel .pos-cart-section {
    flex: 1 1 0;
    min-height: 64px;
    overflow: hidden;
  }
}
@media (min-width: 1024px) and (max-height: 599px) {
  .pos-layout {
    grid-template-columns: minmax(0, 1fr) minmax(350px, 405px);
    align-items: start;
  }
  .pos-products-scroll { max-height: 62vh; }
  .pos-cart-lines { max-height: 200px; }
}

/* Cột trái: Danh mục sản phẩm */
.pos-catalog-panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.pos-catalog-toolbar {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--admin-line);
  background: var(--admin-panel);
}
.pos-catalog-toolbar .pos-search-box { flex: 1 1 160px; max-width: none; }
.pos-catalog-toolbar .pos-search-box > .sg-input { min-height: 34px; height: 34px; padding: 5px 10px 5px 32px; font-size: 12.5px; }
.pos-catalog-toolbar .pos-filter-select.sg-input {
  width: auto;
  min-width: 112px;
  max-width: 148px;
  min-height: 34px;
  height: 34px;
  padding: 5px 8px;
  font-size: 12px;
}
.pos-stock-toggle {
  display: inline-flex;
  align-items: center;
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--admin-line);
  border-radius: 8px;
  background: #fff;
  color: var(--admin-muted);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color .15s ease, border-color .15s ease, color .15s ease;
}
.pos-stock-toggle:hover { border-color: #c8c8d2; color: var(--admin-ink); }
.pos-stock-toggle.is-active {
  border-color: var(--admin-accent-line);
  background: var(--admin-accent-soft);
  color: var(--admin-accent-dark);
}
.pos-products-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  scrollbar-gutter: stable;
  scrollbar-width: thin;
  scrollbar-color: #cfcfd5 transparent;
  padding: 10px 12px;
}
@media (max-width: 1023px) {
  .pos-products-scroll { max-height: 54vh; }
}
.pos-products-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px 16px;
  text-align: center;
  color: var(--admin-muted);
  font-size: 13px;
}
.pos-products-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr));
  align-content: start;
  gap: 8px;
}
.pos-product-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--admin-line);
  border-radius: 12px;
  background: var(--admin-panel);
  transition: border-color .15s ease, box-shadow .15s ease;
}
.pos-product-card:hover:not(.is-unavailable) {
  border-color: var(--admin-accent);
  box-shadow: 0 4px 12px rgb(83 87 138 / 8%);
}
.pos-product-card.is-unavailable { background: #fafafa; opacity: .78; }
.pos-product-top { display: flex; align-items: flex-start; gap: 9px; min-width: 0; }
.pos-product-image {
  flex: 0 0 48px;
  width: 48px;
  height: 48px;
  border: 1px solid var(--admin-line);
  border-radius: 8px;
  background: var(--admin-canvas);
  object-fit: contain;
}
.pos-product-info { min-width: 0; flex: 1; }
.pos-product-name {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  margin: 0 0 4px;
  color: var(--admin-ink);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.32;
}
.pos-product-attributes { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 3px; }
.pos-product-attributes > span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--admin-canvas);
  color: var(--admin-ink);
  font-size: 11px;
  line-height: 1.45;
}
.pos-color-dot {
  display: inline-block;
  flex-shrink: 0;
  width: 9px;
  height: 9px;
  border: 1px solid rgb(0 0 0 / 20%);
  border-radius: 50%;
}
.pos-product-sku {
  margin: 0;
  color: var(--admin-muted);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pos-product-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 8px;
  padding-top: 7px;
  border-top: 1px solid #f0f0f4;
}
.pos-product-price-col { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 0; }
.pos-product-price-col > strong {
  color: var(--admin-ink);
  font-size: 13px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}
.pos-stock-count {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--admin-success-soft);
  color: var(--admin-success-ink);
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1.4;
}
.pos-stock-count.is-low { background: var(--admin-warning-soft); color: var(--admin-warning); }
.pos-stock-count.is-empty { background: var(--admin-danger-soft); color: var(--admin-danger); }
.pos-product-actions { display: flex; align-items: center; gap: 5px; margin-left: auto; }
.pos-page .btn.pos-add-button {
  min-height: 30px;
  height: 30px;
  padding: 0 10px;
  font-size: 12px;
  gap: 4px;
}

/* Bộ chỉnh số lượng gọn */
.pos-quantity-control {
  display: inline-flex;
  flex: 0 0 auto;
  height: 30px;
  border: 1px solid var(--admin-line);
  border-radius: 7px;
  overflow: hidden;
  background: #fff;
}
.pos-quantity-control button {
  width: 25px;
  border: 0;
  background: var(--admin-canvas);
  color: var(--admin-ink);
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
}
.pos-quantity-control button:hover:not(:disabled) { background: var(--admin-accent-soft); color: var(--admin-accent-dark); }
.pos-quantity-control input {
  width: 32px;
  min-width: 0;
  border: 0;
  border-radius: 0;
  padding: 2px;
  text-align: center;
  color: var(--admin-ink);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  appearance: textfield;
  -moz-appearance: textfield;
}
.pos-quantity-control input::-webkit-inner-spin-button,
.pos-quantity-control input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.pos-quantity-control button:disabled,
.pos-quantity-control input:disabled { color: #a1a1aa; cursor: not-allowed; }
.pos-quantity-control button:focus-visible,
.pos-quantity-control input:focus-visible { outline: 2px solid var(--admin-accent); outline-offset: -2px; }

/* Cột phải: Phiếu bán hàng & thanh toán */
.pos-ticket-panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.pos-ticket-head {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--admin-line);
  border-radius: var(--admin-radius-panel) var(--admin-radius-panel) 0 0;
  background: var(--admin-panel);
}
.pos-ticket-title { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.pos-ticket-title .pos-current-code { font-size: 15px; white-space: nowrap; }
.pos-cashier-tag {
  min-width: 0;
  color: var(--admin-muted);
  font-size: 11.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pos-ticket-head .pos-current-actions .btn { width: 28px; min-height: 28px; height: 28px; padding: 0; }

/* Khối khách hàng gọn */
.pos-customer-box {
  position: relative;
  flex: 0 0 auto;
  padding: 6px 12px;
  border-bottom: 1px solid var(--admin-line);
  background: #fafafb;
}
.pos-customer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}
.pos-section-label {
  color: var(--admin-muted);
  font-size: 12px;
  font-weight: 600;
}
.pos-segmented {
  display: inline-flex;
  padding: 2px;
  border-radius: 8px;
  background: #e9e9ed;
  gap: 2px;
}
.pos-segmented button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 26px;
  padding: 3px 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--admin-muted);
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color .15s ease, color .15s ease, box-shadow .15s ease;
}
.pos-segmented button:hover:not(:disabled) { color: var(--admin-accent-dark); }
.pos-segmented button.is-active {
  background: var(--admin-panel);
  color: var(--admin-accent-dark);
  box-shadow: 0 1px 3px rgb(29 30 49 / 12%);
}
.pos-guest-fields {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 128px;
  gap: 7px;
}
.pos-micro-label {
  display: block;
  margin-bottom: 2px;
  color: var(--admin-muted);
  font-size: 10.5px;
  font-weight: 600;
}
.pos-page .pos-input-sm.sg-input {
  min-height: 30px;
  height: 30px;
  padding: 4px 9px;
  font-size: 12.5px;
}
.pos-account-customer { position: relative; }
.pos-selected-pill {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 9px;
  border: 1px solid var(--admin-accent-line);
  border-radius: 8px;
  background: var(--admin-accent-soft);
}
.pos-selected-icon { flex: 0 0 auto; color: var(--admin-accent-dark); }
.pos-selected-meta {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 8px;
  min-width: 0;
  font-size: 12.5px;
}
.pos-selected-meta strong { color: var(--admin-ink); font-weight: 600; }
.pos-selected-meta span { color: var(--admin-muted); font-size: 11.5px; font-variant-numeric: tabular-nums; }
.pos-link-btn {
  flex: 0 0 auto;
  padding: 2px 6px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--admin-accent-dark);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}
.pos-link-btn:hover:not(:disabled) { background: rgb(83 87 138 / 12%); }
.pos-phone-fix { display: flex; gap: 6px; margin-top: 6px; }
.pos-page .btn.pos-btn-compact { min-height: 32px; height: 32px; padding: 0 11px; font-size: 11.5px; white-space: nowrap; }
.pos-customer-search-wrap { position: relative; }
.pos-customer-search-row { display: flex; align-items: center; gap: 6px; }
.pos-search-field { position: relative; flex: 1; min-width: 0; }
.pos-search-icon {
  position: absolute;
  top: 50%;
  left: 10px;
  transform: translateY(-50%);
  color: var(--admin-muted);
  pointer-events: none;
}
.pos-page .pos-input-with-icon.sg-input { padding-left: 30px; }
.pos-customer-dropdown {
  position: absolute;
  z-index: 30;
  inset: calc(100% + 4px) 0 auto;
  max-height: 204px;
  overflow-y: auto;
  border: 1px solid var(--admin-line);
  border-radius: 10px;
  background: #fff;
  box-shadow: var(--admin-popover-shadow);
}
.pos-customer-empty { padding: 12px; text-align: center; color: var(--admin-muted); font-size: 12px; }
.pos-customer-option {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 10px;
  border: 0;
  border-bottom: 1px solid #f0f0f4;
  background: #fff;
  text-align: left;
  cursor: pointer;
}
.pos-customer-option:last-child { border-bottom: 0; }
.pos-customer-option:hover,
.pos-customer-option.is-selected { background: var(--admin-accent-soft); }
.pos-customer-avatar {
  display: grid;
  place-items: center;
  flex: 0 0 28px;
  width: 28px;
  height: 28px;
  border-radius: 7px;
  background: var(--admin-canvas);
  color: var(--admin-accent-dark);
  font-size: 12px;
  font-weight: 700;
}
.pos-customer-option-meta { min-width: 0; flex: 1; }
.pos-customer-option-meta strong,
.pos-customer-option-meta small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pos-customer-option-meta strong { color: var(--admin-ink); font-size: 12.5px; font-weight: 600; }
.pos-customer-option-meta small { color: var(--admin-muted); font-size: 11px; }

/* Danh sách sản phẩm trong đơn */
.pos-cart-section {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  min-height: 0;
  background: var(--admin-panel);
}
.pos-cart-head {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  padding: 5px 12px 3px;
}
.pos-cart-badge {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--admin-canvas);
  color: var(--admin-muted);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.pos-cart-badge.is-has { background: var(--admin-accent-soft); color: var(--admin-accent-dark); }
.pos-cart-empty {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 10px;
  color: var(--admin-muted);
  text-align: center;
  font-size: 12.5px;
}
.pos-cart-lines {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: #cfcfd5 transparent;
  padding: 2px 12px 6px;
}
@media (max-width: 1023px) {
  .pos-cart-lines { max-height: 300px; }
}
.pos-cart-line {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
  border-bottom: 1px solid #ededf2;
}
.pos-cart-line:last-child { border-bottom: 0; }
.pos-cart-image {
  width: 40px;
  height: 40px;
  border: 1px solid var(--admin-line);
  border-radius: 7px;
  background: var(--admin-canvas);
  object-fit: contain;
}
.pos-cart-description { min-width: 0; }
.pos-cart-name {
  margin: 0;
  color: var(--admin-ink);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pos-cart-variant {
  margin: 1px 0 2px;
  color: var(--admin-muted);
  font-size: 10.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pos-cart-price-row {
  display: flex;
  align-items: baseline;
  gap: 5px;
  font-size: 11.5px;
  color: var(--admin-muted);
  font-variant-numeric: tabular-nums;
}
.pos-cart-price-row strong { color: var(--admin-ink); font-weight: 700; }
.pos-cart-controls { display: flex; align-items: center; gap: 4px; }
.pos-remove-button {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--admin-muted);
  cursor: pointer;
}
.pos-remove-button:hover:not(:disabled) {
  border-color: var(--admin-danger-line);
  background: var(--admin-danger-soft);
  color: var(--admin-danger);
}

/* Chân trang thanh toán ghim đáy */
.pos-checkout-footer {
  flex: 0 0 auto;
  padding: 7px 12px 9px;
  border-top: 1px solid var(--admin-line);
  border-radius: 0 0 var(--admin-radius-panel) var(--admin-radius-panel);
  background: #fafafb;
}
.pos-totals-box {
  display: grid;
  gap: 2px;
  margin-bottom: 6px;
}
.pos-totals-subrow {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 2px 10px;
  color: var(--admin-muted);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}
.pos-totals-subrow b { color: var(--admin-ink); font-weight: 600; }
.pos-discount-val b { color: var(--admin-danger); font-weight: 600; }
.pos-grand-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding-top: 3px;
  border-top: 1px dashed var(--admin-line);
}
.pos-grand-row span { color: var(--admin-ink); font-size: 13px; font-weight: 700; }
.pos-grand-row strong {
  color: var(--admin-accent-dark);
  font-size: 16.5px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.pos-payment-row { margin-bottom: 6px; }
.pos-payment-segmented { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); width: 100%; }
.pos-payment-segmented button { min-height: 30px; font-size: 12px; }
.pos-cash-box { margin-bottom: 6px; }
.pos-cash-grid {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: stretch;
  gap: 6px;
}
.pos-cash-label {
  display: flex;
  align-items: center;
  gap: 3px;
  margin: 0;
  color: var(--admin-muted);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.pos-cash-input-wrap {
  position: relative;
  min-width: 0;
}
.pos-cash-exact-btn {
  position: absolute;
  top: 50%;
  left: 4px;
  transform: translateY(-50%);
  display: inline-grid;
  place-items: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 5px;
  background: var(--admin-accent-soft);
  color: var(--admin-accent-dark);
  cursor: pointer;
}
.pos-cash-exact-btn:hover:not(:disabled) { background: var(--admin-accent-line); }
.pos-page .pos-cash-input.sg-input {
  text-align: right;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.pos-page .pos-cash-input.sg-input.has-reset { padding-left: 30px; }
.pos-change-pill {
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-width: 100px;
  padding: 2px 8px;
  border: 1px solid var(--admin-line);
  border-radius: 8px;
  text-align: right;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
}
.pos-change-pill small { font-size: 10px; font-weight: 600; }
.pos-change-pill strong { font-size: 11.5px; font-weight: 700; }
.pos-change-pill.is-ok {
  border-color: var(--admin-success-line);
  background: var(--admin-success-soft);
  color: var(--admin-success-ink);
}
.pos-change-pill.is-short {
  border-color: var(--admin-danger-line);
  background: var(--admin-danger-soft);
  color: var(--admin-danger);
}
.pos-busy-hint { margin: 0 0 5px; color: var(--admin-muted); font-size: 11px; }
.pos-page .btn.pos-submit-btn {
  min-height: 36px;
  height: 36px;
  font-size: 13px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.pos-invoice-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 10px clamp(12px, 3vw, 22px);
  border-top: 1px solid var(--admin-line);
}

@media (min-width: 1024px) and (min-height: 600px) and (max-height: 680px) {
  .pos-ticket-head { padding: 5px 12px; }
  .pos-customer-box { padding: 5px 12px; }
  .pos-checkout-footer { padding: 5px 12px 7px; }
  .pos-totals-box,
  .pos-payment-row,
  .pos-cash-box { margin-bottom: 4px; }
  .pos-page .btn.pos-submit-btn { min-height: 33px; height: 33px; }
}
@media (max-width: 639px) {
  .pos-catalog-toolbar .pos-search-box { flex: 1 1 100%; }
  .pos-catalog-toolbar .pos-filter-select.sg-input { max-width: none; flex: 1 1 120px; }
}
@media (max-width: 440px) {
  .pos-guest-fields { grid-template-columns: minmax(0, 1fr); }
  .pos-cart-line { grid-template-columns: 38px minmax(0, 1fr); }
  .pos-cart-controls { grid-column: 1 / -1; justify-content: flex-end; }
}
</style>
