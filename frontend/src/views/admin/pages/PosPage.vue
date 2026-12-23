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
import PosCatalog from '../components/PosCatalog.vue'
import PosQuantity from '../components/PosQuantity.vue'
import PosCouponSelect from '../components/PosCouponSelect.vue'
import {
  activePosOrder, resetPosOrder,
  removeCartItem,
  posSubtotal, posDiscountAmount, posGrandTotal, posChange, getDisplayName,
  posCustomerSearch, posCustomerResults, selectedPosCustomer, setPosCustomerType, pickPosCustomer,
  posCustomerSaving, savePosCustomerPhone,
  checkoutPos, confirmPosCheckout, posConfirmModal, formatPrice, formatDate, validateCartItemQty, posSubmitting,
  posInvoiceModal, posInvoiceCompletedAt, closePosInvoice, openLastPosInvoice, printPosInvoice,
  posCartBusy, posCartReady, loadPosCart, posCartItemMax, fetchCatalog, catalogError, catalogReady,
  posPendingCarts, posCartId, switchPosCart, addPendingPosCart, closePendingPosCart, usePosExactCash,
} from '../adminStore'

const mobilePane = ref('catalog')
const tabs = ref(null)
const posInitialized = ref(false)
const closingCart = ref(null)
const customerDropdownOpen = ref(false)
const editingAccountCustomer = ref(false)
const customerBox = ref(null)
const customerSearchInput = ref(null)
const editingCash = ref(false)
const cashDisplay = computed(() => {
  const cash = activePosOrder.value.cash_given
  return editingCash.value || cash === '' ? cash : Number(cash).toLocaleString('vi-VN')
})
function startCashInput(event) {
  editingCash.value = true
  nextTick(() => event.target.select())
}
function updateCash(event) {
  const input = event.target
  const digits = input.value.replace(/^(\d{1,3})(\.\d{3})+$/, amount => amount.replaceAll('.', ''))
  if (!/^\d{0,13}$/.test(digits)) {
    input.value = activePosOrder.value.cash_given
    return
  }
  activePosOrder.value.cash_given = digits === '' ? '' : Number(digits)
  input.value = activePosOrder.value.cash_given
}

const posControlsLocked = computed(() => !posInitialized.value || !catalogReady.value || !!catalogError.value || posCartBusy.value || posSubmitting.value || posCustomerSaving.value || posConfirmModal.open || !!closingCart.value || !posCartReady.value)
const needsCustomerPhone = computed(() => selectedPosCustomer.value && !String(selectedPosCustomer.value.phone || '').trim())
const tabLabel = cart => cart.local ? `Phiếu ${cart.code}` : cart.code
const activeInvoiceCode = computed(() => {
  const cart = posPendingCarts.value.find(cart => cart.id === posCartId.value)
  return cart ? tabLabel(cart) : ''
})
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
function requestReset() {
  if (activePosOrder.value.cart.length) closingCart.value = { reset: true, code: activeInvoiceCode.value }
  else resetPosOrder()
}
function dismissCloseCart() {
  if (!posCartBusy.value) closingCart.value = null
}
async function confirmCloseCart() {
  if (!closingCart.value || posCartBusy.value) return
  if (closingCart.value.reset) await resetPosOrder()
  else await closePendingPosCart(closingCart.value.id)
  closingCart.value = null
}
const productPlaceholder = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160"><rect width="240" height="160" fill="#f4f4f5"/><text x="120" y="85" text-anchor="middle" fill="#71717a" font-size="14">ShoeGroup</text></svg>')}`
function imageError(event) {
  event.target.onerror = null
  event.target.src = productPlaceholder
}
function updateCustomerPhone(event) {
  const phone = event.target.value.replace(/\D/g, '').slice(0, 10)
  activePosOrder.value.customer_phone = phone
  event.target.value = phone
}
watch(posCartId, async () => {
  await nextTick()
  const current = tabs.value?.querySelector('.is-active')
  if (!current) return
  const bar = tabs.value
  const offset = current.getBoundingClientRect().left - bar.getBoundingClientRect().left
  if (offset < 0) bar.scrollLeft += offset
  else if (offset + current.offsetWidth > bar.clientWidth) bar.scrollLeft += offset + current.offsetWidth - bar.clientWidth
})
watch(() => posInvoiceModal.open, open => {
  if (open && !activePosOrder.value.cart.length) mobilePane.value = 'catalog'
})
watch([posCartId, () => activePosOrder.value.customer_type], () => {
  customerDropdownOpen.value = false
  editingAccountCustomer.value = false
})

