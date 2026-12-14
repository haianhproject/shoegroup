<!-- Mục đích: Trang thanh toán, xác nhận giỏ hàng, địa chỉ, vận chuyển và phương thức trả tiền. -->
<script setup>
import StoreIllustration from '../components/StoreIllustration.vue'
import { computed, reactive, ref, onMounted, onUnmounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ExternalLink, MapPin, Ticket, X } from 'lucide-vue-next'
import {
  cartItems, cartCount, cartSubtotal, formatCurrency, clearCart,
  refreshCartAvailability, cartHasUnavailableItems,
} from '../stores/cartStore'
import { currentUser } from '../stores/authStore'
import { notify } from '../stores/uiStore'
import { api } from '../services/apiClient'
import { couponStatus, couponType } from '../services/coupons'
import { addressBookApi, formatAddress, vietnamAddressApi } from '../services/addressService'
import { shippingApi } from '../services/shippingService'
import { getCheckoutAttempt, clearCheckoutAttempt, rememberCheckoutConfirmation } from '../services/checkoutAttempt'
import { formatOrderCode } from '../services/orderCode'
import { vDialogFocus } from '../directives/dialogFocus'

const router = useRouter()

const userId = computed(() => currentUser.value?.id_user ?? currentUser.value?.id ?? currentUser.value?.UserID)
let pageActive = true
onUnmounted(() => { pageActive = false })

const savedAddresses = ref([])
const addressesLoading = ref(false)
const addressSaving = ref(false)
const selectedAddressId = ref(null)
const selectedAddress = computed(() => savedAddresses.value.find(a => a.id === selectedAddressId.value) || null)
const deliveryAddress = computed(() => formatAddress(selectedAddress.value))
const mapQuery = computed(() => encodeURIComponent(deliveryAddress.value + ', Việt Nam'))
const loadedMap = ref('')

const shippingCode = ref('STANDARD')
const shippingMethods = ref([])
const shippingQuotes = reactive({})
const shippingLoading = ref(false)
const shippingQuoteError = ref('')
let shippingQuoteRequestId = 0
const paymentCode = ref('COD')
const placing = ref(false)

const payments = [
  {
    code: 'BANK',
    name: 'Chuyển khoản',
    desc: 'Đơn demo ghi nhận thanh toán ngay khi đặt.',
    method: 'Chuyển khoản ngân hàng (VietQR)',
  },
  {
    code: 'COD',
    name: 'Thanh toán khi nhận hàng (COD)',
    desc: '',
    method: 'Thanh toán khi nhận hàng (COD)',
  },
]

// BỘ LỌC PHONE NGHIÊM NGẶT
const isValidPhone = (phone) => {
  const p = String(phone || '').trim()
  if (!/^0(?:3|5|7|8|9)[0-9]{8}$/.test(p)) return false
  if (/(\d)\1{5,}/.test(p)) return false
  return true
}

watch(userId, (id) => {
  savedAddresses.value = []
  selectedAddressId.value = null
  router.replace(id ? '/cart' : { path: '/login', query: { redirect: '/checkout' } })
})

const loadAddresses = async () => {
  const owner = userId.value
  addressesLoading.value = true
  try {
    const addresses = await addressBookApi.list()
    if (!pageActive || userId.value !== owner) return
    savedAddresses.value = addresses
  } catch (error) {
    if (!pageActive || userId.value !== owner) return
    savedAddresses.value = []
    notify({ type: 'error', message: error.message || 'Không tải được sổ địa chỉ.' })
  } finally {
    addressesLoading.value = false
  }

  if (savedAddresses.value.length > 0) {
    const def = savedAddresses.value.find((a) => a.isDefault) || savedAddresses.value[0]
    selectedAddressId.value = def.id
  } else {
    selectedAddressId.value = null
  }
}

onMounted(async () => {
  const owner = userId.value
  if (!cartCount.value) return
  const stockResult = await refreshCartAvailability()
  if (!pageActive || userId.value !== owner) return
  if (!stockResult.ok) {
    notify({ type: 'warning', title: 'Chưa kiểm tra được tồn kho', message: 'Vui lòng quay lại giỏ hàng và thử lại.' })
    router.replace('/cart')
    return
  }
  if (stockResult.outOfStock.length || stockResult.insufficient.length || cartHasUnavailableItems.value) {
    notify({
      type: 'error',
      title: 'Giỏ hàng đã thay đổi',
      message: 'Có sản phẩm vừa hết hàng hoặc không còn đủ số lượng. Vui lòng kiểm tra lại giỏ hàng.',
    })
    router.replace('/cart')
    return
  }
  await Promise.all([loadAddresses(), loadShippingMethods()])
})

/* ---- API ĐỊA CHỈ MỚI & TÌM KIẾM NHANH ---- */
const addrModal = reactive({
  open: false, recipient: '', phone: '', provinceId: '', provinceName: '', communeId: '', communeName: '', line: '', isDefault: false
})
const provinces = ref([])
const communes = ref([])
const loadingCommunes = ref(false)

// State tìm kiếm & Dropdown
const searchProvince = ref('')
const searchCommune = ref('')
const showProvinceDropdown = ref(false)
const showCommuneDropdown = ref(false)

