<!-- Mục đích: Trang đơn hàng của tôi: xem tiến độ, hủy đơn, đổi địa chỉ và liên hệ hỗ trợ. -->
<script setup>
import StoreIllustration from '../components/StoreIllustration.vue'
import { computed, onMounted, onUnmounted, ref, reactive, nextTick, watch } from 'vue'
import { useRouter } from 'vue-router'
import { vDialogFocus } from '../directives/dialogFocus'
import { normalizeCatalogText } from '../utils/catalogSearch'
import {
  ordersByCurrentUser, ORDER_STATUS, ORDER_STATUS_LIST,
  loadOrders, cancelOrder, runAutoCancel, formatCurrency, orderState, saveOrders, mapStatusToKey,
  getCustomerOrderDisplayStatus, getDeliveryIssueType, getCustomerOrderStatusLabel, getCustomerOrderCode
} from '../stores/orderStore'
import { notify } from '../stores/uiStore'
import { api } from "../services/apiClient"
import { addressBookApi, formatAddress, vietnamAddressApi } from '../services/addressService'
import { refundMethodsLabel, refundStatusLabel } from '../services/afterSales'
import OrderStatusIcon from '../components/OrderStatusIcon.vue'
import AfterSalesPanel from '../components/AfterSalesPanel.vue'

const router = useRouter()
const search = ref('')
const statusFilter = ref('ALL')
const expanded = ref(null)
const isLoading = ref(true)
const customerStatuses = ORDER_STATUS_LIST.filter(status => !['RECEIVED', 'COMPLETED'].includes(status.key))

const standalone = computed(() => router.currentRoute.value.name === 'orders')
const trackedOrder = computed(() => {
  const reference = router.currentRoute?.value?.query?.orderId
  return typeof reference === 'string' && ordersByCurrentUser.value.find(order => String(order.serverId) === reference)?.id
})
watch(trackedOrder, id => {
  if (!id) {
    expanded.value = null
    return
  }
  clearFilters()
  expanded.value = id
}, { immediate: true })

const statusMeta = {
  PENDING: { color: 'amber', icon: 'pending' },
  CONFIRMED: { color: 'blue', icon: 'confirmed' },
  SHIPPING: { color: 'cyan', icon: 'shipping' },
  DELIVERY_FAILED: { color: 'red', icon: 'failed' },
  WAREHOUSE_RETURN: { color: 'amber', icon: 'warehouse' },
  DELIVERED: { color: 'green', icon: 'delivered' },
  RECEIVED: { color: 'green', icon: 'delivered' },
  COMPLETED: { color: 'green', icon: 'delivered' },
  CANCELLED: { color: 'red', icon: 'cancelled' },
  RETURNED: { color: 'gray', icon: 'returned' },
}

// Luồng trạng thái chuẩn để vẽ thanh tiến trình (stepper)
// Thanh tiến trình kết thúc ở mốc giao hàng thành công; không vẽ thêm
// một icon "Hoàn thành" không có thao tác tương ứng.
const FLOW = ['PENDING', 'CONFIRMED', 'SHIPPING', 'DELIVERED']
const stepIndex = (s) => {
  if (s === 'RECEIVED' || s === 'COMPLETED') return FLOW.indexOf('DELIVERED')
  return FLOW.indexOf(s)
}

const itemName = item => item.product_name || item.product?.product_name || 'Sản phẩm'
const itemDescription = item => {
  const size = typeof item.size === 'object' ? item.size?.size_name : item.size
  const color = typeof item.color === 'object' ? item.color?.color_label : item.color
  return [color, size && (/^\d/.test(size) ? 'Cỡ ' + size : size), item.attributes?.material_name, 'Số lượng ' + item.quantity]
    .filter(Boolean).join(' · ')
}
function refundLabel(order) {
  if (order.refundedAmount >= order.total) return 'Đã hoàn tiền toàn bộ'
  if (order.returnCount && order.refundedAmount >= order.total - (order.netShippingFee ?? order.shippingFee ?? 0)) {
    return 'Đã hoàn toàn bộ tiền hàng'
  }
  return 'Đã hoàn tiền một phần'
}
const canEdit = order => ['PENDING', 'CONFIRMED'].includes(order.status)
const hasFilters = computed(() => !!search.value.trim() || statusFilter.value !== 'ALL')
function clearFilters() {
  search.value = ''
  statusFilter.value = 'ALL'
}