let cartRefresh
let disposed = false
const initialCatalogChecked = ref(false)
// Giá từng dòng của phiếu được tính khi đọc giỏ, kể cả sau khi tải lại kho.
watch(() => initialCatalogChecked.value && catalogReady.value && !catalogError.value, async ready => {
  posInitialized.value = false
  if (!ready) {
    posConfirmModal.open = false
    mobilePane.value = 'catalog'
    return
  }
  await loadPosCart()
  posInitialized.value = true
})
onMounted(async () => {
  document.addEventListener('pointerdown', onDocumentPointerDown)
  await fetchCatalog()
  if (disposed) return
  initialCatalogChecked.value = true
  cartRefresh = setInterval(() => { if (!posControlsLocked.value) loadPosCart() }, 60000)
})
onUnmounted(() => {
  disposed = true
  clearInterval(cartRefresh)
  document.removeEventListener('pointerdown', onDocumentPointerDown)
})
</script>

<template>
  <div class="fade-in pos-page">
    <header class="admin-page-head pos-header">
      <div class="pos-title">
        <h1>Bán hàng tại quầy</h1>
        <span class="pos-cashier-tag" :title="'Thu ngân ' + getDisplayName"><UserCheck :size="15" aria-hidden="true" />{{ getDisplayName }}</span>
      </div>
      <div class="pos-tabs">
        <div ref="tabs" class="pos-tabs-bar" role="tablist" aria-label="Hóa đơn chờ">
          <div v-for="cart in posPendingCarts" :key="cart.id" class="pos-pending-tab" :class="{ 'is-active': cart.id === posCartId }" role="presentation">
            <button type="button" role="tab" :aria-selected="cart.id === posCartId" :disabled="posControlsLocked" @click="switchPosCart(cart.id)" class="pos-pending-label">
              <span>{{ tabLabel(cart) }}</span>
              <span v-if="tabItemCount(cart) > 0" class="pos-pending-count">{{ tabItemCount(cart) }}</span>
            </button>
            <button v-if="posPendingCarts.length > 1 || cart.item_count > 0" type="button" class="pos-pending-close" :aria-label="`Xóa phiếu chờ ${cart.code}`" :title="`Xóa phiếu chờ ${cart.code}`" :disabled="posControlsLocked" @click="requestCloseCart(cart)">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
            </button>
          </div>
        </div>
        <button type="button" class="btn btn-light pos-pending-add" title="Thêm hóa đơn chờ" aria-label="Thêm hóa đơn chờ" :disabled="posControlsLocked" @click="addPendingPosCart">
          <Plus :size="15" aria-hidden="true" />
        </button>
      </div>
    </header>

    <div v-if="!posCartReady && (posInitialized || posCartBusy)" class="pos-sync-notice" role="status">
      <span>{{ posCartBusy ? 'Đang tải giỏ tại quầy...' : 'Giỏ chưa được đồng bộ. Tải lại để tiếp tục bán hàng.' }}</span>
      <button type="button" class="btn btn-sm btn-light border" :disabled="posCartBusy" @click="loadPosCart()">Tải lại giỏ</button>
    </div>

    <div class="pos-mobile-switch pos-segmented" role="group" aria-label="Khu vực bán hàng">
      <button type="button" :aria-pressed="mobilePane === 'catalog'" @click="mobilePane = 'catalog'">Sản phẩm</button>
      <button type="button" :aria-pressed="mobilePane === 'ticket'" @click="mobilePane = 'ticket'">
        Giỏ hàng ({{ totalCartUnits }})<span v-if="totalCartUnits"> · {{ formatPrice(posGrandTotal) }}</span>
      </button>
    </div>
    <div class="pos-layout" :class="'show-' + mobilePane">
      <PosCatalog :locked="posControlsLocked" :placeholder="productPlaceholder" />
      <section class="admin-surface pos-ticket-panel" aria-label="Thông tin hóa đơn tại quầy">
        <!-- Khách hàng gọn trên 1 khối -->
        <div ref="customerBox" class="pos-customer-box" @focusout="onCustomerFocusOut">
          <div class="pos-customer-head">
            <h2 class="pos-section-label"><i class="icon icon-person" aria-hidden="true"></i>Khách hàng</h2>
            <div class="pos-segmented" role="group" aria-label="Loại khách hàng">
              <button type="button" @click="setPosCustomerType('Có tài khoản')" :disabled="posControlsLocked" :aria-pressed="activePosOrder.customer_type === 'Có tài khoản'">Có tài khoản</button>
              <button type="button" @click="setPosCustomerType('Khách lẻ')" :disabled="posControlsLocked" :aria-pressed="activePosOrder.customer_type === 'Khách lẻ'">Khách lẻ</button>
            </div>
          </div>

          <div v-if="activePosOrder.customer_type === 'Khách lẻ'" class="pos-guest-fields">
            <div>
              <label for="pos-guest-name" class="sr-only">Tên khách <span class="form-required">*</span></label>
              <input id="pos-guest-name" v-model="activePosOrder.customer_name" type="text" class="sg-input pos-input-sm" placeholder="Tên khách hàng *" maxlength="100" autocomplete="name" :disabled="posControlsLocked" required>
            </div>
            <div>
              <label for="pos-guest-phone" class="sr-only">Số điện thoại <span class="form-required">*</span></label>
              <input id="pos-guest-phone" :value="activePosOrder.customer_phone" @input="updateCustomerPhone" type="tel" inputmode="numeric" class="sg-input pos-input-sm" placeholder="Số điện thoại *" maxlength="10" autocomplete="tel" :disabled="posControlsLocked" required>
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
            <h2 class="pos-section-label"><ShoppingBag :size="16" aria-hidden="true" />Giỏ hàng
              <span class="pos-cart-badge" aria-live="polite">{{ totalCartUnits }}</span>
            </h2>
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
                title="Làm mới đơn và hoàn kho" aria-label="Làm mới đơn và hoàn kho" @click="requestReset()"
              ><RotateCcw :size="15" aria-hidden="true" /></button>
            </div>
          </div>

          <div v-if="activePosOrder.cart.length === 0" class="pos-cart-empty">
            <ShoppingBag :size="25" :stroke-width="1.5" aria-hidden="true" />
            <span>Chọn màu và cỡ giày để thêm vào phiếu</span>
          </div>

          <div v-else class="pos-cart-lines">
            <div v-for="(c, i) in activePosOrder.cart" :key="c.key" class="pos-cart-line">
              <img :src="c.image || productPlaceholder" class="pos-cart-image" :alt="c.name" @error="imageError">
              <div class="pos-cart-description">
                <p class="pos-cart-name" :title="c.name">{{ c.name }}</p>
                <p class="pos-cart-variant" :title="c.sku">{{ c.color }} · {{ c.standard || 'EU' }} {{ c.size }}<span v-if="c.sku"> · {{ c.sku }}</span></p>
                <div class="pos-cart-price-row">
                  <span>{{ formatPrice(c.price) }}</span>
                  <strong v-if="c.quantity > 1">· {{ formatPrice((Number(c.price) || 0) * (Number(c.quantity) || 0)) }}</strong>
                </div>
              </div>
              <div class="pos-cart-controls">
                <PosQuantity :value="Number(c.quantity)" :max="posCartItemMax(c)" :disabled="posControlsLocked"
                  :label="'trong giỏ ' + c.name + ', ' + c.color + ', cỡ ' + c.size" @change="validateCartItemQty(c, $event)" />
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

          <div v-if="activePosOrder.coupon_code" class="pos-totals-subrow">
            <span>Tạm tính <b>{{ formatPrice(posSubtotal) }}</b></span>
            <span class="pos-discount-val">Giảm giá <b>−{{ formatPrice(posDiscountAmount) }}</b></span>
          </div>

          <div class="pos-payment-row">
            <div class="pos-segmented pos-payment-segmented" role="group" aria-label="Phương thức thanh toán">
              <button type="button" :disabled="posControlsLocked" :aria-pressed="activePosOrder.payment_method === 'Tiền mặt'" @click="activePosOrder.payment_method = 'Tiền mặt'">
                <Banknote :size="14" aria-hidden="true" /> Tiền mặt
              </button>
              <button type="button" :disabled="posControlsLocked" :aria-pressed="activePosOrder.payment_method === 'Chuyển khoản'" @click="activePosOrder.payment_method = 'Chuyển khoản'">
                <Landmark :size="14" aria-hidden="true" /> Chuyển khoản
              </button>
            </div>
          </div>

          <div v-if="activePosOrder.payment_method === 'Tiền mặt'" class="pos-cash-box">
            <div class="pos-cash-grid">
              <label for="pos-cash-given" class="pos-cash-label">Khách đưa <span class="form-required" aria-hidden="true">*</span></label>
              <div class="pos-cash-input-wrap">
                <input id="pos-cash-given" type="text" required inputmode="numeric" autocomplete="off"
                  :value="cashDisplay" @input="updateCash" @focus="startCashInput" @blur="editingCash = false"
                  @keydown.enter.prevent="$event.target.blur()" class="sg-input pos-input-sm pos-cash-input"
                  :class="{ 'has-reset': activePosOrder.cash_given_auto === false }" :disabled="posControlsLocked">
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

          <button type="button" @click="checkoutPos()" :disabled="posControlsLocked || activePosOrder.cart.length === 0"
            class="btn btn-dark w-full pos-submit-btn" aria-label="Tạo đơn / Thanh toán">
            <span><CheckCircle2 :size="17" aria-hidden="true" />{{ posSubmitting ? 'Đang xử lý…' : posCartBusy ? 'Đang cập nhật…' : 'Thanh toán' }}</span>
            <strong aria-live="polite">{{ formatPrice(posGrandTotal) }}</strong>
          </button>
        </footer>
      </section>
    </div>

    <!-- Xác nhận thanh toán -->
    <div v-if="posConfirmModal.open" class="custom-modal-overlay" @click.self="posConfirmModal.open = false">
      <div v-dialog-focus="() => { posConfirmModal.open = false }" class="custom-modal-box p-4" role="dialog" aria-modal="true" aria-label="Xác nhận thanh toán" style="max-width:420px">
        <h2 class="confirm-title">Xác nhận thanh toán</h2>
        <p class="confirm-code">{{ activeInvoiceCode }} · {{ activePosOrder.customer_name }} · {{ activePosOrder.customer_phone }}</p>
        <div class="confirm-summary">
          <p><span>Số lượng</span><b>{{ totalCartUnits }} sản phẩm</b></p>
          <p v-if="activePosOrder.coupon_code"><span>Giảm giá · {{ activePosOrder.coupon_code }}</span><b>−{{ formatPrice(posDiscountAmount) }}</b></p>
          <p class="confirm-total"><span>{{ activePosOrder.payment_method }}</span><b>{{ formatPrice(posGrandTotal) }}</b></p>
          <template v-if="activePosOrder.payment_method === 'Tiền mặt'">
            <p><span>Khách đưa</span><b>{{ formatPrice(activePosOrder.cash_given) }}</b></p>
            <p><span>Trả lại khách</span><b>{{ formatPrice(posChange) }}</b></p>
          </template>
        </div>
        <div class="flex justify-end gap-2 mt-3"><button type="button" class="btn btn-light border" @click="posConfirmModal.open = false">Quay lại</button><button type="button" class="btn btn-dark" @click="confirmPosCheckout" :disabled="posSubmitting || !!catalogError">Xác nhận</button></div>
      </div>
    </div>

    <!-- Xác nhận xóa phiếu chờ -->
    <div v-if="closingCart" class="custom-modal-overlay" @click.self="dismissCloseCart()">
      <div v-dialog-focus="dismissCloseCart" class="custom-modal-box p-4" role="dialog" aria-modal="true" aria-labelledby="pos-close-title" style="max-width:420px">
        <h6 id="pos-close-title" class="font-bold mb-3">{{ closingCart.reset ? 'Làm mới' : 'Xóa phiếu chờ' }} {{ closingCart.code }}?</h6>
        <p class="text-sm text-gray-600 mb-4">Các sản phẩm đang giữ sẽ được trả lại tồn kho. Thông tin nhập cho hóa đơn này sẽ được xóa.</p>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-light border" :disabled="posCartBusy" @click="dismissCloseCart()">Giữ hóa đơn</button>
          <button type="button" class="btn btn-dark" :disabled="posCartBusy" @click="confirmCloseCart()">{{ posCartBusy ? 'Đang xử lý…' : closingCart.reset ? 'Làm mới và hoàn kho' : 'Xóa hóa đơn & hoàn kho' }}</button>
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
.pos-page {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 484px;
  height: calc(100dvh - var(--admin-topbar-height) - 2 * var(--admin-gutter));
  font-variant-numeric: tabular-nums;
}
.pos-page .pos-header { flex-wrap: nowrap; flex: none; gap: 16px; }
.pos-header h1 { flex: none; }
.pos-title, .pos-tabs, .pos-cashier-tag { display: flex; align-items: center; min-width: 0; gap: 8px; }
.pos-title { flex-shrink: 0; gap: 16px; }
.pos-cashier-tag { max-width: 165px; font-size: 12px; color: var(--admin-muted); overflow: hidden; white-space: nowrap; }
.pos-cashier-tag svg { flex: none; }
.pos-tabs { justify-content: flex-end; }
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
.pos-page .btn.pos-pending-add { width: 36px; min-height: 36px; height: 36px; padding: 0; }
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