// Lọc Tỉnh/Thành phố theo từ khóa gõ vào.
const filteredProvinces = computed(() => {
  if (!searchProvince.value) return provinces.value
  const kw = searchProvince.value.toLowerCase().trim()
  return provinces.value.filter(p => p.name.toLowerCase().includes(kw))
})

// Lọc Phường/Xã theo từ khóa gõ vào.
const filteredCommunes = computed(() => {
  if (!searchCommune.value) return communes.value
  const kw = searchCommune.value.toLowerCase().trim()
  return communes.value.filter(c => c.name.toLowerCase().includes(kw))
})

const fetchProvinces = async () => {
  try {
    provinces.value = await vietnamAddressApi.provinces()
  } catch (error) {
    provinces.value = []
    notify({ type: 'error', message: error.message || 'Không tải được danh sách Tỉnh/Thành.' })
  }
}

const selectProvince = async (p) => {
  addrModal.provinceId = p.code
  addrModal.provinceName = p.name
  searchProvince.value = p.name
  showProvinceDropdown.value = false

  addrModal.communeId = ''
  addrModal.communeName = ''
  searchCommune.value = ''
  communes.value = []

  loadingCommunes.value = true
  try {
    const rows = await vietnamAddressApi.wards(p.code)
    if (String(addrModal.provinceId) === String(p.code)) communes.value = rows
  } catch (error) {
    if (String(addrModal.provinceId) === String(p.code)) communes.value = []
    notify({ type: 'error', message: error.message || 'Không tải được danh sách Phường/Xã.' })
  } finally {
    if (String(addrModal.provinceId) === String(p.code)) loadingCommunes.value = false
  }
}

const selectCommune = (c) => {
  addrModal.communeId = c.code
  addrModal.communeName = c.name
  searchCommune.value = c.name
  showCommuneDropdown.value = false
}

const openAddAddress = () => {
  addrModal.recipient = currentUser.value?.full_name || ''
  addrModal.phone = currentUser.value?.phone || ''
  addrModal.provinceId = ''
  addrModal.provinceName = ''
  addrModal.communeId = ''
  addrModal.communeName = ''
  addrModal.line = ''
  addrModal.isDefault = savedAddresses.value.length === 0
  communes.value = []
  searchProvince.value = ''
  searchCommune.value = ''
  showProvinceDropdown.value = false
  showCommuneDropdown.value = false
  addrModal.open = true
  if (!provinces.value.length) fetchProvinces()
}

const saveNewAddress = async () => {
  if (addressSaving.value) return
  const cleanPhone = addrModal.phone.trim()

  if (!addrModal.recipient.trim()) {
    notify({ type: 'error', message: 'Vui lòng nhập tên người nhận.' })
    return
  }

  if (!isValidPhone(cleanPhone)) {
    notify({ type: 'error', title: 'SĐT không hợp lệ', message: 'Vui lòng nhập đúng 10 số, đúng nhà mạng Việt Nam và không dùng chuỗi số ảo.' })
    return
  }

  if (!addrModal.provinceId || !addrModal.communeId || !addrModal.line.trim()) {
    notify({ type: 'error', message: 'Vui lòng chọn đầy đủ Tỉnh/Thành, Phường/Xã và nhập số nhà.' })
    return
  }

  const payload = {
    recipient: addrModal.recipient.trim(),
    phone: cleanPhone,
    province: addrModal.provinceName,
    ward: addrModal.communeName,
    line: addrModal.line.trim(),
    isDefault: addrModal.isDefault
  }

  addressSaving.value = true
  const owner = userId.value
  try {
    const newAddr = await addressBookApi.create(payload)
    if (!pageActive || userId.value !== owner) return
    const others = savedAddresses.value
      .filter(address => address.id !== newAddr.id)
      .map(address => newAddr.isDefault ? { ...address, isDefault: false } : address)
    savedAddresses.value = [newAddr, ...others].sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
    selectedAddressId.value = newAddr.id
    addrModal.open = false
    notify({ type: 'success', message: 'Đã thêm địa chỉ vào sổ và tự động chọn cho đơn hàng.' })
  } catch (error) {
    notify({ type: 'error', message: error.message || 'Không thể thêm địa chỉ.' })
  } finally {
    addressSaving.value = false
  }
}

/* ---- API báo giá vận chuyển ---- */
const shippingAddressPayload = computed(() => {
  const address = selectedAddress.value
  if (!address) return null
  return {
    province: address.provinceName || address.province || '',
    district: address.district || '',
    ward: address.communeName || address.ward || '',
    address: formatAddress(address),
  }
})

const loadShippingMethods = async () => {
  const methods = await shippingApi.methods()
  if (!pageActive) return
  shippingMethods.value = methods.filter(method => method.code === shippingCode.value)
  await refreshShippingQuotes()
}