const searchTerm = computed(() => normalizeCatalogText(search.value).replace(/^#\s*/, ''))
const matchesName = item => normalizeCatalogText(itemName(item)).includes(searchTerm.value)
function visibleItems(order) {
  const items = order.items || []
  if (expanded.value === order.id || items.length < 2) return items
  const match = searchTerm.value && items.find(matchesName)
  return [match || items[0]]
}

const filtered = computed(() => {
  let list = ordersByCurrentUser.value.map((order) => {
    const status = getCustomerOrderDisplayStatus(order)
    return status === order.status ? order : { ...order, status }
  })
  if (statusFilter.value !== 'ALL') list = list.filter((o) => statusFilter.value === 'RETURNED' ? (o.returnCount > 0 || o.status === 'RETURNED') : o.status === statusFilter.value)
  const q = searchTerm.value
  if (q) {
    list = list.filter((o) =>
      o.items?.some(matchesName) ||
      String(o.id).toLowerCase().includes(q) || getCustomerOrderCode(o).toLowerCase().includes(q)
    )
  }
  return list.sort((a, b) => Number(b.id === trackedOrder.value) - Number(a.id === trackedOrder.value) || new Date(b.createdAt) - new Date(a.createdAt))
})

async function toggle(id, event) {
  const card = event.currentTarget.closest('.order-card')
  expanded.value = expanded.value === id ? null : id
  if (!expanded.value) return
  await nextTick()
  // Chỉ cuộn khi khách tự mở một đơn đang nằm ngoài vùng nhìn thấy.
  const { top, bottom } = card.getBoundingClientRect()
  const offset = parseFloat(getComputedStyle(card).scrollMarginTop)
  if (top < offset || bottom > window.innerHeight) {
    card.scrollIntoView({ behavior: 'instant', block: 'start' })
  }
}

const cancelModal = reactive({ open: false, orderId: null, reason: '', serverId: null, submitting: false, error: '' })

const handleCancel = (order) => {
  if (cancelModal.submitting) return
  cancelModal.orderId = order.id
  cancelModal.serverId = order.serverId
  cancelModal.reason = ''
  cancelModal.error = ''
  cancelModal.open = true
}

const closeCancelModal = () => {
  if (cancelModal.submitting) return
  cancelModal.open = false
}

const submitCancel = async () => {
  if (!cancelModal.open || cancelModal.submitting) return
  cancelModal.submitting = true
  cancelModal.error = ''
  const orderId = cancelModal.orderId
  const reason = cancelModal.reason.trim() || 'Khách hàng hủy đơn.'
  try {
    let response
    if (cancelModal.serverId) {
      response = await api.put(`/orders/${cancelModal.serverId}/status`, { status: 'Đã hủy', reason })
    }
    cancelOrder(orderId, reason, response?.payment_status)
    cancelModal.submitting = false
    closeCancelModal()
    const order = orderState.orders.find(o => o.id === orderId)
    notify({ type: 'success', title: 'Đã hủy đơn', message: `Đơn ${getCustomerOrderCode(order) || orderId} đã được hủy.` })
  } catch (error) {
    cancelModal.error = error.message || 'Không thể hủy đơn ở trạng thái hiện tại.'
    notify({ type: 'error', message: cancelModal.error })
    if ([400, 403, 409].includes(error.status)) await loadOrders()
  } finally {
    cancelModal.submitting = false
  }
}

const isBankTransfer = (o) => {
  if (o.paymentMethod?.code === 'BANK' || o.paymentMethod?.code === 'MOMO') return true
  if (typeof o.paymentMethod === 'string' && (o.paymentMethod.toLowerCase().includes('chuyển khoản') || o.paymentMethod.toLowerCase().includes('momo') || o.paymentMethod.toLowerCase().includes('bank'))) return true
  if (o.paymentMethod?.name && (o.paymentMethod.name.toLowerCase().includes('chuyển khoản') || o.paymentMethod.name.toLowerCase().includes('momo') || o.paymentMethod.name.toLowerCase().includes('bank'))) return true
  return false
}

const isLostDelivery = (o) => {
  if (!o) return false
  return getDeliveryIssueType(o) === 'LOST'
}

const isAccidentDelivery = (o) => getDeliveryIssueType(o) === 'ACCIDENT'
const isRefusedDelivery = (o) => getDeliveryIssueType(o) === 'REFUSED'
const isUnreachableDelivery = (o) => getDeliveryIssueType(o) === 'UNREACHABLE'

const historyStatusKeys = (o) => (o?.history || []).map((h) => mapStatusToKey(h.status))
const hasDeliveryIssue = (o) => {
  if (!o) return false
  const keys = historyStatusKeys(o)
  return ['DELIVERY_FAILED', 'WAREHOUSE_RETURN'].includes(o.status)
    || keys.includes('DELIVERY_FAILED')
    || keys.includes('WAREHOUSE_RETURN')
}

const isDeliveryResolved = (o) => ['DELIVERED', 'RECEIVED', 'COMPLETED'].includes(o?.status)

const deliveryIssueMessage = (o) => {
  if (!o) return ''
  if (isLostDelivery(o)) {
    return isBankTransfer(o)
      ? 'Hàng bị thất lạc. Đơn đã hủy; vui lòng liên hệ shop để được hoàn tiền.'
      : 'Hàng bị thất lạc trong quá trình vận chuyển. Đơn đã hủy.'
  }
  if (o.status === 'WAREHOUSE_RETURN') {
    if (isRefusedDelivery(o)) return 'Đơn chưa được nhận do hàng có vấn đề. Cửa hàng đang kiểm nhận kiện hàng và xử lý hoàn kho; nếu đã thanh toán, khoản hoàn sẽ được đối soát riêng.'
    return isAccidentDelivery(o)
      ? 'Đơn gặp sự cố vận chuyển. Cửa hàng đang kiểm tra kiện hàng và hướng xử lý.'
      : 'Chưa liên hệ được người nhận. Cửa hàng đang kiểm tra và xử lý kiện hàng.'
  }
  if (hasDeliveryIssue(o) && o.status === 'SHIPPING') return 'Shop đang giao lại đơn hàng. Vui lòng để ý điện thoại.'
  if (hasDeliveryIssue(o) && ['DELIVERED', 'RECEIVED', 'COMPLETED'].includes(o.status)) return 'Đơn hàng đã được giao lại thành công.'
  if (o.status === 'DELIVERY_FAILED') return 'Giao hàng chưa thành công. Shop đang xử lý.'
  return ''
}

const deliveryIssueSteps = (o) => {
  if (!o || !hasDeliveryIssue(o)) return []
  const historyKeys = historyStatusKeys(o)
  const failed = o.status === 'DELIVERY_FAILED'
    || historyKeys.includes('DELIVERY_FAILED')
    || ['DELIVERY_FAILED', 'RETURNED_TO_WAREHOUSE', 'DELIVERY_ACCIDENT'].includes(String(o.stockIssueStatus || '').toUpperCase())
  const returned = o.status === 'WAREHOUSE_RETURN' || historyKeys.includes('WAREHOUSE_RETURN')
  const steps = [{ label: 'Đang giao hàng', icon: 'shipping', tone: 'cyan' }]
  if (failed) steps.push({
    label: isRefusedDelivery(o) ? 'Từ chối nhận hàng' : (isAccidentDelivery(o) ? 'Sự cố vận chuyển' : (isUnreachableDelivery(o) ? 'Chưa liên hệ được' : 'Giao hàng thất bại')),
    icon: 'failed',
    tone: 'red'
  })
  if (returned) steps.push({ label: 'Đã về kho', icon: 'warehouse', tone: 'amber' })
  if (returned && o.status === 'SHIPPING') steps.push({ label: 'Đang giao lại', icon: 'shipping', tone: 'blue' })
  if (isDeliveryResolved(o)) steps.push({ label: 'Đã giao thành công', icon: 'delivered', tone: 'green' })
  steps.at(-1).current = true
  return steps
}

const fmtDate = (d) => d ? new Date(d).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'

/* ---- Logic Đổi Địa Chỉ Nhận Hàng ---- */
const savedAddresses = ref([])
const changeAddrModal = reactive({
  open: false,
  order: null,
  selectedAddrId: null,
  updating: false,
  showAddNew: false,
  newRecipient: '',
  newPhone: '',
  newProvince: '',
  newWard: '',
  newLine: '',
  newIsDefault: false,
  adding: false,
})

const savingAddress = computed(() => changeAddrModal.adding || changeAddrModal.updating)
function closeAddressModal() {
  if (!savingAddress.value) changeAddrModal.open = false
}

const selectedAddressIsCurrent = computed(() => {
  const orderAddressId = Number(changeAddrModal.order?.addressId)
  const selectedId = Number(changeAddrModal.selectedAddrId)
  return Number.isInteger(orderAddressId) && orderAddressId > 0 && orderAddressId === selectedId
})

const isValidPhone = (phone) => {
  const value = String(phone || '').trim()
  return /^0(?:3|5|7|8|9)[0-9]{8}$/.test(value) && !/(\d)\1{5,}/.test(value)
}

const loadSavedAddresses = async () => {
  try {
    savedAddresses.value = await addressBookApi.list()
    return true
  } catch (error) {
    savedAddresses.value = []
    notify({ type: 'error', message: error.message || 'Không tải được sổ địa chỉ.' })
    return false
  }
}

const openChangeAddress = async (order) => {
  if (order.addressChanged) {
    notify({
      type: 'warning',
      title: 'Đã hết lượt đổi địa chỉ',
      message: 'Mỗi đơn hàng chỉ được đổi địa chỉ nhận hàng một lần.'
    })
    return
  }
  if (['SHIPPING', 'DELIVERY_FAILED', 'WAREHOUSE_RETURN', 'DELIVERED', 'RECEIVED', 'COMPLETED', 'CANCELLED', 'RETURNED'].includes(order.status)) {
    notify({
      type: 'warning',
      title: 'Không thể thay đổi',
      message: 'Đơn hàng đang giao hoặc đã kết thúc nên không thể đổi địa chỉ nhận hàng.'
    })
    return
  }

  if (!await loadSavedAddresses() || !mounted) return
  if (!provinces.value.length) fetchProvinces()
  changeAddrModal.order = order
  changeAddrModal.showAddNew = false
  changeAddrModal.newRecipient = ''
  changeAddrModal.newPhone = ''
  changeAddrModal.newProvince = ''
  changeAddrModal.newWard = ''
  changeAddrModal.newLine = ''
  changeAddrModal.newIsDefault = false

  if (savedAddresses.value.length > 0) {
    const current = savedAddresses.value.find(a => Number(a.id) === Number(order.addressId))
    const matchingSnapshot = savedAddresses.value.find(a => formatAddress(a) === order.shippingAddress)
    const selected = current || matchingSnapshot || savedAddresses.value.find(a => a.isDefault) || savedAddresses.value[0]
    changeAddrModal.selectedAddrId = selected.id
  } else {
    changeAddrModal.selectedAddrId = null
    changeAddrModal.showAddNew = true
  }

  changeAddrModal.open = true
}

const provinces = ref([])
const wards = ref([])

const fetchProvinces = async () => {
  try {
    provinces.value = await vietnamAddressApi.provinces()
  } catch (error) {
    provinces.value = []
    notify({ type: 'error', message: error.message || 'Không tải được danh sách Tỉnh/Thành.' })
  }
}

const onProvinceChange = async () => {
  changeAddrModal.newWard = ''
  wards.value = []
  const target = provinces.value.find(p => p.name === changeAddrModal.newProvince)
  if (target) {
    const requestedProvince = changeAddrModal.newProvince
    try {
      const rows = await vietnamAddressApi.wards(target.code)
      if (changeAddrModal.newProvince === requestedProvince) wards.value = rows
    } catch (error) {
      if (changeAddrModal.newProvince === requestedProvince) wards.value = []
      notify({ type: 'error', message: error.message || 'Không tải được danh sách Phường/Xã.' })
    }
  }
}

const saveNewAddrQuick = async () => {
  const m = changeAddrModal
  if (savingAddress.value) return
  if (!m.newRecipient.trim() || !m.newPhone.trim() || !m.newProvince || !m.newWard || !m.newLine.trim()) {
    notify({ type: 'error', message: 'Vui lòng điền đủ thông tin địa chỉ mới.' })
    return
  }
  if (!isValidPhone(m.newPhone)) {
    notify({ type: 'error', message: 'Số điện thoại nhận hàng không hợp lệ.' })
    return
  }

  m.adding = true
  try {
    const newAddress = await addressBookApi.create({
      recipient: m.newRecipient.trim(),
      phone: m.newPhone.trim(),
      province: m.newProvince,
      ward: m.newWard,
      line: m.newLine.trim(),
      isDefault: m.newIsDefault,
    })
    const others = savedAddresses.value
      .filter(address => address.id !== newAddress.id)
      .map(address => newAddress.isDefault ? { ...address, isDefault: false } : address)
    savedAddresses.value = [newAddress, ...others].sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
    changeAddrModal.selectedAddrId = newAddress.id
    changeAddrModal.showAddNew = false
    notify({ type: 'success', message: 'Đã thêm địa chỉ vào sổ và chọn cho đơn này.' })
  } catch (error) {
    notify({ type: 'error', message: error.message || 'Không thể thêm địa chỉ.' })
  } finally {
    m.adding = false
  }
}

const confirmUpdateAddress = async () => {
  if (savingAddress.value) return
  const liveOrder = orderState.orders.find(o => o.id === changeAddrModal.order?.id)
  if (changeAddrModal.order?.addressChanged || liveOrder?.addressChanged) {
    notify({ type: 'warning', title: 'Đã hết lượt đổi địa chỉ', message: 'Mỗi đơn hàng chỉ được đổi địa chỉ nhận hàng một lần.' })
    changeAddrModal.open = false
    return
  }
  const targetAddr = savedAddresses.value.find(a => a.id === changeAddrModal.selectedAddrId)
  if (!targetAddr) {
    notify({ type: 'error', message: 'Vui lòng chọn một địa chỉ từ sổ địa chỉ.' })
    return
  }
  if (selectedAddressIsCurrent.value) {
    notify({ type: 'info', message: 'Đây đã là địa chỉ nhận hàng hiện tại của đơn.' })
    return
  }

  changeAddrModal.updating = true
  const orderId = changeAddrModal.order.id
  const serverId = changeAddrModal.order.serverId
  const newFullAddr = formatAddress(targetAddr)

  try {
    let updatedShippingAddress = newFullAddr
    let addressWasChanged = true
    if (serverId) {
      const updated = await api.put(`/orders/${serverId}/address`, { addressId: targetAddr.id })
      updatedShippingAddress = updated?.shippingAddress || updatedShippingAddress
      addressWasChanged = updated?.unchanged !== true
    }

    const localOrder = orderState.orders.find(o => o.id === orderId)
    if (localOrder) {
      localOrder.shippingAddress = updatedShippingAddress
      localOrder.addressId = targetAddr.id
      localOrder.addressChanged = addressWasChanged || Boolean(localOrder.addressChanged)
      localOrder.customer = {
        ...localOrder.customer,
        fullName: targetAddr.recipient,
        phone: targetAddr.phone,
        address: targetAddr.line,
        province: targetAddr.province
      }
      saveOrders()
    }

    notify({ type: 'success', title: 'Thành công', message: 'Đã đổi địa chỉ nhận đơn hàng thành công!' })
    changeAddrModal.open = false
  } catch (e) {
    if (e?.status === 409 && e?.data?.code === 'ADDRESS_CHANGE_LIMIT_REACHED') {
      const localOrder = orderState.orders.find(o => o.id === orderId)
      if (localOrder) {
        localOrder.addressChanged = true
        saveOrders()
      }
      changeAddrModal.open = false
      notify({ type: 'warning', title: 'Đã hết lượt đổi địa chỉ', message: 'Địa chỉ của đơn này đã được đổi một lần trước đó.' })
    } else {
      notify({ type: 'error', message: e.message || 'Không thể cập nhật địa chỉ lúc này. Vui lòng thử lại.' })
    }
  } finally {
    changeAddrModal.updating = false
  }
}

let mounted = false
let pollTimer = null
let lastHidden = 0

async function syncOrders() {
  await loadOrders()
  runAutoCancel()
}

function onVisibilityChange() {
  if (!document.hidden) {
    if (Date.now() - lastHidden > 4000) syncOrders()
  } else {
    lastHidden = Date.now()
  }
}

onMounted(async () => {
  mounted = true
  await loadOrders()
  if (!mounted) return
  runAutoCancel()
  isLoading.value = false
  pollTimer = setInterval(syncOrders, 6000)
  document.addEventListener('visibilitychange', onVisibilityChange)
})
onUnmounted(() => {
  mounted = false
  if (pollTimer) clearInterval(pollTimer)
  document.removeEventListener('visibilitychange', onVisibilityChange)
})
</script>

<template>
  <div class="orders-page" :class="{ standalone }">
    <div class="orders-container">
      <header class="op-toolbar">
        <div class="op-heading">
          <component :is="standalone ? 'h1' : 'h2'" class="op-title">Đơn hàng của tôi</component>
          <span v-if="!isLoading" aria-live="polite">{{ filtered.length }} đơn</span>
        </div>
        <div class="op-controls">
          <label class="op-search">
            <OrderStatusIcon name="search" :size="17" />
            <input v-model="search" type="search" aria-label="Tìm theo mã đơn hoặc tên sản phẩm"
              placeholder="Tìm mã đơn hoặc tên sản phẩm">
          </label>
          <label class="op-filter">
            <select v-model="statusFilter" aria-label="Lọc theo trạng thái đơn hàng">
              <option value="ALL">Tất cả trạng thái</option>
              <option v-for="s in customerStatuses" :key="s.key" :value="s.key">{{ s.label }}</option>
            </select>
            <OrderStatusIcon name="chevron" :size="16" />
          </label>
        </div>
      </header>

      <div v-if="isLoading" class="empty" role="status">
        <div class="sg-spinner"></div><span class="sr-only">Đang tải đơn hàng</span>
      </div>
      <div v-else-if="!filtered.length" class="empty">
        <template v-if="hasFilters">
          <p>Không tìm thấy đơn hàng phù hợp.</p>
          <button type="button" class="oc-link" @click="clearFilters">Xóa bộ lọc</button>
        </template>
        <template v-else>
          <StoreIllustration kind="bag" />
          <p>Bạn chưa có đơn hàng nào.</p>
          <router-link to="/products" class="btn-sg">Mua sắm ngay</router-link>
        </template>
      </div>

      <div v-else class="order-list">
        <article v-for="o in filtered" :key="o.id" class="order-card" :class="{ 'is-expanded': expanded === o.id }">
          <button type="button" class="oc-head" :aria-expanded="expanded === o.id" @click="toggle(o.id, $event)">
            <span class="oc-reference">
              <strong class="oc-id">#{{ getCustomerOrderCode(o) }}</strong>
              <span class="oc-date">{{ fmtDate(o.createdAt) }}</span>
            </span>
            <span class="stat-badge" :class="statusMeta[o.status]?.color">
              <OrderStatusIcon :name="statusMeta[o.status]?.icon" :size="15" />
              {{ getCustomerOrderStatusLabel(o) }}
            </span>
            <span class="oc-preview">
              <span class="oc-items">
                <span v-for="(it, i) in visibleItems(o)" :key="i" class="oc-line">
                  <img v-if="it.image_url || it.product?.image_url" class="oc-line-img"
                    :src="it.image_url || it.product?.image_url" alt="" loading="lazy">
                  <span class="oc-product">
                    <strong class="oc-line-name">{{ itemName(it) }}</strong>
                    <span class="oc-line-attr">{{ itemDescription(it) }}</span>
                    <span v-if="expanded === o.id && o.items.length > 1" class="oc-line-price">{{ formatCurrency(it.subtotal ?? it.unitPrice * it.quantity) }}</span>
                    <span v-if="expanded !== o.id && o.items.length > 1" class="oc-more">+ {{ o.items.length - 1 }} sản phẩm khác</span>
                    <span v-if="it.returnedQuantity" class="oc-returned-line">
                      Đã trả {{ it.returnedQuantity }}/{{ it.quantity }} · {{ it.refundedQuantity ? 'Đã hoàn tiền ' + it.refundedQuantity + ' sản phẩm' : 'Chờ hoàn tiền' }}
                    </span>
                  </span>
                </span>
                <span v-if="!o.items?.length" class="oc-line-attr">Chưa có thông tin sản phẩm</span>
              </span>
              <span class="oc-summary">
                <strong class="oc-total">{{ formatCurrency(o.total) }}</strong>
                <span class="oc-toggle">
                  {{ expanded === o.id ? 'Thu gọn' : 'Chi tiết' }}
                  <OrderStatusIcon name="chevron" :size="15" class="oc-caret" />
                </span>
              </span>
            </span>
          </button>

          <div v-if="expanded === o.id" class="oc-detail">
            <!-- Tiến độ giao hàng -->
            <div v-if="isLostDelivery(o)" class="oc-status-flat red lost-delivery-status">
              <OrderStatusIcon name="failed" :size="17" />
              <span><strong>Hàng bị thất lạc</strong><small>Đơn đã hủy</small></span>
            </div>
            <ol v-else-if="hasDeliveryIssue(o)" class="oc-steps" aria-label="Tiến độ xử lý giao hàng" role="list">
              <li v-for="st in deliveryIssueSteps(o)" :key="st.label" class="oc-step done" :class="[st.tone, { current: st.current }]" :aria-current="st.current ? 'step' : undefined">
                <span class="oc-step-dot"><OrderStatusIcon :name="st.icon" :size="15" /></span>
                <small>{{ st.label }}</small>
              </li>
            </ol>
            <ol v-else-if="!['CANCELLED','RETURNED'].includes(o.status)" class="oc-steps" aria-label="Tiến độ đơn hàng" role="list">
              <li v-for="(st, i) in FLOW" :key="st" class="oc-step"
                :class="[i === stepIndex(o.status) ? statusMeta[st]?.color : 'blue', { done: i <= stepIndex(o.status), current: i === stepIndex(o.status) }]"
                :aria-current="i === stepIndex(o.status) ? 'step' : undefined">
                <span class="oc-step-dot"><OrderStatusIcon :name="statusMeta[st]?.icon" :size="15" /></span>
                <small>{{ ORDER_STATUS[st] }}</small>
              </li>
            </ol>

            <div v-if="deliveryIssueMessage(o)" class="oc-delivery-note" :class="{ danger: isLostDelivery(o), success: isDeliveryResolved(o) }">
              <OrderStatusIcon :name="isLostDelivery(o) ? 'failed' : (isDeliveryResolved(o) ? 'delivered' : 'info')" :size="16" />
              <span>{{ deliveryIssueMessage(o) }}</span>
            </div>

            <!-- Lý do hủy đơn -->
            <div v-if="o.status === 'CANCELLED' && o.cancelReason && !isLostDelivery(o)" class="oc-cancel">
              <OrderStatusIcon name="info" :size="18" />
              <div><strong>Lý do hủy đơn</strong><p>{{ o.cancelReason }}</p></div>
            </div>
            <div class="oc-meta">
              <div class="oc-destination">
                <strong>Giao đến</strong>
                <span>{{ [o.customer?.fullName, o.customer?.phone].filter(Boolean).join(' · ') }}</span>
                <span>{{ o.shippingAddress || [o.customer?.address, o.customer?.province].filter(Boolean).join(', ') || 'Chưa có địa chỉ' }}</span>
                <span v-if="o.addressChanged" class="oc-changed">Đã đổi địa chỉ</span>
                <span v-if="o.shippingMethod?.name || typeof o.shippingMethod === 'string'" class="oc-method">
                  {{ o.shippingMethod?.name || o.shippingMethod }}<template v-if="o.shippingMethod?.eta"> · {{ o.shippingMethod.eta }}</template>
                </span>
              </div>
              <dl class="oc-breakdown">
                <div><dt>Thanh toán</dt><dd>{{ o.paymentMethod?.name || o.paymentMethod?.code || o.paymentMethod || '—' }}</dd></div>
                <div><dt>Tiền hàng</dt><dd>{{ formatCurrency(o.subtotal) }}</dd></div>
                <div v-if="o.discount > 0"><dt>Giảm giá</dt><dd>−{{ formatCurrency(o.discount) }}</dd></div>
                <div><dt>Phí giao hàng</dt><dd>{{ formatCurrency(o.shippingFee) }}</dd></div>
                <div class="oc-grand"><dt>Tổng tiền</dt><dd>{{ formatCurrency(o.total) }}</dd></div>
              </dl>
            </div>
            <section v-if="o.completedRefunds?.length" class="oc-refund-summary oc-refund-history" aria-label="Lịch sử hoàn tiền">
              <span v-for="refund in o.completedRefunds" :key="refund.id">
                <strong>{{ refundStatusLabel(refund.refund_method) }}</strong>
                {{ formatCurrency(refund.amount) }}
                <small v-if="refund.completed_at">{{ fmtDate(refund.completed_at) }}</small>
              </span>
            </section>
          </div>

          <div v-if="o.serverId && (o.returnCount || o.pendingRefundAmount || o.refundedAmount)" class="oc-after-sales">
            <AfterSalesPanel :order-id="o.serverId" :order-code="getCustomerOrderCode(o)" trigger-label="Chi tiết hàng trả & tiền hoàn" read-only @updated="loadOrders" />
            <span v-if="o.activeReturnCount > 0" class="stat-badge amber">Trả hàng đang được xử lý</span>
          </div>
          <div v-if="o.refundedAmount || o.pendingRefundAmount" class="oc-refund-summary">
            <span v-if="o.refundedAmount">
              <strong>{{ refundLabel(o) }}</strong>
              {{ formatCurrency(o.refundedAmount) }}
              <small v-if="o.completedRefunds?.length">{{ refundMethodsLabel(o.completedRefunds) }}</small>
            </span>
            <span v-if="o.returnCount && o.netShippingFee > 0 && o.refundedAmount + o.pendingRefundAmount < o.total">
              Phí vận chuyển không hoàn {{ formatCurrency(o.netShippingFee) }}
            </span>
            <span v-if="o.pendingRefundAmount"><strong>Chờ hoàn tiền</strong>{{ formatCurrency(o.pendingRefundAmount) }}</span>
          </div>
          <div v-if="expanded === o.id" class="oc-actions">
            <a href="https://zalo.me/0375990871" target="_blank" rel="noopener noreferrer" class="oc-link order-support-link">Hỗ trợ qua Zalo</a>
            <button v-if="canEdit(o) && !o.addressChanged" type="button" class="oc-link btn-change-addr" @click="openChangeAddress(o)">Đổi địa chỉ</button>
            <button v-if="canEdit(o)" type="button" class="oc-link btn-cancel-outline" @click="handleCancel(o)">Hủy đơn</button>
            <router-link v-if="o.status === 'CANCELLED'" class="oc-link" to="/products">Mua sắm tiếp</router-link>
          </div>
        </article>
      </div>
    </div>

    <!-- Modal Đổi Sổ Địa Chỉ Nhận Hàng -->
    <transition name="suc">
      <div v-if="changeAddrModal.open" class="modal-overlay" @click.self="closeAddressModal">
        <div v-dialog-focus="closeAddressModal" class="sg-card modal-box" role="dialog" aria-modal="true" aria-labelledby="address-title">
          <div class="flex justify-between items-center mb-3">
            <h5 id="address-title" class="font-bold mb-0">Đổi địa chỉ <small>#{{ getCustomerOrderCode(changeAddrModal.order) }}</small></h5>
            <button class="btn-close-modal" aria-label="Đóng đổi địa chỉ" @click="closeAddressModal" :disabled="savingAddress"><OrderStatusIcon name="close" :size="20" /></button>
          </div>

          <div v-if="!changeAddrModal.showAddNew">
            <p class="co-label mb-2">Chọn địa chỉ nhận hàng</p>
            <div class="flex flex-col gap-2 mb-3 max-h-addr">
              <label
                v-for="a in savedAddresses"
                :key="a.id"
                class="addr-radio-card"
                :class="{ active: changeAddrModal.selectedAddrId === a.id }"
              >
                <input type="radio" v-model="changeAddrModal.selectedAddrId" :value="a.id" name="order_addr_sel" :disabled="savingAddress">
                <div class="grow ml-2">
                  <div class="flex items-center gap-2">
                    <strong class="text-sm">{{ a.recipient }}</strong>
                    <span class="text-gray-500 text-sm">| {{ a.phone }}</span>
                    <span v-if="a.isDefault" class="sg-chip-default">Mặc định</span>
                  </div>
                  <div class="text-gray-600 smaller mt-1">
                    {{ formatAddress(a) }}
                  </div>
                </div>
              </label>
            </div>

            <div class="address-footer">
              <button class="btn-add-quick" :disabled="savingAddress" @click="changeAddrModal.showAddNew = true">
                <OrderStatusIcon name="plus" :size="16" />Thêm địa chỉ
              </button>
              <div class="flex gap-2">
                <button class="btn-sg-outline" @click="closeAddressModal" :disabled="savingAddress">Đóng</button>
                <button class="btn-sg" :disabled="changeAddrModal.updating || selectedAddressIsCurrent" @click="confirmUpdateAddress">
                  <span v-if="changeAddrModal.updating">Đang cập nhật...</span>
                  <span v-else-if="selectedAddressIsCurrent" class="order-action-label"><OrderStatusIcon name="check" :size="16" />Địa chỉ hiện tại</span>
                  <span v-else class="order-action-label"><OrderStatusIcon name="check" :size="16" />Xác nhận đổi</span>
                </button>
              </div>
            </div>
          </div>

          <!-- Form Thêm Địa Chỉ Mới Trực Tiếp -->
          <div v-else>
            <fieldset :disabled="savingAddress" class="grid grid-cols-12 gap-3">
              <div class="col-span-12 md:col-span-6">
                <label class="co-label">Người nhận <span class="text-red-600">*</span></label>
                <input v-model="changeAddrModal.newRecipient" class="sg-input w-full" placeholder="Tên người nhận">
              </div>
              <div class="col-span-12 md:col-span-6">
                <label class="co-label">Số điện thoại <span class="text-red-600">*</span></label>
                <input v-model="changeAddrModal.newPhone" class="sg-input w-full" placeholder="Số điện thoại">
              </div>

              <div class="col-span-12 md:col-span-6">
                <label class="co-label">Tỉnh / Thành phố <span class="text-red-600">*</span></label>
                <select v-model="changeAddrModal.newProvince" class="sg-input sg-select w-full" @change="onProvinceChange">
                  <option value="" disabled>-- Chọn Tỉnh/TP --</option>
                  <option v-for="p in provinces" :key="p.code" :value="p.name">{{ p.name }}</option>
                </select>
              </div>

              <div class="col-span-12 md:col-span-6">
                <label class="co-label">Phường / Xã <span class="text-red-600">*</span></label>
                <select v-model="changeAddrModal.newWard" class="sg-input sg-select w-full" :disabled="!changeAddrModal.newProvince">
                  <option value="" disabled>-- Chọn Phường/Xã --</option>
                  <option v-for="w in wards" :key="w.code" :value="w.name">{{ w.name }}</option>
                </select>
              </div>

              <div class="col-span-12">
                <label class="co-label">Số nhà, tên đường <span class="text-red-600">*</span></label>
                <input v-model="changeAddrModal.newLine" class="sg-input w-full" placeholder="Số 123 Đường Cầu Giấy...">
              </div>

              <div class="col-span-12">
                <label class="check-row">
                  <input type="checkbox" v-model="changeAddrModal.newIsDefault">
                  <span class="font-semibold text-sm">Đặt làm địa chỉ mặc định tài khoản</span>
                </label>
              </div>
            </fieldset>

            <div class="address-footer">
              <button class="btn-sg-outline" :disabled="savingAddress" @click="changeAddrModal.showAddNew = false">Quay lại</button>
              <button class="btn-sg" :disabled="changeAddrModal.adding" @click="saveNewAddrQuick">
                <OrderStatusIcon name="save" :size="16" />{{ changeAddrModal.adding ? 'Đang lưu…' : 'Lưu và chọn' }}
              </button>
            </div>
          </div>

        </div>
      </div>
    </transition>

    <!-- Cancel Order Modal -->
    <transition name="suc">
      <div v-if="cancelModal.open" class="modal-overlay" @click.self="closeCancelModal">
        <form v-dialog-focus="closeCancelModal" class="sg-card modal-box" role="dialog" aria-modal="true" aria-labelledby="cancel-title" aria-describedby="cancel-description" :aria-busy="cancelModal.submitting" @submit.prevent="submitCancel">
          <h5 id="cancel-title" class="font-bold mb-3">Lý do hủy đơn</h5>
          <p id="cancel-description" class="text-gray-600 mb-3">Vui lòng cho chúng tôi biết lý do bạn muốn hủy đơn hàng này (không bắt buộc).</p>
          <textarea v-model="cancelModal.reason" aria-label="Lý do hủy đơn" maxlength="500" :readonly="cancelModal.submitting" class="sg-input w-full" rows="3" placeholder="Nhập lý do hủy đơn..."></textarea>
          <p v-if="cancelModal.error" class="text-red-600 mt-2" role="alert">{{ cancelModal.error }}</p>
          <div class="flex gap-2 mt-4 justify-end">
            <button type="button" class="btn-sg-outline" :disabled="cancelModal.submitting" @click="closeCancelModal">Đóng</button>
            <button type="submit" class="btn-sg confirm-cancel" :disabled="cancelModal.submitting">{{ cancelModal.submitting ? 'Đang hủy…' : 'Xác nhận hủy' }}</button>
          </div>
        </form>
      </div>
    </transition>

  </div>
</template>

<style scoped>
.amber { --status-bg: #fff8e7; --status-border: #ead5a2; --status-ink: #854e13; }
.blue { --status-bg: var(--sg-primary-soft); --status-border: var(--sg-line); --status-ink: var(--sg-primary); }
.cyan { --status-bg: #eaf6f7; --status-border: #b7dce1; --status-ink: #17616f; }
.green { --status-bg: #eaf6ee; --status-border: #b8dfc5; --status-ink: #21643e; }
.red { --status-bg: #fff1f2; --status-border: #fecdd3; --status-ink: #a03346; }
.gray { --status-bg: var(--sg-soft); --status-border: var(--sg-line); --status-ink: var(--sg-muted); }
.orders-page.standalone { padding:24px 16px 64px; min-height:calc(100dvh - var(--sg-header-height)); }
.orders-container {
  --gutter:22px;
  max-width:960px;
  margin-inline:auto;
  border:1px solid var(--sg-line);
  border-radius:var(--sg-r-lg);
  background:white;
  color:var(--sg-ink);
  container-type:inline-size;
}
.op-toolbar, .op-heading, .op-controls, .op-search, .oc-reference, .stat-badge, .oc-line, .oc-toggle, .oc-actions, .oc-after-sales {
  display:flex; align-items:center;
}
.op-toolbar { padding:18px var(--gutter); gap:14px; justify-content:space-between; }
.op-heading { gap:12px; white-space:nowrap; }
.op-title { margin:0; font:700 22px/1.35 var(--sg-body); letter-spacing:-.025em; }
.op-heading span, .oc-date, .oc-line-attr, .oc-method { font-size:13px; color:var(--sg-muted); }
.op-controls { gap:10px; flex:1; max-width:482px; min-width:0; }
.op-search, .op-filter select {
  min-height:40px; border:1px solid var(--sg-line); border-radius:var(--sg-r);
  background:white; font-size:13px; cursor:pointer;
}
.op-search { flex:1; min-width:0; color:var(--sg-muted); padding-inline:12px; gap:9px; cursor:text; }
.op-search svg, .stat-badge svg { flex-shrink:0; }
.op-search input { width:100%; min-width:0; color:var(--sg-ink); border:0; background:transparent; padding:0; }
.op-search input:focus-visible, .op-filter select:focus-visible { outline:none; }
.op-search:focus-within, .op-filter select:focus { border-color:var(--sg-primary); box-shadow:0 0 0 2px var(--sg-primary-soft); }
.op-filter { position:relative; }
.op-filter select { width:100%; appearance:none; padding:0 33px 0 12px; font-weight:500; }
.op-filter svg { position:absolute; right:10px; top:50%; transform:translateY(-50%); pointer-events:none; }
.empty { display:grid; justify-items:center; padding:52px var(--gutter); gap:14px; color:var(--sg-muted); border-top:1px solid var(--sg-line); }
.order-card { border-top:1px solid var(--sg-line); scroll-margin-block:calc(var(--sg-header-height) + 12px) 12px; }
.oc-head {
  width:100%; display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center;
  gap:11px 12px; text-align:left; cursor:pointer; padding:16px var(--gutter);
}
.order-card:last-child:not(.is-expanded) .oc-head { border-radius:0 0 var(--sg-r-lg) var(--sg-r-lg); }
.oc-head:hover, .is-expanded .oc-head { background:#f8fafc; }
.order-card .oc-head:focus-visible { outline-offset:-3px; }
.oc-reference { flex-wrap:wrap; gap:2px 12px; }
.oc-id { font-size:14px; font-weight:600; overflow-wrap:anywhere; }
.oc-date { font-size:12px; }
.stat-badge {
  justify-self:end; gap:5px; padding:4px 8px; font-size:12px; font-weight:600;
  border-radius:5px; line-height:1.35; color:var(--status-ink); background:var(--status-bg);
}
.oc-preview { grid-column:1/-1; display:flex; align-items:center; gap:20px; }
.oc-items { flex:1; min-width:0; display:grid; gap:10px; }
.oc-line { gap:13px; }
.oc-line-img { width:60px; height:60px; border-radius:7px; object-fit:cover; background:var(--sg-soft); flex-shrink:0; }
.oc-product { display:grid; gap:4px; min-width:0; overflow-wrap:anywhere; }
.oc-line-name { font-size:15px; line-height:1.4; font-weight:600; }
.oc-more, .oc-returned-line { font-size:12px; color:var(--sg-primary); }
.oc-line-price { font-size:13px; font-weight:550; }
.oc-summary { display:grid; justify-items:end; gap:4px; }
.oc-total, .oc-grand dd { font-size:17px; font-weight:700; font-variant-numeric:tabular-nums; }
.oc-toggle { gap:4px; color:var(--sg-primary); font-size:13px; font-weight:550; }
.oc-head:hover .oc-toggle { text-decoration:underline; text-underline-offset:3px; }
.is-expanded .oc-caret { transform:rotate(180deg); }
.oc-detail { padding:0 var(--gutter); font-size:13px; }
.oc-meta { display:grid; grid-template-columns:minmax(0,1fr) minmax(240px,42%); gap:25px; padding:16px 0; overflow-wrap:anywhere; }
.oc-destination, .oc-breakdown { display:grid; gap:5px; align-content:start; line-height:1.55; }
.oc-destination strong { font-size:14px; font-weight:600; }
.oc-changed { color:var(--sg-primary); }
.oc-breakdown div { display:flex; align-items:baseline; justify-content:space-between; gap:12px; }
.oc-breakdown dt { color:var(--sg-muted); flex-shrink:0; }
.oc-breakdown dd { text-align:right; font-variant-numeric:tabular-nums; }
.oc-grand { border-top:1px solid var(--sg-line); padding-top:6px; margin-top:2px; }
.oc-grand dt { font-weight:600; color:var(--sg-ink); }
.oc-actions { margin-inline:var(--gutter); border-top:1px solid var(--sg-line); gap:6px 18px; padding:7px 0; flex-wrap:wrap; }
.oc-link { color:var(--sg-primary); font-size:13px; font-weight:600; padding-block:10px; cursor:pointer; }
.oc-link:hover { text-decoration:underline; text-underline-offset:3px; }
.order-support-link { margin-right:auto; }
.btn-cancel-outline { color:#a03346; }
.oc-cancel, .oc-delivery-note { display:flex; gap:8px; align-items:flex-start; margin-top:14px; padding:10px 12px; background:var(--sg-primary-soft); border-radius:6px; overflow-wrap:anywhere; }
.oc-cancel svg, .oc-delivery-note svg { flex-shrink:0; }
.oc-delivery-note.danger, .oc-cancel { background:#fff4f4; color:#943242; }
.oc-delivery-note.success { background:#eaf6ee; color:#21643e; }
.oc-after-sales { flex-wrap:wrap; gap:10px; margin:0 var(--gutter) 12px; }
.oc-refund-summary { display:grid; gap:6px; margin:0 var(--gutter) 14px; padding:10px 12px; background:#f3f8f5; border-radius:6px; color:#265d42; }
.oc-refund-summary > span { display:flex; flex-wrap:wrap; align-items:center; gap:5px 10px; font-size:13px; }
.oc-refund-summary small { font-size:12px; }
.oc-refund-history { margin-inline:0; }
.oc-steps { display:flex; gap:5px; margin:14px 0 0; padding:0; list-style:none; }
.oc-step {
  flex:1; min-width:0; display:flex; align-items:center; gap:6px; padding-top:8px;
  border-top:3px solid var(--sg-line); color:var(--sg-muted);
}
.oc-step.done { border-color:var(--status-ink); }
.oc-step.done .oc-step-dot { color:var(--status-ink); }
.oc-step small { font-size:12px; line-height:1.45; }
.oc-step.current { color:var(--status-ink); font-weight:600; }
.oc-status-flat { display:flex; align-items:center; gap:8px; color:var(--status-ink); margin-top:12px; }
.lost-delivery-status small { margin-left:10px; }

@container (max-width:740px) {
  .op-toolbar { flex-direction:column; align-items:stretch; }
  .op-heading { justify-content:space-between; }
  .op-controls { max-width:none; }
}
@container (max-width:580px) {
  .op-toolbar, .order-card { --gutter:14px; }
  .op-toolbar { gap:10px; padding-block:14px; }
  .op-title { font-size:20px; }
  .op-controls { display:grid; grid-template-columns:minmax(0,1fr); gap:8px; }
  .op-search input { font-size:16px; }
  .op-search input::placeholder { font-size:13px; }
  .oc-head { gap:10px 6px; padding-block:14px; }
  .oc-id { font-size:12px; }
  .oc-date, .stat-badge { font-size:11px; }
  .stat-badge { max-width:125px; padding:4px 6px; }
  .oc-preview { display:grid; gap:9px; }
  .oc-line { gap:10px; }
  .oc-line-img { width:50px; height:50px; }
  .oc-line-name { font-size:14px; }
  .oc-line-attr, .oc-line-price { font-size:12px; }
  .oc-summary { display:flex; justify-content:space-between; align-items:center; }
  .oc-total { font-size:16px; }
  .oc-toggle { margin-left:auto; }
  .oc-meta { grid-template-columns:minmax(0,1fr); gap:14px; }
  .oc-actions { gap:4px 12px; }
  .oc-step { flex-direction:column; text-align:center; gap:3px; }
  .oc-step small { font-size:11px; }
  .oc-link { font-size:12px; }
}
.co-label { font-weight: 700; font-size: 0.82rem; color: #333; }
.max-h-addr { max-height: 240px; overflow-y: auto; }
.addr-radio-card { display: flex; align-items: center; border: 1.5px solid var(--sg-line); border-radius: 6px; padding: 10px 14px; cursor: pointer; transition: 0.2s; background: #fff; }
.addr-radio-card.active { border-color: var(--sg-primary); background: var(--sg-primary-soft); }
.addr-radio-card input, .check-row input { accent-color: var(--sg-primary); }

.btn-add-quick { border: 0; background: transparent; color: var(--sg-primary); font-weight: 700; font-size: 0.82rem; cursor: pointer; }
.btn-add-quick:hover { text-decoration: underline; }
.check-row { display: flex; align-items: center; gap: 8px; cursor: pointer; }
.check-row input { width: 16px; height: 16px; }

.btn-close-modal { border: 0; background: transparent; font-size: 1.1rem; color: #6b7280; cursor: pointer; }
.modal-overlay { position: fixed; inset: 0; z-index: 3000; background: rgba(10,20,45,.55); backdrop-filter: blur(6px); display: flex; align-items: center; justify-content: center; padding: 18px; }
.modal-box { max-width: 560px; width: 100%; max-height:calc(100dvh - 36px); overflow-y:auto; padding:clamp(16px,4vw,26px); border-radius:var(--sg-r-lg); }
.address-footer {
  display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;
  padding-top:14px; margin-top:14px; border-top:1px solid var(--sg-line);
}
.modal-box { font-size:14px; line-height:1.55; overflow-wrap:anywhere; }
.modal-box h5 { font-size:17px; }
.modal-box h5 small { font-size:13px; font-weight:500; color:var(--sg-muted); display:inline-block; }
.modal-box .btn-close-modal { padding:6px; }
.modal-box :is(.btn-sg, .btn-sg-outline) { padding:10px 14px; font-size:13px; }
@media (max-width:500px) {
  .address-footer > div { width:100%; justify-content:flex-end; }
  .modal-box :is(.btn-sg, .btn-sg-outline) { padding:10px; font-size:12px; }
}
.modal-box .confirm-cancel { background:#ad3040; border-color:#ad3040; }
.modal-box .confirm-cancel:hover { background:#922737; }
.order-action-label, .btn-add-quick, .modal-box .btn-sg { display:inline-flex; align-items:center; gap:7px; }
@media (prefers-reduced-motion:no-preference) { .suc-enter-active { transition: opacity .16s; } }
.suc-enter-from { opacity: 0; }
</style>