.pos-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(346px, 41%, 455px);
  gap: 14px;
  min-height: 0;
  flex: 1;
}
.pos-ticket-panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  container: ticket / inline-size;
}
.pos-cart-head .pos-current-actions .btn { width: 28px; min-height: 28px; height: 28px; padding: 0; border: 0; }
/* Khối khách hàng gọn */
.pos-customer-box {
  position: relative;
  flex: none;
  padding: 11px 14px 12px;
  border-bottom: 1px solid var(--admin-line);
}
.pos-customer-head, .pos-cart-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.pos-customer-head { margin-bottom: 8px; }
.pos-ticket-panel .pos-section-label {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  color: var(--admin-ink);
  font-size: 14px;
  font-weight: 640;
  letter-spacing: -.02em;
}
.pos-section-label :is(svg, i) { color: var(--admin-accent); font-size: 17px; }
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
.pos-segmented button[aria-pressed=true] {
  background: var(--admin-panel);
  color: var(--admin-accent-dark);
  box-shadow: 0 1px 3px rgb(29 30 49 / 12%);
}
.pos-guest-fields {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(125px, 1fr);
  gap: 7px;
}
.pos-page .pos-input-sm.sg-input { min-height: 34px; height: 34px; padding: 5px 10px; font-size: 12.5px; }
.pos-page .pos-mobile-switch { display: none; }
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