const refreshShippingQuotes = async () => {
  const location = shippingAddressPayload.value
  const methods = shippingMethods.value
  const requestId = ++shippingQuoteRequestId

  Object.keys(shippingQuotes).forEach((code) => { delete shippingQuotes[code] })
  shippingQuoteError.value = ''
  if (!location || !methods.length) {
    shippingLoading.value = false
    return
  }

  shippingLoading.value = true
  const results = await Promise.allSettled(
    methods.map((method) => shippingApi.quote({ ...location, methodCode: method.code })),
  )
  // Bỏ qua kết quả cũ nếu khách vừa đổi địa chỉ/phương thức.
  if (requestId !== shippingQuoteRequestId) return

  let successCount = 0
  results.forEach((result, index) => {
    if (result.status !== 'fulfilled' || !result.value) return
    const method = methods[index]
    shippingQuotes[method.code] = {
      ...result.value,
      methodCode: method.code,
      fee: result.value.fee == null ? Number(method.basePrice) || 0 : Number(result.value.fee),
      eta: result.value.eta || method.eta,
    }
    successCount += 1
  })
  if (!successCount) {
    shippingQuoteError.value = 'Phí tạm tính. Đơn hàng sẽ dùng phí do máy chủ tính.'
  }
  shippingLoading.value = false
}

watch([selectedAddressId, shippingCode], () => {
  refreshShippingQuotes()
})

const selectedShippingMethod = computed(() =>
  shippingMethods.value.find((method) => method.code === shippingCode.value) || null,
)

const selectedShippingQuote = computed(() => shippingQuotes[shippingCode.value] || null)

const shippingFee = computed(() => {
  if (selectedShippingQuote.value) return Number(selectedShippingQuote.value.fee) || 0
  return Number(selectedShippingMethod.value?.basePrice) || 0
})

const etaText = computed(() =>
  selectedShippingQuote.value?.eta || selectedShippingMethod.value?.eta || '',
)

/* ---- Coupons ---- */
const couponCode = ref('')
const appliedCoupon = ref(null)
const couponError = ref('')
const dbCoupons = ref([])
const couponsLoading = ref(false)

const couponValueLabel = (coupon) => {
  const type = couponType(coupon)
  const value = Number(coupon?.value) || 0
  if (type === 'freeship') return 'Miễn phí vận chuyển'
  return `Giảm ${type === 'percent' ? value + '%' : formatCurrency(value)}`
}
const selectCoupon = (coupon) => {
  couponCode.value = coupon?.code || ''
  applyCoupon()
}

async function loadCoupons() {
  couponsLoading.value = true
  try {
    const list = await api.get('/discounts')
    if (Array.isArray(list)) {
      const now = new Date()
      dbCoupons.value = list.filter(d => couponStatus(d, now) === 'available')
    }
  } catch { dbCoupons.value = [] } finally { couponsLoading.value = false }
}
loadCoupons()

const applyCoupon = () => {
  couponError.value = ''
  const code = couponCode.value.trim().toUpperCase()
  if (!code) { couponError.value = 'Vui lòng nhập mã giảm giá.'; return }

  const c = dbCoupons.value.find((x) => (x.code || '').toUpperCase() === code)
  if (!c) {
    couponError.value = 'Mã giảm giá không hợp lệ hoặc đã hết hạn.'
    appliedCoupon.value = null
    return
  }

  if (couponStatus(c) !== 'available') {
    couponError.value = 'Mã giảm giá không còn khả dụng.'
    appliedCoupon.value = null
    return
  }

  const minOrder = Number(c.min_order ?? 0)
  if (minOrder > 0 && cartSubtotal.value < minOrder) {
    couponError.value = `Đơn tối thiểu ${formatCurrency(minOrder)} để áp dụng mã này.`
    appliedCoupon.value = null
    return
  }

  if (appliedCoupon.value?.code === c.code) return

  appliedCoupon.value = c
  couponCode.value = c.code
  notify({ type: 'success', title: 'Áp dụng thành công!', message: c.name || couponValueLabel(c) })
}

const removeCoupon = () => {
  appliedCoupon.value = null
  couponCode.value = ''
  couponError.value = ''
}

const discountAmount = computed(() => {
  if (!appliedCoupon.value) return 0
  const c = appliedCoupon.value
  const sub = cartSubtotal.value
  let amt = 0

  const type = couponType(c)
  const val = Number(c.value) || 0

  if (type === 'fixed') amt = val
  else if (type === 'percent') amt = Math.round((sub * val) / 100)
  else if (type === 'freeship') return shippingFee.value

  const maxDisc = Number(c.max_discount || 0)
  if (maxDisc > 0 && amt > maxDisc) amt = maxDisc
  return Math.min(amt, sub)
})

const total = computed(() => Math.max(0, cartSubtotal.value + shippingFee.value - discountAmount.value))

const placeOrder = async () => {
  const owner = userId.value
  if (placing.value || !owner) return
  const stillActive = () => pageActive && userId.value === owner
  placing.value = true
  void import('./OrderSuccessView.vue').catch(() => {})
  try {
    const stockResult = await refreshCartAvailability()
    if (!stillActive()) return
    if (!stockResult.ok) {
      notify({ type: 'warning', title: 'Chưa kiểm tra được tồn kho', message: 'Vui lòng thử lại.' })
      return
    }
    if (stockResult.priceChanged?.length) {
      notify({ type: 'warning', title: 'Giá vừa thay đổi', message: 'Kiểm tra tổng tiền mới rồi đặt hàng lại.' })
      return
    }
    if (stockResult.outOfStock.length || stockResult.insufficient.length || cartHasUnavailableItems.value) {
      notify({ type: 'warning', title: 'Giỏ hàng cần cập nhật', message: 'Kiểm tra lại các sản phẩm còn hàng.' })
      await router.push('/cart')
      return
    }

    const address = selectedAddress.value
    if (!address || !deliveryAddress.value) {
      notify({ type: 'warning', title: 'Chọn địa chỉ nhận hàng' })
      return
    }

    const payment = payments.find(method => method.code === paymentCode.value)
    const payload = {
      userId: owner,
      totalAmount: total.value,
      customerName: String(address.recipient || address.fullName || '').trim(),
      customerPhone: String(address.phone || '').replace(/\s+/g, ''),
      shippingAddress: deliveryAddress.value,
      addressId: address.id,
      shippingMethodCode: shippingCode.value,
      shippingFee: shippingFee.value,
      discountAmount: discountAmount.value,
      paymentMethod: payment.method,
      paymentStatus: 'Chưa thanh toán',
      status: 'Chờ xác nhận',
      note: '',
      couponCode: appliedCoupon.value?.code || null,
      items: cartItems.value.map(item => ({
        product_id: Number(item.id_product ?? item.product?.id_product ?? item.product_id) || null,
        variant_id: item.variant_id == null ? null : Number(item.variant_id),
        quantity: item.quantity ?? 1,
        price: item.unitPrice ?? item.price ?? 0,
        size: item.size?.size_name ?? item.size ?? '',
        color: item.color?.color_label ?? item.color?.color_name ?? item.color ?? '',
        name: item.product?.product_name ?? item.product_name ?? item.name ?? '',
      })),
    }
    if (!payload.items.length) return

    const attempt = getCheckoutAttempt(payload)
    const data = await api.post('/orders', payload, { headers: { 'Idempotency-Key': attempt.key } })
    const orderId = String(data?.orderId ?? data?.OrderID ?? '')
    if (!/^[1-9]\d*$/.test(orderId)) throw new Error('Máy chủ chưa trả mã đơn hợp lệ.')
    if (userId.value !== owner) return

    if (stillActive()) {
      rememberCheckoutConfirmation({
        id: orderId,
        userId: owner,
        code: data.orderCode || formatOrderCode(orderId, data.createdAt),
        status: 'PENDING',
        address: payload.shippingAddress,
        eta: data.eta || etaText.value,
        total: data.totalAmount ?? payload.totalAmount,
        method: payment.name,
        paymentStatus: data.paymentStatus,
      })
      await router.replace({ name: 'order-success', query: { orderId } })
    }
    if (userId.value === owner) {
      await clearCart()
      clearCheckoutAttempt(attempt.key)
    }
  } catch (error) {
    if (!stillActive()) return
    if (error?.status === 409) {
      const refreshed = await refreshCartAvailability()
      if (!stillActive()) return
      if (refreshed.ok && (refreshed.outOfStock.length || refreshed.insufficient.length || cartHasUnavailableItems.value)) {
        notify({ type: 'warning', title: 'Giỏ hàng cần cập nhật', message: 'Một sản phẩm vừa hết hoặc không đủ số lượng.' })
        await router.push('/cart')
        return
      }
    }
    notify({ type: 'error', title: 'Chưa thể đặt hàng', message: error.message || 'Vui lòng thử lại.' })
  } finally {
    placing.value = false
  }
}
</script>