.pos-cart-section {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 85px;
}
.pos-cart-head { flex: none; padding: 7px 12px 3px 14px; }
.pos-cart-badge { color: var(--admin-accent-dark); background: var(--admin-accent-soft); padding: 2px 7px; font-size: 11px; border-radius: 6px; }
.pos-cart-empty {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 0 10px 8px;
  color: var(--admin-muted);
  text-align: center;
  font-size: 12px;
}
.pos-cart-empty svg { color: #898ba8; }
.pos-cart-lines {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: #cfcfd5 transparent;
  padding: 0 14px;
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
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pos-cart-price-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 5px;
  font-size: 12px;
  font-weight: 550;
  color: var(--admin-ink);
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
  padding: 11px 14px 13px;
  border-top: 1px solid var(--admin-line);
  border-radius: 0 0 var(--admin-radius-panel) var(--admin-radius-panel);
  background: #fafafb;
}
.pos-checkout-footer :deep(.pos-coupon.is-compact) { margin-bottom: 9px; }
.pos-totals-subrow {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 8px;
  justify-content: space-between;
  margin-bottom: 8px;
  color: var(--admin-muted);
  font-size: 12px;
}
.pos-totals-subrow b { color: var(--admin-ink); font-weight: 600; }
.pos-discount-val b { color: var(--admin-success-ink); }
.pos-payment-row { margin-bottom: 8px; }
.pos-payment-segmented { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); width: 100%; }
.pos-payment-segmented button { min-height: 30px; font-size: 12px; }
.pos-cash-box { margin-bottom: 9px; }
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
.pos-page .btn.pos-submit-btn {
  justify-content: space-between;
  min-height: 42px;
  padding: 8px 14px;
  font-size: 14px;
}
.pos-submit-btn span { display: inline-flex; align-items: center; gap: 7px; }
.pos-submit-btn strong { font-size: 17px; font-weight: 680; }
.pos-submit-btn:disabled { opacity: .65; }
.confirm-title { font-size: 18px; }
.confirm-code { margin: 4px 0 12px; color: var(--admin-muted); font-size: 12px; overflow-wrap: anywhere; }
.confirm-summary { padding: 10px 14px; border-radius: 10px; background: var(--admin-canvas); }
.confirm-summary p { display: flex; justify-content: space-between; gap: 12px; margin: 4px 0; font-size: 13px; }
.confirm-summary .confirm-total { font-size: 16px; color: var(--admin-accent-dark); }

.pos-invoice-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 10px clamp(12px, 3vw, 22px);
  border-top: 1px solid var(--admin-line);
}

@media (max-height: 690px) {
  .pos-customer-box { padding-block: 8px; }
  .pos-customer-head { margin-bottom: 6px; }
  .pos-checkout-footer { padding-block: 8px 10px; }
  .pos-cart-head { padding-block: 4px 0; }
  .pos-checkout-footer :deep(.pos-coupon.is-compact), .pos-totals-subrow, .pos-payment-row, .pos-cash-box { margin-bottom: 6px; }
}
@media (min-width: 1024px) and (max-width: 1150px) {
  .pos-cashier-tag { display: none; }
}
@media (max-width: 759px) {
  .pos-page { min-height: 565px; }
  .pos-page .pos-header { flex-wrap: wrap; gap: 8px 14px; margin-bottom: 9px; }
  .pos-header h1 { font-size: 21px; }
  .pos-title { justify-content: space-between; width: 100%; }
  .pos-tabs { width: 100%; justify-content: flex-start; }
  .pos-tabs-bar { min-width: 0; }
  .pos-page .pos-mobile-switch { display: grid; grid-template-columns: 1fr 1.45fr; flex: none; margin-bottom: 9px; }
  .pos-mobile-switch button { flex-wrap: wrap; min-height: 36px; padding-inline: 4px; font-size: 12px; gap: 2px; }
  .pos-layout { grid-template-columns: minmax(0, 1fr); }
  .pos-layout.show-ticket .pos-catalog-panel, .pos-layout.show-catalog .pos-ticket-panel { display: none; }
}
@container ticket (max-width: 365px) {
  .pos-cart-lines { padding-inline: 10px; }
  .pos-customer-box, .pos-checkout-footer { padding-inline: 10px; }
  .pos-ticket-panel .pos-section-label { gap: 4px; font-size: 13px; }
  .pos-cart-line { gap: 6px; grid-template-columns: 34px minmax(0, 1fr) auto; }
  .pos-cart-image { width: 34px; height: 34px; }
  .pos-segmented button { padding-inline: 7px; }
  .pos-change-pill { min-width: 78px; }
}
@container ticket (max-width: 315px) {
  .pos-section-label .icon { display: none; }
  .pos-customer-head { gap: 4px; }
  .pos-guest-fields { grid-template-columns: 1fr 1fr; }
  .pos-segmented button { padding-inline: 5px; font-size: 11px; }
  .pos-cart-image { display: none; }
  .pos-cart-line { grid-template-columns: minmax(0, 1fr) auto; }
  .pos-cash-label { font-size: 11px; }
  .pos-cash-grid { gap: 3px; }
  .pos-page .btn.pos-submit-btn { padding-inline: 10px; font-size: 13px; }
}
</style>