<template>
  <div class="checkout-page">

    <!-- ── Giỏ trống ── -->
    <div v-if="cartCount === 0 && !placing" class="pt-24 flex flex-col items-center justify-center py-24 px-6 text-center">
      <StoreIllustration kind="bag" class="mb-5" />
      <h2 class="text-3xl font-semibold text-[#0E0E0E] mb-2">Giỏ hàng của bạn đang trống</h2>
      <p class="text-sm text-[#737373] mb-6">Không có sản phẩm nào để tiến hành thanh toán.</p>
      <router-link to="/products" class="btn-sg-warm">MUA SẮM NGAY</router-link>
    </div>

    <div v-else class="checkout-grid">

      <!-- ══ CỘT TRÁI: Form thông tin thanh toán (chiếm 52% màn hình, cân đối sang trái) ══ -->
      <div class="checkout-card">
        <div>

          <h1 class="checkout-title">Thanh toán</h1>

          <!-- ── 2. GIAO HÀNG & SỔ ĐỊA CHỈ ── -->
          <div>
            <div class="flex items-center justify-between gap-3 mb-2">
              <h2 class="checkout-section-title">Địa chỉ nhận hàng</h2>
              <button
                type="button"
                @click="openAddAddress"
                :disabled="placing"
                class="inline-flex items-center gap-1 text-xs font-semibold text-store-primary hover:underline cursor-pointer bg-transparent border-none p-0"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 5v14M5 12h14"/></svg>
                Thêm địa chỉ
              </button>
            </div>

            <!-- Loading sổ địa chỉ -->
            <div v-if="addressesLoading" class="text-xs text-[#737373] py-2 flex items-center gap-2">
              <svg class="animate-spin w-3.5 h-3.5" viewBox="0 0 24 24" fill="none"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/></svg>
              Đang tải sổ địa chỉ…
            </div>

            <!-- Danh sách Sổ Địa Chỉ đã lưu -->
            <div v-else-if="savedAddresses.length > 0" class="flex flex-col gap-2 mb-4" role="radiogroup" aria-label="Địa chỉ nhận hàng">
              <div
                v-for="a in savedAddresses"
                :key="a.id"
                @click="!placing && (selectedAddressId = a.id)"
                role="radio"
                :aria-checked="selectedAddressId === a.id"
                :aria-disabled="placing"
                :tabindex="placing ? -1 : 0"
                @keydown.enter.prevent="!placing && (selectedAddressId = a.id)"
                @keydown.space.prevent="!placing && (selectedAddressId = a.id)"
                class="flex items-start gap-3 border rounded-xl p-3.5 transition-all cursor-pointer"
                :class="selectedAddressId === a.id
                  ? 'border-store-primary bg-store-primary-soft shadow-xs'
                  : 'bg-white border-[var(--sg-line)] hover:border-store-primary-line'"
              >
                <!-- Radio chọn địa chỉ -->
                <span
                  class="mt-0.5 w-4 h-4 rounded-full border-2 flex-shrink-0 flex items-center justify-center transition-colors"
                  :class="selectedAddressId === a.id ? 'border-store-primary' : 'border-[#D4D4D4]'"
                >
                  <span v-if="selectedAddressId === a.id" class="w-2 h-2 rounded-full bg-store-primary"></span>
                </span>
                <div class="min-w-0 flex-1">
                  <div class="flex items-center flex-wrap gap-x-2 gap-y-0.5">
                    <span class="text-sm font-semibold text-[#0E0E0E]">{{ a.recipient || a.fullName }} · {{ a.phone }}</span>
                    <span v-if="a.isDefault" class="text-[10px] font-bold text-store-primary-hover bg-white border border-store-primary-line px-1.5 py-0.5 rounded leading-none">Mặc định</span>
                  </div>
                  <div class="text-xs text-[#737373] mt-1 leading-relaxed">{{ formatAddress(a) }}</div>
                </div>
              </div>
            </div>

            <!-- Khi chưa có địa chỉ nào trong sổ -->
            <p v-else class="checkout-empty-address">Thêm địa chỉ để nhận hàng.</p>

            <figure v-if="deliveryAddress" class="checkout-map">
              <figcaption>
                <span><MapPin :size="16" aria-hidden="true" /> Vị trí giao hàng</span>
                <a :href="'https://www.google.com/maps/search/?api=1&query=' + mapQuery" target="_blank" rel="noopener noreferrer">
                  Mở bản đồ <ExternalLink :size="13" aria-hidden="true" />
                </a>
              </figcaption>
              <div class="checkout-map-preview" :aria-busy="loadedMap !== mapQuery">
                <p v-if="loadedMap !== mapQuery" role="status">Đang tải bản đồ…</p>
                <iframe
                  :key="mapQuery"
                  :src="'https://www.google.com/maps?q=' + mapQuery + '&output=embed'"
                  title="Bản đồ vị trí giao hàng"
                  loading="lazy"
                  referrerpolicy="no-referrer-when-downgrade"
                  @load="loadedMap = mapQuery"
                />
              </div>
            </figure>
          </div>

          <div v-if="selectedAddress" class="checkout-delivery">
            <div>
              <strong>Giao hàng tiêu chuẩn</strong>
              <p v-if="shippingLoading" role="status">Đang tính phí giao hàng…</p>
              <p v-else-if="shippingQuoteError" role="status">{{ shippingQuoteError }}</p>
              <p v-else-if="etaText">Dự kiến {{ etaText }}</p>
            </div>
            <span v-if="!shippingLoading">{{ shippingFee ? formatCurrency(shippingFee) : 'Miễn phí' }}</span>
          </div>

          <section aria-labelledby="checkout-payment-title">
            <h2 id="checkout-payment-title" class="checkout-section-title">Phương thức thanh toán</h2>
            <div class="checkout-payments">
              <label v-for="payment in payments" :key="payment.code" class="checkout-payment-option">
                <input v-model="paymentCode" type="radio" name="payment-method" :value="payment.code" :disabled="placing" />
                <span>
                  <strong>{{ payment.name }}</strong>
                  <small v-if="payment.desc">{{ payment.desc }}</small>
                </span>
              </label>
            </div>
          </section>
        </div>
      </div>

      <!-- Tóm tắt đơn hàng -->
      <aside class="checkout-card checkout-sidebar" aria-labelledby="checkout-summary-title">
        <h2 id="checkout-summary-title" class="checkout-section-title mb-3">Đơn hàng của bạn</h2>

          <!-- Danh sách sản phẩm -->
          <div class="checkout-items space-y-3 mb-4">
            <div v-for="item in cartItems" :key="item.id_product_detail" class="flex items-center gap-3">
              <div class="relative flex-shrink-0 w-16 h-16 rounded-xl border border-[var(--sg-line)] bg-white p-1 flex items-center justify-center">
                <img
                  :src="item.color?.image || item.product?.image_url || '/placeholder.png'"
                  :alt="item.product?.product_name || 'Product'"
                  class="w-full h-full object-contain"
                />
                <span class="absolute -top-2 -right-2 min-w-[20px] h-5 px-1 bg-store-primary text-white text-[11px] font-bold rounded-full flex items-center justify-center ring-2 ring-white">
                  {{ item.quantity }}
                </span>
              </div>
              <div class="flex-1 min-w-0">
                <div class="text-xs font-bold text-[#0E0E0E] leading-snug line-clamp-2 uppercase tracking-tight">{{ item.product?.product_name }}</div>
                <div class="text-[11px] text-[#737373] mt-0.5">{{ item.size?.standard || 'Cỡ' }} {{ item.size?.size_name || item.size }} · {{ item.color?.color_label || item.color?.color_name || item.color }}</div>
              </div>
              <div class="text-sm font-semibold text-[#0E0E0E] whitespace-nowrap">
                {{ formatCurrency(item.subtotal) }}
              </div>
            </div>
          </div>

          <!-- Mã giảm giá -->
          <div class="border-t border-[var(--sg-line)] pt-4 mb-4">
            <div class="flex gap-2 mb-2">
              <input
                v-model="couponCode"
                type="text"
                placeholder="Nhập mã giảm giá"
                aria-label="Mã giảm giá"
                class="min-w-0 flex-1 border border-[var(--sg-line)] rounded-lg px-3.5 py-2.5 text-sm outline-none focus:border-store-primary transition-colors bg-white"
                @keyup.enter="applyCoupon"
              />
              <button
                type="button"
                class="px-4 text-xs font-semibold rounded-lg border border-[var(--sg-line)] text-store-primary hover:border-store-primary-line hover:bg-store-primary-soft transition-colors bg-white cursor-pointer whitespace-nowrap disabled:opacity-50"
                :disabled="couponsLoading"
                @click="applyCoupon"
              >
                {{ couponsLoading ? '...' : 'Áp dụng' }}
              </button>
            </div>

            <div v-if="couponError" class="text-xs text-red-600 mb-2" role="alert">{{ couponError }}</div>

            <!-- Thẻ mã đã áp dụng -->
            <div v-if="appliedCoupon" class="flex items-center gap-2 p-2.5 mb-2 bg-store-primary-soft border border-store-primary-line rounded-lg">
              <Ticket :size="17" class="shrink-0" aria-hidden="true" />
              <div class="min-w-0 text-xs">
                <span class="font-bold text-[#0E0E0E] tracking-wide uppercase">{{ appliedCoupon.code }}</span>
                <span class="text-[#525252] ml-1.5">{{ appliedCoupon.name || couponValueLabel(appliedCoupon) }}</span>
              </div>
              <button type="button" @click="removeCoupon" aria-label="Bỏ mã giảm giá" class="ml-auto text-[#625853] hover:text-store-primary-hover cursor-pointer p-1.5 border-none bg-transparent"><X :size="16" aria-hidden="true" /></button>
            </div>

            <!-- Gợi ý mã có sẵn -->
            <div v-if="dbCoupons.length > 0 && !appliedCoupon" class="mb-2">
              <div class="text-[11px] font-semibold text-[#625853] mb-1.5">Mã ưu đãi có sẵn</div>
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="c in dbCoupons.slice(0, 4)"
                  :key="c.id"
                  type="button"
                  @click="selectCoupon(c)"
                  class="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1.5 rounded-md border border-dashed border-store-primary-line text-store-primary-hover hover:border-store-primary-hover transition-colors cursor-pointer bg-store-primary-soft"
                  :title="c.name"
                >
                  <Ticket :size="14" aria-hidden="true" />
                  <span>{{ c.code }} · {{ couponValueLabel(c) }}</span>
                </button>
              </div>
            </div>
          </div>

          <!-- Bảng tính tiền chi tiết -->
          <div class="space-y-2.5 pb-4 border-t border-[#E5E5E5] pt-4">
            <div class="flex items-center justify-between text-sm">
              <span class="text-[#737373]">Tạm tính</span>
              <span class="font-semibold text-[#0E0E0E]">{{ formatCurrency(cartSubtotal) }}</span>
            </div>
            <div class="flex items-center justify-between text-sm">
              <span class="text-[#737373]">Phí giao hàng</span>
              <span class="font-semibold text-[#0E0E0E]">
                {{ !selectedAddress ? 'Chờ địa chỉ' : shippingLoading ? 'Đang tính…' : shippingFee ? formatCurrency(shippingFee) : 'Miễn phí' }}
              </span>
            </div>
            <div v-if="appliedCoupon" class="flex items-center justify-between text-sm text-[#0E0E0E] font-medium">
              <span>Giảm giá ({{ appliedCoupon.code }})</span>
              <span>-{{ formatCurrency(discountAmount) }}</span>
            </div>
          </div>

          <!-- Dòng Tổng thanh toán lớn -->
          <div class="checkout-total">
            <span>Tổng thanh toán</span>
            <strong>{{ formatCurrency(total) }}</strong>
          </div>
          <button type="button" class="checkout-submit btn-sg" :disabled="placing || shippingLoading || addressesLoading" @click="placeOrder">
            {{ placing ? 'Đang đặt hàng…' : 'Đặt hàng' }}
          </button>
      </aside>
    </div>

    <!-- ── Modal Thêm địa chỉ mới vào sổ ── -->
    <transition name="suc">
      <div v-if="addrModal.open" class="modal-overlay" @click.self="addrModal.open = false">
        <div v-dialog-focus="() => { if (!addressSaving) addrModal.open = false }" class="modal-box" role="dialog" aria-modal="true" aria-label="Thêm địa chỉ nhận hàng">
          <div class="flex justify-between items-center mb-4">
            <h3 style="font-family:'Barlow Condensed',sans-serif" class="text-xl font-semibold text-[#0E0E0E] m-0">Thêm địa chỉ mới</h3>
            <button class="btn-close-modal" @click="addrModal.open = false">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
            </button>
          </div>

          <div class="grid grid-cols-12 gap-3">
            <div class="col-span-12 md:col-span-6">
              <label class="block text-xs font-semibold text-[#737373] mb-1.5">Tên người nhận <span class="text-red-500">*</span></label>
              <input v-model="addrModal.recipient" class="w-full border border-[#D9D9D9] rounded-lg px-3.5 py-2.5 text-sm outline-none focus:border-[#0E0E0E] transition-colors bg-white" placeholder="Ví dụ: Nguyễn Văn A">
            </div>
            <div class="col-span-12 md:col-span-6">
              <label class="block text-xs font-semibold text-[#737373] mb-1.5">Số điện thoại <span class="text-red-500">*</span></label>
              <input
                v-model="addrModal.phone"
                class="w-full border border-[#D9D9D9] rounded-lg px-3.5 py-2.5 text-sm outline-none focus:border-[#0E0E0E] transition-colors bg-white"
                maxlength="10"
                placeholder="Ví dụ: 0901234567"
                @input="addrModal.phone = addrModal.phone.replace(/[^0-9]/g, '')"
              >
            </div>

            <!-- Tỉnh / Thành phố -->
            <div class="col-span-12 md:col-span-6 relative">
              <label class="block text-xs font-semibold text-[#737373] mb-1.5">Tỉnh / Thành phố <span class="text-red-500">*</span></label>
              <div class="search-input-wrapper">
                <input
                  type="text"
                  v-model="searchProvince"
                  class="w-full border border-[#D9D9D9] rounded-lg px-3.5 py-2.5 pr-8 text-sm outline-none focus:border-[#0E0E0E] transition-colors bg-white"
                  placeholder="Nhập để tìm Tỉnh/TP..."
                  @focus="showProvinceDropdown = true"
                  @blur="showProvinceDropdown = false"
                  @input="showProvinceDropdown = true; addrModal.provinceId = ''"
                />
                <svg class="select-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
              </div>
              <ul v-if="showProvinceDropdown" class="dropdown-search-list">
                <li v-for="p in filteredProvinces" :key="p.code" :class="{ selected: String(addrModal.provinceId) === String(p.code) }" @mousedown.prevent="selectProvince(p)">{{ p.name }}</li>
                <li v-if="filteredProvinces.length === 0" class="no-result">❌ Không tìm thấy tỉnh/thành</li>
              </ul>
            </div>

            <!-- Phường / Xã -->
            <div class="col-span-12 md:col-span-6 relative">
              <label class="block text-xs font-semibold text-[#737373] mb-1.5">Phường / Xã <span class="text-red-500">*</span></label>
              <div class="search-input-wrapper">
                <input
                  type="text"
                  v-model="searchCommune"
                  class="w-full border border-[#D9D9D9] rounded-lg px-3.5 py-2.5 pr-8 text-sm outline-none focus:border-[#0E0E0E] transition-colors bg-white"
                  :disabled="!addrModal.provinceId || loadingCommunes"
                  :placeholder="loadingCommunes ? 'Đang tải...' : 'Nhập để tìm Phường/Xã...'"
                  @focus="showCommuneDropdown = true"
                  @blur="showCommuneDropdown = false"
                  @input="showCommuneDropdown = true; addrModal.communeId = ''"
                />
                <svg class="select-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
              </div>
              <ul v-if="showCommuneDropdown && addrModal.provinceId" class="dropdown-search-list">
                <li v-for="w in filteredCommunes" :key="w.code" :class="{ selected: String(addrModal.communeId) === String(w.code) }" @mousedown.prevent="selectCommune(w)">{{ w.name }}</li>
                <li v-if="filteredCommunes.length === 0 && !loadingCommunes" class="no-result">❌ Không tìm thấy phường/xã</li>
              </ul>
            </div>

            <!-- Số nhà, tên đường -->
            <div class="col-span-12">
              <label class="block text-xs font-semibold text-[#737373] mb-1.5">Số nhà, ngõ, tên đường <span class="text-red-500">*</span></label>
              <input v-model="addrModal.line" class="w-full border border-[#D9D9D9] rounded-lg px-3.5 py-2.5 text-sm outline-none focus:border-[#0E0E0E] transition-colors bg-white" placeholder="Ví dụ: Số 123 Đường Cầu Giấy">
            </div>

            <div class="col-span-12 mt-1">
              <label class="flex items-center gap-2 cursor-pointer select-none">
                <input type="checkbox" v-model="addrModal.isDefault" class="w-4 h-4 accent-[#0E0E0E] cursor-pointer">
                <span class="text-xs font-semibold text-[#0E0E0E]">Lưu làm địa chỉ nhận hàng mặc định</span>
              </label>
            </div>
          </div>

          <div class="flex gap-2 mt-6 justify-end">
            <button class="px-5 py-2.5 text-sm font-semibold border border-[#D9D9D9] rounded-lg text-[#737373] hover:text-[#0E0E0E] hover:border-[#0E0E0E] transition-colors cursor-pointer bg-white" @click="addrModal.open = false">Hủy bỏ</button>
            <button class="px-6 py-2.5 text-sm font-semibold bg-store-primary text-white rounded-lg hover:bg-store-primary-hover transition-colors cursor-pointer disabled:opacity-50 border-none" :disabled="addressSaving" @click="saveNewAddress">
              {{ addressSaving ? 'Đang lưu…' : 'Lưu & Chọn' }}
            </button>
          </div>
        </div>
      </div>
    </transition>

  </div>
</template>

<style scoped>
.checkout-page { padding: clamp(18px, 3vw, 36px) 16px 44px; }
.checkout-grid { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, .8fr); max-width: 1030px; gap: 18px; align-items: start; margin-inline: auto; }
.checkout-card { min-width: 0; padding: 22px; border: 1px solid var(--sg-line); border-radius: var(--sg-r-lg); background: #fff; }
.checkout-title { margin: 0 0 17px; font-family: var(--sg-body); font-size: 25px; font-weight: 700; letter-spacing: -.025em; }
.checkout-section-title { font-family: var(--sg-body); font-size: 16px; font-weight: 650; }
.checkout-empty-address { padding: 10px 0 16px; color: var(--sg-muted); font-size: 13px; }
.checkout-map { margin: 0 0 18px; }
.checkout-map figcaption { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 6px 12px; margin-bottom: 8px; font-size: 13px; }
.checkout-map figcaption :is(span, a) { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; }
.checkout-map a { color: var(--sg-primary); font-size: 12px; text-decoration: none; }
.checkout-map a:hover { text-decoration: underline; }
.checkout-map-preview { position: relative; height: clamp(192px, 24vw, 248px); border: 1px solid var(--sg-line); border-radius: var(--sg-r); overflow: hidden; background: var(--sg-soft); }
.checkout-map-preview > p { position: absolute; inset: 0; display: grid; place-items: center; color: var(--sg-muted); font-size: 13px; pointer-events: none; }
.checkout-map-preview iframe { display: block; width: 100%; height: 100%; border: 0; }
.checkout-delivery { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 17px; padding: 10px 12px; border: 1px solid var(--sg-line); border-radius: var(--sg-r); background: var(--sg-soft); font-size: 13px; }
.checkout-delivery p { margin-top: 2px; font-size: 12px; color: var(--sg-muted); }
.checkout-delivery > span { flex-shrink: 0; font-weight: 600; }
.checkout-payments { display: grid; gap: 7px; margin-top: 8px; }
.checkout-payment-option { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border: 1px solid var(--sg-line); border-radius: var(--sg-r); cursor: pointer; font-size: 13px; }
.checkout-payment-option:has(input:checked) { background: var(--sg-primary-soft); border-color: var(--sg-primary); }
.checkout-payment-option input { accent-color: var(--sg-primary); }
.checkout-payment-option small { display: block; color: var(--sg-muted); line-height: 1.55; }
.checkout-items { max-height: 205px; overflow-y: auto; padding: 8px 7px 3px 0; }
.checkout-total { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding-block: 12px; border-top: 1px solid var(--sg-line); font-size: 14px; font-weight: 600; }
.checkout-total strong { font-size: 22px; color: var(--sg-primary); white-space: nowrap; }
.checkout-submit { width: 100%; justify-content: center; }
.checkout-submit:disabled { cursor: wait; opacity: .65; }
@media (max-width: 760px) {
  .checkout-grid { grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .checkout-card { padding: 16px; }
}
.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 3000;
  background: rgba(10, 20, 45, 0.55);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 18px;
}
.modal-box {
  max-width: 600px;
  max-height: calc(100dvh - 36px);
  overflow-y: auto;
  width: 100%;
  padding: 28px;
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04);
}
.btn-close-modal {
  border: 0;
  background: transparent;
  color: #6b7280;
  cursor: pointer;
  padding: 4px;
}
.btn-close-modal:hover {
  color: #0E0E0E;
}
.search-input-wrapper {
  position: relative;
  display: flex;
  align-items: center;
}
.search-input-wrapper input {
  width: 100%;
}
.select-arrow {
  position: absolute;
  right: 12px;
  pointer-events: none;
  color: #888;
}
.dropdown-search-list {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  max-height: 220px;
  overflow-y: auto;
  background: #ffffff;
  border: 1px solid #d1d5db;
  border-radius: 8px;
  box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.15);
  z-index: 9999;
  list-style: none;
  padding: 4px 0;
  margin: 0;
}
.dropdown-search-list li {
  padding: 8px 14px;
  font-size: 0.88rem;
  color: #1a1a1a;
  cursor: pointer;
  transition: background 0.15s ease;
}
.dropdown-search-list li:hover {
  background: #f1f5f9;
  font-weight: 600;
}
.dropdown-search-list li.selected {
  background: #0E0E0E;
  color: #ffffff;
  font-weight: 700;
}
.dropdown-search-list .no-result {
  color: #94a3b8;
  font-size: 0.82rem;
  text-align: center;
  padding: 12px;
  cursor: default;
}
.suc-enter-active, .suc-leave-active {
  transition: opacity 0.3s ease;
}
.suc-enter-from, .suc-leave-to {
  opacity: 0;
}
</style>
