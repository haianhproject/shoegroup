<!-- Mục đích: Trang tài khoản để xem, sửa hồ sơ và đăng xuất. -->
<script setup>
import StoreIllustration from '../components/StoreIllustration.vue'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { Check, ChevronDown, Copy, MapPin, Pencil, Plus, Star, Ticket, Trash2, X } from 'lucide-vue-next'
import { useRoute, useRouter } from 'vue-router'
import { currentUser, refreshProfilePhone, updateProfile, logout } from '../stores/authStore'
import { notify } from '../stores/uiStore'
import { formatCurrency } from '../stores/cartStore'
import { addressBookApi, formatAddress, vietnamAddressApi } from '../services/addressService'
import { api } from '../services/apiClient'
import { couponStatus, couponType } from '../services/coupons'
import MyOrders from './MyOrders.vue'

const route = useRoute()
const router = useRouter()
const tab = ref(['orders', 'address', 'profile', 'coupons'].includes(route.query.tab) ? route.query.tab : 'profile')

onMounted(async () => {
  if (route.query.tab === 'orders') tab.value = 'orders'
  await Promise.all([fetchProvinces(), loadAddresses(), fetchUserCoupons()])
})

const setTab = (t) => {
  tab.value = t
}

// Navbar and deep links may change the selected account panel without
// remounting this view; keep the local tab in sync with the URL.
watch(() => route.query.tab, (value) => {
  if (['orders', 'address', 'profile', 'coupons'].includes(value)) {
    tab.value = value
  }
})

const logoutConfirmOpen = ref(false)

const requestLogout = () => {
  logoutConfirmOpen.value = true
}

const handleLogout = () => {
  logoutConfirmOpen.value = false
  logout()
  notify({ type: 'success', title: 'Da dang xuat', message: 'Hen gap lai ban!' })
  router.push('/')
}

const profile = reactive({
  full_name: currentUser.value?.full_name || '',
  email: currentUser.value?.email || currentUser.value?.username || '',
  phone: currentUser.value?.phone || '',
  avatar_url: currentUser.value?.avatar_url || currentUser.value?.AvatarURL || '',
})
const savingProfile = ref(false)
const avatarInput = ref(null)
const MAX_AVATAR_BYTES = 1.5 * 1024 * 1024

const profileInitials = computed(() => (String(profile.full_name || '').trim() || 'K')
  .split(/\s+/)
  .map(word => word.charAt(0))
  .slice(-2)
  .join('')
  .toUpperCase())

// Đồng bộ dữ liệu hồ sơ khi đăng nhập/khôi phục phiên thay đổi.
watch(currentUser, (user) => {
  if (!user || savingProfile.value) return
  Object.assign(profile, {
    full_name: user.full_name || user.name || '',
    email: user.email || user.username || '',
    phone: user.phone || '',
    avatar_url: user.avatar_url || user.AvatarURL || '',
  })
})

watch(() => currentUser.value?.phone, (phone, previous) => {
  if (!savingProfile.value && profile.phone === (previous || '')) profile.phone = phone || ''
}, { flush: 'sync' })

watch([tab, currentUser], ([activeTab, user], _previous, onCleanup) => {
  if (activeTab !== 'profile' || !user) return
  const request = new AbortController()
  let refreshing = false
  const refresh = async () => {
    if (refreshing || savingProfile.value || request.signal.aborted) return
    refreshing = true
    try {
      await refreshProfilePhone({ signal: request.signal })
    } catch {
      // Keep the current form available if the profile cannot be reached.
    } finally {
      refreshing = false
    }
  }
  const refreshWhenVisible = () => {
    if (document.visibilityState === 'visible') void refresh()
  }
  document.addEventListener('visibilitychange', refreshWhenVisible)
  onCleanup(() => {
    request.abort()
    document.removeEventListener('visibilitychange', refreshWhenVisible)
  })
  void refresh()
}, { immediate: true })

const chooseAvatar = () => avatarInput.value?.click()

const onAvatarSelected = (event) => {
  const file = event.target?.files?.[0]
  // Cho phép chọn lại đúng tệp vừa xóa/chọn trước đó.
  if (event.target) event.target.value = ''
  if (!file) return
  if (!/^image\/(jpeg|jpg|png|webp|gif)$/i.test(file.type)) {
    notify({ type: 'error', message: 'Chỉ hỗ trợ ảnh JPG, PNG, WEBP hoặc GIF.' })
    return
  }
  if (file.size > MAX_AVATAR_BYTES) {
    notify({ type: 'error', message: 'Ảnh phải nhỏ hơn 1,5 MB.' })
    return
  }
  const reader = new FileReader()
  reader.onload = () => {
    const dataUrl = typeof reader.result === 'string' ? reader.result : ''
    if (!dataUrl || dataUrl.length > 2200000) {
      notify({ type: 'error', message: 'Không thể đọc ảnh hoặc ảnh quá lớn.' })
      return
    }
    profile.avatar_url = dataUrl
  }
  reader.onerror = () => notify({ type: 'error', message: 'Không thể đọc tệp ảnh.' })
  reader.readAsDataURL(file)
}

const removeAvatar = () => {
  profile.avatar_url = ''
}

const saveProfile = async () => {
  if (savingProfile.value) return
  const fullName = String(profile.full_name || '').trim()
  const phone = String(profile.phone || '').trim()
  const phoneChanged = phone !== String(currentUser.value?.phone || '').trim()
  if (!fullName) {
    notify({ type: 'error', message: 'Vui lòng nhập họ tên.' })
    return
  }
  savingProfile.value = true
  try {
    const r = await updateProfile({
      id: currentUser.value?.id_user || currentUser.value?.id,
      email: profile.email,
      full_name: fullName,
      ...(phoneChanged ? { phone } : {}),
      avatar_url: profile.avatar_url || null,
    })
    if (r?.ok === false) {
      notify({ type: 'error', message: r.message || 'Không thể cập nhật.' })
      return
    }
    if (r?.user) {
      Object.assign(profile, {
        full_name: r.user.full_name || profile.full_name,
        email: r.user.email || profile.email,
        phone: r.user.phone || '',
        avatar_url: r.user.avatar_url || '',
      })
    }
    notify({ type: 'success', title: 'Đã lưu', message: 'Thông tin cá nhân và avatar đã cập nhật.' })
  } catch (error) {
    notify({ type: 'error', message: error?.message || 'Không thể cập nhật.' })
  } finally {
    savingProfile.value = false
  }
}

const provinces = ref([])
const communes = ref([])
const loadingCommunes = ref(false)
const addressSaving = ref(false)
const searchProvince = ref('')
const searchCommune = ref('')
const showProvinceDropdown = ref(false)
const showCommuneDropdown = ref(false)

const filteredProvinces = computed(() => {
  if (!searchProvince.value) return provinces.value
  const kw = searchProvince.value.toLowerCase().trim()
  return provinces.value.filter(p => p.name.toLowerCase().includes(kw))
})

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
    notify({ type: 'error', message: error.message || 'Khong tai duoc danh sach Tinh/Thanh.' })
  }
}

const selectProvince = async (p) => {
  modal.provinceId = p.code
  modal.provinceName = p.name
  searchProvince.value = p.name
  showProvinceDropdown.value = false
  modal.communeId = ''
  modal.communeName = ''
  searchCommune.value = ''
  communes.value = []
  loadingCommunes.value = true
  try {
    const rows = await vietnamAddressApi.wards(p.code)
    if (String(modal.provinceId) === String(p.code)) communes.value = rows
  } catch (error) {
    if (String(modal.provinceId) === String(p.code)) communes.value = []
    notify({ type: 'error', message: error.message || 'Khong tai duoc danh sach Phuong/Xa.' })
  } finally {
    if (String(modal.provinceId) === String(p.code)) loadingCommunes.value = false
  }
}

const selectCommune = (c) => {
  modal.communeId = c.code
  modal.communeName = c.name
  searchCommune.value = c.name
  showCommuneDropdown.value = false
}

const addresses = ref([])
const loadingAddresses = ref(false)

const loadAddresses = async () => {
  loadingAddresses.value = true
  try {
    addresses.value = await addressBookApi.list()
  } catch (error) {
    addresses.value = []
    notify({ type: 'error', message: error.message || 'Khong tai duoc so dia chi.' })
  } finally {
    loadingAddresses.value = false
  }
}

const modal = reactive({
  open: false,
  editId: null,
  recipient: '',
  phone: '',
  provinceId: '',
  provinceName: '',
  communeId: '',
  communeName: '',
  line: '',
  isDefault: false
})
const editingDefaultAddress = computed(() => Boolean(
  modal.editId && addresses.value.find(address => address.id === modal.editId)?.isDefault
))

const openAdd = () => {
  communes.value = []
  searchProvince.value = ''
  searchCommune.value = ''
  showProvinceDropdown.value = false
  showCommuneDropdown.value = false
  Object.assign(modal, {
    open: true,
    editId: null,
    recipient: profile.full_name || '',
    phone: profile.phone || '',
    provinceId: '', provinceName: '',
    communeId: '', communeName: '',
    line: '',
    isDefault: addresses.value.length === 0
  })
}

const openEdit = async (a) => {
  communes.value = []
  showProvinceDropdown.value = false
  showCommuneDropdown.value = false
  searchProvince.value = a.provinceName || a.province || ''
  searchCommune.value = a.communeName || a.ward || ''
  const matchedProvince = provinces.value.find((p) => p.name === (a.provinceName || a.province))
  Object.assign(modal, {
    open: true,
    editId: a.id,
    recipient: a.recipient,
    phone: a.phone,
    provinceId: a.provinceId || matchedProvince?.code || '',
    provinceName: a.provinceName || a.province || '',
    communeId: a.communeId || '',
    communeName: a.communeName || a.ward || '',
    line: a.line || '',
    isDefault: a.isDefault
  })
  if (modal.provinceId) {
    loadingCommunes.value = true
    try {
      communes.value = await vietnamAddressApi.wards(modal.provinceId)
    } catch (error) {
      communes.value = []
      notify({ type: 'error', message: error.message || 'Khong tai duoc danh sach Phuong/Xa.' })
    } finally {
      loadingCommunes.value = false
    }
    modal.communeId = a.communeId || communes.value.find((c) => c.name === (a.communeName || a.ward))?.code || ''
  }
}

const closeModal = () => { modal.open = false }

const isValidPhone = (phone) => {
  const p = String(phone || '').trim()
  if (!/^0(?:3|5|7|8|9)[0-9]{8}$/.test(p)) return false
  if (/(\d)\1{5,}/.test(p)) return false
  return true
}

const saveAddr = async () => {
  if (addressSaving.value) return
  const cleanPhone = String(modal.phone).trim()
  if (!modal.recipient.trim()) {
    notify({ type: 'error', message: 'Vui long nhap ten nguoi nhan.' })
    return
  }
  if (!isValidPhone(cleanPhone)) {
    notify({ type: 'error', title: 'SDT khong hop le', message: 'Vui long nhap dung 10 so, dung nha mang Viet Nam.' })
    return
  }
  if (!modal.provinceId || !modal.communeId || !modal.line.trim()) {
    notify({ type: 'error', message: 'Vui long chon Tinh/Thanh, Phuong/Xa va nhap so nha.' })
    return
  }
  const payload = {
    recipient: modal.recipient.trim(),
    phone: cleanPhone,
    province: modal.provinceName,
    ward: modal.communeName,
    line: modal.line.trim(),
    isDefault: modal.isDefault,
  }
  addressSaving.value = true
  try {
    const savedAddress = modal.editId
      ? await addressBookApi.update(modal.editId, payload)
      : await addressBookApi.create(payload)
    const others = addresses.value
      .filter(address => address.id !== savedAddress.id)
      .map(address => savedAddress.isDefault ? { ...address, isDefault: false } : address)
    addresses.value = [savedAddress, ...others].sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
    closeModal()
    notify({ type: 'success', title: 'Thanh cong', message: 'Da luu dia chi vao so.' })
  } catch (error) {
    notify({ type: 'error', message: error.message || 'Khong the luu dia chi.' })
  } finally {
    addressSaving.value = false
  }
}

const deleteAddr = async (id) => {
  if (addressSaving.value) return
  addressSaving.value = true
  try {
    await addressBookApi.remove(id)
    const remaining = addresses.value.filter(address => address.id !== id)
    if (remaining.length && !remaining.some(address => address.isDefault)) {
      const newestId = Math.max(...remaining.map(address => Number(address.id) || 0))
      remaining.forEach(address => { address.isDefault = Number(address.id) === newestId })
    }
    addresses.value = remaining.sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
    notify({ type: 'info', message: 'Da xoa dia chi.' })
  } catch (error) {
    notify({ type: 'error', message: error.message || 'Khong the xoa dia chi.' })
  } finally {
    addressSaving.value = false
  }
}

const setDefault = async (id) => {
  if (addressSaving.value) return
  addressSaving.value = true
  try {
    const savedAddress = await addressBookApi.setDefault(id)
    addresses.value = addresses.value
      .map(address => address.id === id ? savedAddress : { ...address, isDefault: false })
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
    notify({ type: 'success', message: 'Da dat lam dia chi mac dinh.' })
  } catch (error) {
    notify({ type: 'error', message: error.message || 'Khong the doi dia chi mac dinh.' })
  } finally {
    addressSaving.value = false
  }
}

const userCoupons = ref([])
const loadingCoupons = ref(false)
const couponLoadError = ref(false)
const copiedCoupon = ref('')
const couponLabels = {
  available: 'Khả dụng',
  upcoming: 'Sắp áp dụng',
  expired: 'Hết hạn',
  exhausted: 'Hết lượt',
  inactive: 'Ngừng áp dụng',
}
const couponDate = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })
const displayCouponDate = (value) => {
  const date = value && new Date(value)
  return date && Number.isFinite(date.getTime()) ? couponDate.format(date) : ''
}

const fetchUserCoupons = async () => {
  loadingCoupons.value = true
  couponLoadError.value = false
  try {
    const list = await api.get('/discounts')
    const now = new Date()
    userCoupons.value = (Array.isArray(list) ? list : []).map((c) => {
      const code = c.code ?? c.CouponCode ?? ''
      const name = c.name ?? c.CouponName ?? c.description ?? ''
      const type = couponType(c)
      const value = Number(c.value ?? c.DiscountValue ?? c.percent ?? c.DiscountPercent ?? 0)
      const minOrder = Number(c.min_order ?? c.MinOrderAmount ?? 0)
      const maxDiscount = Number(c.max_discount ?? c.MaxDiscountAmount ?? 0)
      const status = couponStatus(c, now)
      const discount = type === 'freeship'
        ? 'Miễn phí vận chuyển'
        : `Giảm ${type === 'percent' ? value + '%' : formatCurrency(value)}`
      return {
        code,
        discount,
        description: [name, c.description].find(text => text && text !== code && text !== discount),
        minOrder,
        maxDiscount: type === 'percent' ? maxDiscount : 0,
        expires: displayCouponDate(c.expiry ?? c.ExpiryDate ?? c.Expiry),
        starts: status === 'upcoming' ? displayCouponDate(c.start_date ?? c.StartDate) : '',
        status,
      }
    }).filter(c => c.code).sort((a, b) => Number(b.status === 'available') - Number(a.status === 'available'))
  } catch (_) {
    couponLoadError.value = true
  } finally {
    loadingCoupons.value = false
  }
}

const copyCoupon = async (code) => {
  try {
    await navigator.clipboard.writeText(code)
    copiedCoupon.value = code
  } catch {
    notify({ type: 'error', message: 'Không thể sao chép tự động. Bạn có thể bôi đen mã để sao chép.' })
  }
}

</script>

<template>
  <div class="account-page">
    <div class="account-container">
      <router-link to="/" class="account-home-link">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="mr-1.5"><path d="M19 12H5M12 5l-7 7 7 7"/></svg>
        Trang chủ
      </router-link>
      <div class="account-grid">
        <!-- Sidebar -->
        <aside class="sg-card acc-side">
          <div class="acc-identity">
            <div class="acc-avatar" :class="{ 'has-image': profile.avatar_url }">
              <img v-if="profile.avatar_url" :src="profile.avatar_url" alt="Avatar" class="acc-avatar-img">
              <span v-else>{{ profileInitials }}</span>
            </div>
            <div class="acc-identity-text">
              <h1 class="acc-name">{{ profile.full_name || 'Khách hàng' }}</h1>
              <p class="acc-email">{{ profile.email }}</p>
            </div>
          </div>
            <nav class="acc-nav" aria-label="Tài khoản của tôi">
              <button :class="{ active: tab === 'profile' }" @click="setTab('profile')">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>
                Thông tin cá nhân
              </button>
              <button :class="{ active: tab === 'address' }" @click="setTab('address')">
                <MapPin :size="17" :stroke-width="1.8" aria-hidden="true" />
                Sổ địa chỉ
              </button>
              <button :class="{ active: tab === 'orders' }" @click="setTab('orders')">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/></svg>
                Đơn hàng của tôi
              </button>
              <button :class="{ active: tab === 'coupons' }" @click="setTab('coupons')">
                <Ticket :size="17" :stroke-width="1.8" aria-hidden="true" />
                Mã giảm giá
              </button>
              
              <button class="acc-logout" @click="requestLogout">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/></svg>
                Đăng xuất
              </button>
            </nav>
        </aside>

        <div class="sg-card acc-content">
          <div class="account-title-bar" aria-hidden="true"></div>
          <!-- Profile -->
          <section v-if="tab === 'profile'" class="acc-block">
            <h2 class="account-heading">Thông tin cá nhân</h2>
            <div class="profile-avatar-editor">
              <div class="acc-avatar profile-avatar-preview" :class="{ 'has-image': profile.avatar_url }">
                <img v-if="profile.avatar_url" :src="profile.avatar_url" alt="Ảnh đại diện" class="acc-avatar-img">
                <span v-else>{{ profileInitials }}</span>
              </div>
              <div class="profile-avatar-actions">
                <input ref="avatarInput" type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden @change="onAvatarSelected">
                <button type="button" class="btn-sg btn-sg-compact" :disabled="savingProfile" @click="chooseAvatar">Chọn ảnh</button>
                <button v-if="profile.avatar_url" type="button" class="btn-sg btn-sg-compact btn-sg-light" :disabled="savingProfile" @click="removeAvatar">Xóa ảnh</button>
                <small>JPG, PNG, WEBP hoặc GIF · tối đa 1,5 MB · bấm “Lưu thay đổi” để lưu</small>
              </div>
            </div>
            <form class="profile-form" @submit.prevent="saveProfile">
              <div class="account-form-grid">
                <label class="account-field"><span class="co-label">Họ tên</span><input v-model="profile.full_name" type="text" autocomplete="name" class="sg-input w-full" placeholder="Nhập họ và tên"></label>
                <label class="account-field"><span class="co-label">Số điện thoại</span><input v-model="profile.phone" type="tel" autocomplete="tel" class="sg-input w-full" placeholder="Nhập số điện thoại"></label>
              </div>
              <label class="account-field"><span class="co-label">Email</span><input v-model="profile.email" type="email" autocomplete="email" class="sg-input w-full" disabled></label>
              <button type="submit" class="btn-sg" :disabled="savingProfile"><i class="icon icon-check2 mr-1" aria-hidden="true"></i>{{ savingProfile ? 'Đang lưu…' : 'Lưu thay đổi' }}</button>
            </form>
          </section>

          <!-- Orders -->
          <div v-else-if="tab === 'orders'" class="acc-orders">
            <MyOrders />
          </div>

          <!-- Addresses -->
          <div v-else-if="tab === 'address'" class="acc-block">
            <div class="account-section-heading">
              <h2 class="account-heading">Sổ địa chỉ nhận hàng</h2>
              <button type="button" class="btn-sg btn-sg-compact" @click="openAdd"><Plus :size="15" aria-hidden="true" /> Thêm địa chỉ mới</button>
            </div>
            <div v-if="loadingAddresses" class="text-center py-5 text-gray-500 empty-state">
              <span class="sg-spinner sg-spinner-sm mr-2" aria-hidden="true"></span>
              Đang tải sổ địa chỉ…
            </div>
            <div v-else-if="addresses.length === 0" class="text-center py-5 text-gray-500 empty-state">
              <StoreIllustration kind="account" class="account-empty-illustration" />
              <p class="mt-2 font-semibold">Bạn chưa có địa chỉ nhận hàng nào trong sổ địa chỉ.</p>
              <button class="btn-sg-outline btn-sg-compact mt-1" @click="openAdd">Tạo địa chỉ ngay</button>
            </div>
            <div v-else class="addr-list">
              <div v-for="a in addresses" :key="a.id" class="addr-card" :class="{ def: a.isDefault }">
                <div class="grow">
                  <div class="flex items-center gap-2 flex-wrap">
                    <strong class="recipient-name">{{ a.recipient }}</strong>
                    <span class="text-gray-500">| {{ a.phone }}</span>
                    <span v-if="a.isDefault" class="sg-chip sg-chip-default"><Check :size="13" aria-hidden="true" /> Mặc định</span>
                  </div>
                  <div class="text-gray-600 mt-1 addr-detail-text">
                    {{ formatAddress(a) }}
                  </div>
                </div>
                <div class="addr-actions">
                  <button v-if="!a.isDefault" type="button" class="link-btn set-def-btn" @click="setDefault(a.id)"><Star :size="15" aria-hidden="true" /> Đặt mặc định</button>
                  <button type="button" class="link-btn" @click="openEdit(a)"><Pencil :size="15" aria-hidden="true" /> Sửa</button>
                  <button type="button" class="link-btn danger" @click="deleteAddr(a.id)"><Trash2 :size="15" aria-hidden="true" /> Xóa</button>
                </div>
              </div>
            </div>
          </div>

          <!-- Coupons -->
          <section v-else-if="tab === 'coupons'" class="acc-block" aria-labelledby="account-coupons-title">
            <h2 id="account-coupons-title" class="account-heading account-heading-compact">Mã giảm giá của tôi</h2>
            <p v-if="loadingCoupons" class="coupon-feedback" role="status"><span class="sg-spinner sg-spinner-sm mr-2"></span>Đang tải mã giảm giá…</p>
            <p v-else-if="couponLoadError" class="coupon-feedback" role="alert">Chưa tải được mã giảm giá. <button type="button" class="link-btn" @click="fetchUserCoupons">Thử lại</button></p>
            <p v-else-if="!userCoupons.length" class="coupon-feedback">Chưa có mã giảm giá.</p>
            <ul v-else class="coupon-grid">
              <li v-for="c in userCoupons" :key="c.code" class="coupon-card" :class="{ 'is-available': c.status === 'available' }">
                <div class="coupon-body">
                  <div class="coupon-top">
                    <Ticket :size="24" :stroke-width="1.5" aria-hidden="true" />
                    <span class="coupon-status">{{ couponLabels[c.status] }}</span>
                  </div>
                  <h3 class="coupon-discount">{{ c.discount }}</h3>
                  <p v-if="c.description" class="coupon-description">{{ c.description }}</p>
                  <p v-if="c.minOrder || c.maxDiscount" class="coupon-terms">
                    <span v-if="c.minOrder">Đơn từ {{ formatCurrency(c.minOrder) }}</span>
                    <span v-if="c.maxDiscount">Giảm tối đa {{ formatCurrency(c.maxDiscount) }}</span>
                  </p>
                  <p v-if="c.starts || c.expires" class="coupon-terms">
                    <span v-if="c.starts">Áp dụng từ {{ c.starts }}</span>
                    <span v-if="c.expires">Hạn dùng {{ c.expires }}</span>
                  </p>
                </div>
                <div class="coupon-footer">
                  <code>{{ c.code }}</code>
                  <button v-if="c.status === 'available'" type="button" class="coupon-copy" :aria-label="'Sao chép mã ' + c.code" @click="copyCoupon(c.code)">
                    <Check v-if="copiedCoupon === c.code" :size="15" aria-hidden="true" />
                    <Copy v-else :size="15" aria-hidden="true" />
                    {{ copiedCoupon === c.code ? 'Đã chép' : 'Sao chép' }}
                  </button>
                </div>
              </li>
            </ul>
            <span class="sr-only" role="status">{{ copiedCoupon ? 'Đã sao chép mã ' + copiedCoupon : '' }}</span>
          </section>


        </div>
      </div>
    </div>

    <!-- MODAL DIA CHI -->
    <transition name="suc">
      <div v-if="modal.open" class="modal-overlay" @click.self="closeModal">
        <div class="sg-card modal-box" role="dialog" aria-modal="true" aria-labelledby="address-modal-title">
          <div class="flex justify-between items-center mb-3">
            <h2 id="address-modal-title" class="account-heading mb-0">{{ modal.editId ? 'Cập nhật địa chỉ' : 'Thêm địa chỉ mới' }}</h2>
            <button type="button" class="btn-close-modal" aria-label="Đóng hộp thoại địa chỉ" @click="closeModal"><X :size="18" aria-hidden="true" /></button>
          </div>
          <div class="account-form-grid">
            <div class="account-field">
              <label class="co-label">Tên người nhận <span class="text-red-600">*</span></label>
              <input v-model="modal.recipient" class="sg-input w-full" placeholder="Ví dụ: Nguyễn Văn A">
            </div>
            <div class="account-field">
              <label class="co-label">Số điện thoại <span class="text-red-600">*</span></label>
              <input v-model="modal.phone" class="sg-input w-full" maxlength="10" placeholder="Ví dụ: 0901234567" @input="modal.phone = modal.phone.replace(/[^0-9]/g, '')">
            </div>
            <div class="account-field relative">
              <label class="co-label">Tỉnh / Thành phố <span class="text-red-600">*</span></label>
              <div class="search-input-wrapper">
                <input type="text" v-model="searchProvince" class="sg-input w-full pr-4" placeholder="Nhập để tìm Tỉnh/TP..." @focus="showProvinceDropdown = true" @blur="showProvinceDropdown = false" @input="showProvinceDropdown = true; modal.provinceId = ''" />
                <ChevronDown :size="15" class="select-arrow" aria-hidden="true" />
              </div>
              <ul v-if="showProvinceDropdown" class="dropdown-search-list">
                <li v-for="p in filteredProvinces" :key="p.code" :class="{ selected: String(modal.provinceId) === String(p.code) }" @mousedown.prevent="selectProvince(p)">{{ p.name }}</li>
                <li v-if="filteredProvinces.length === 0" class="no-result">Không tìm thấy tỉnh/thành phù hợp</li>
              </ul>
            </div>
            <div class="account-field relative">
              <label class="co-label">Phường / Xã <span class="text-red-600">*</span></label>
              <div class="search-input-wrapper">
                <input type="text" v-model="searchCommune" class="sg-input w-full pr-4" :disabled="!modal.provinceId || loadingCommunes" :placeholder="loadingCommunes ? 'Đang tải dữ liệu...' : 'Nhập để tìm Phường/Xã...'" @focus="showCommuneDropdown = true" @blur="showCommuneDropdown = false" @input="showCommuneDropdown = true; modal.communeId = ''" />
                <ChevronDown :size="15" class="select-arrow" aria-hidden="true" />
              </div>
              <ul v-if="showCommuneDropdown && modal.provinceId" class="dropdown-search-list">
                <li v-for="w in filteredCommunes" :key="w.code" :class="{ selected: String(modal.communeId) === String(w.code) }" @mousedown.prevent="selectCommune(w)">{{ w.name }}</li>
                <li v-if="filteredCommunes.length === 0 && !loadingCommunes" class="no-result">Không tìm thấy phường/xã phù hợp</li>
              </ul>
            </div>
            <div class="account-field account-field-full">
              <label class="co-label">Số nhà, ngõ, tên đường <span class="text-red-600">*</span></label>
              <input v-model="modal.line" class="sg-input w-full" placeholder="Ví dụ: Số 123 Đường Cầu Giấy">
            </div>
            <div class="account-field account-field-full">
              <label class="check-row">
                <input type="checkbox" v-model="modal.isDefault" :disabled="editingDefaultAddress">
                <span class="font-semibold">Đặt làm địa chỉ nhận hàng mặc định</span>
              </label>
            </div>
          </div>
          <div class="flex gap-2 mt-4 justify-end">
            <button class="btn-sg-outline" @click="closeModal">Hủy bỏ</button>
            <button class="btn-sg" :disabled="addressSaving" @click="saveAddr">
              <Check :size="16" aria-hidden="true" /> {{ addressSaving ? 'Đang lưu…' : 'Lưu địa chỉ' }}
            </button>
          </div>
        </div>
      </div>
    </transition>

    <transition name="suc">
      <div v-if="logoutConfirmOpen" class="modal-overlay" @click.self="logoutConfirmOpen = false">
        <div class="sg-card logout-confirm-box" role="dialog" aria-modal="true" aria-labelledby="logout-confirm-title">
          <div class="logout-confirm-icon"><i class="icon icon-box-arrow-right"></i></div>
          <h5 id="logout-confirm-title" class="font-bold mb-2">Bạn muốn đăng xuất?</h5>
          <p class="text-gray-600 mb-4">Phiên đăng nhập hiện tại sẽ được kết thúc trên thiết bị này.</p>
          <div class="flex justify-end gap-2">
            <button type="button" class="btn-sg-outline" @click="logoutConfirmOpen = false">Ở lại</button>
            <button type="button" class="btn-sg btn-danger-confirm" @click="handleLogout">Đăng xuất</button>
          </div>
        </div>
      </div>
    </transition>
  </div>
</template>

<style scoped>
.account-page.account-page { background: var(--sg-soft); min-height: calc(100dvh - var(--sg-header-height)); padding: 24px 0 80px; }
.account-container { width: 100%; max-width: 1200px; margin-inline: auto; padding-inline: 24px; }
.account-home-link { display: inline-flex; align-items: center; gap: 6px; margin-bottom: 24px; font-size: 12px; color: var(--sg-muted); text-decoration: none; transition: color .2s; }
.account-home-link:hover { color: var(--sg-ink); }
.account-home-link i { font-size: 12px; }
.account-grid { display: grid; grid-template-columns: minmax(0, 1fr); align-items: start; gap: 24px; }
.account-page .sg-card { border: 1px solid var(--sg-line); border-radius: var(--sg-r-lg); background: #fff; box-shadow: none; }
.acc-side { min-width: 0; padding: 20px; }
.acc-identity { display: flex; flex-direction: column; align-items: center; text-align: center; padding-bottom: 20px; border-bottom: 1px solid var(--sg-line); }
.acc-identity-text { min-width: 0; overflow-wrap: anywhere; }
.acc-avatar { width: 80px; height: 80px; margin: 0 0 12px; border-radius: 50%; overflow: hidden; background: var(--sg-primary-soft); color: var(--sg-primary-hover); display: flex; align-items: center; justify-content: center; font-weight: 650; font-size: 1.5rem; flex-shrink: 0; }
.acc-avatar-img { width: 100%; height: 100%; display: block; object-fit: cover; }
.acc-name { margin: 0; font-size: 16px; font-weight: 650; line-height: 1.5; }
.acc-email { margin: 2px 0 0; font-size: 12px; color: var(--sg-muted); overflow-wrap: anywhere; }
.acc-nav { display: flex; flex-direction: column; gap: 4px; margin-top: 16px; }
.acc-nav button, .acc-nav a { width: 100%; border: 0; background: transparent; padding: 12px 16px; border-radius: var(--sg-r); font: inherit; font-size: 14px; font-weight: 500; color: var(--sg-ink); text-decoration: none; display: flex; align-items: center; gap: 12px; text-align: left; cursor: pointer; transition: background-color .2s, color .2s; }
.acc-nav i { width: 17px; flex-shrink: 0; font-size: 17px; }
.acc-nav button:hover, .acc-nav a:hover { background: var(--sg-soft); }
.acc-nav button.active, .acc-nav button.active:hover { background: var(--sg-primary-soft); color: var(--sg-primary-hover); font-weight: 650; }
.acc-nav .acc-logout { color: var(--sg-muted); }
.acc-content { min-width: 0; min-height: 520px; padding: 24px; }
.account-title-bar { width: 30px; height: 3px; background: var(--sg-primary-line); border-radius: var(--sg-r-xs); margin-bottom: 16px; }
.account-heading { font-size: 22px; font-weight: 700; line-height: 1.3; letter-spacing: -.02em; margin: 0 0 24px; }
.account-heading-compact { margin-bottom: 4px; }
.account-description { color: var(--sg-muted); font-size: 14px; margin-bottom: 24px; line-height: 1.6; }
.account-section-heading { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 24px; }
.account-section-heading .account-heading { margin: 0; }
.account-section-heading .btn-sg { flex-shrink: 0; }
.profile-avatar-editor { display: flex; align-items: center; gap: 20px; margin-bottom: 24px; padding: 20px; border: 1px solid var(--sg-line); border-radius: var(--sg-r-lg); background: var(--sg-soft); }
.profile-avatar-preview { margin: 0; }
.profile-avatar-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
.profile-avatar-actions small { flex-basis: 100%; color: var(--sg-muted); font-size: 11px; line-height: 1.6; }
.profile-form { display: flex; flex-direction: column; align-items: flex-start; gap: 20px; }
.account-form-grid { width: 100%; display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; }
.account-field { min-width: 0; width: 100%; display: block; }
.account-field-full { grid-column: 1 / -1; }
.co-label { display: block; font-size: 13px; font-weight: 500; color: var(--sg-ink); margin-bottom: 6px; }
.account-page .sg-input { width: 100%; min-width: 0; border: 1px solid var(--sg-line); border-radius: 8px; padding: 12px 16px; font-size: 14px; font-weight: 400; line-height: 1.5; }
.account-page .sg-input:focus { border-color: var(--sg-primary); }
.account-page .sg-input:disabled { background: #FAFAFA; color: var(--sg-muted); cursor: not-allowed; }
.account-page .btn-sg, .account-page .btn-sg-outline { display: inline-flex; justify-content: center; align-items: center; gap: 4px; border-radius: 8px; padding: 12px 24px; font-size: 13px; line-height: 1.5; font-weight: 600; letter-spacing: 0; text-transform: none; cursor: pointer; }
.account-page .btn-sg-compact { padding: 8px 16px; font-size: 12px; }
.account-page .btn-sg-light { background: #fff; color: var(--sg-ink); border-color: var(--sg-line); }
.account-page .btn-sg-light:hover { border-color: var(--sg-ink); }
.account-page button:disabled { cursor: not-allowed; opacity: .55; }
.account-page button:focus-visible, .account-page a:focus-visible { outline: 2px solid var(--sg-primary); outline-offset: 3px; }
.check-row { display: flex; align-items: center; gap: 10px; cursor: pointer; font-size: 13px; }
.check-row input { width: 17px; height: 17px; flex-shrink: 0; accent-color: var(--sg-primary); cursor: pointer; }
.addr-list { display: flex; flex-direction: column; gap: 12px; }
.addr-card { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; border: 1px solid var(--sg-line); border-radius: 12px; padding: 16px; background: #fff; }
.addr-card > .grow { min-width: 0; }
.recipient-name { font-size: 15px; color: var(--sg-ink); }
.addr-card .text-gray-500 { color: var(--sg-muted); font-size: 14px; }
.addr-detail-text { font-size: 14px; line-height: 1.6; color: var(--sg-muted); overflow-wrap: anywhere; }
.sg-chip-default { background: var(--sg-primary-soft); color: var(--sg-primary-hover); font-size: 10px; font-weight: 700; padding: 2px 8px; border-radius: var(--sg-r-xs); display: inline-flex; align-items: center; }
.addr-actions { display: flex; flex-direction: column; gap: 6px; align-items: flex-end; flex-shrink: 0; }
.addr-actions .link-btn { display: inline-flex; align-items: center; gap: 6px; }
.link-btn { border: 0; background: transparent; font-weight: 500; font-size: 13px; color: var(--sg-muted); padding: 0; cursor: pointer; }
.link-btn:hover { color: var(--sg-ink); }
.link-btn.danger { color: #C0392B; }
.link-btn.danger:hover { opacity: .7; }
.empty-state { font-size: 14px; }
.coupon-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr));
  gap: 14px;
  margin: 18px 0 0;
  padding: 0;
  list-style: none;
}
.coupon-card {
  --coupon-border: var(--sg-line);
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid var(--coupon-border);
  border-radius: var(--sg-r-lg);
  background: var(--sg-soft);
  color: var(--sg-muted);
}
.coupon-card.is-available { --coupon-border: var(--sg-primary-line); background: var(--sg-primary-soft); color: var(--sg-ink); }
.coupon-body { flex: 1; padding: 16px 18px; }
.coupon-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
.coupon-top > svg { flex-shrink: 0; }
.coupon-status { padding: 4px 9px; border-radius: var(--sg-r); background: #e7edf1; color: var(--sg-muted); font-size: 11px; font-weight: 600; }
.is-available .coupon-status { background: #d7eaf4; color: var(--sg-primary-hover); }
.account-page .coupon-discount { margin: 0; font-size: 28px; line-height: 1.15; font-weight: 650; color: inherit; }
.is-available .coupon-discount { color: var(--sg-primary); }
.coupon-description { margin: 7px 0 0; font-size: 13px; overflow-wrap: anywhere; }
.coupon-terms { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 8px 0 0; color: var(--sg-muted); font-size: 11px; line-height: 1.6; }
.coupon-footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; min-height: 58px; padding: 10px 18px; border-top: 1px dashed var(--coupon-border); }
.coupon-footer code { font-size: 13px; font-weight: 650; letter-spacing: .04em; overflow-wrap: anywhere; }
.coupon-copy {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 34px;
  min-width: 94px;
  border: 1px solid var(--coupon-border);
  border-radius: var(--sg-r);
  background: #fff;
  padding: 5px 9px;
  color: var(--sg-primary-hover);
  font-size: 11px;
  font-weight: 650;
  cursor: pointer;
}
.coupon-copy:hover { border-color: var(--sg-primary); background: var(--sg-primary-soft); }
.coupon-feedback { margin: 16px 0 0; color: var(--sg-muted); font-size: 13px; }
.coupon-feedback button { text-decoration: underline; }
.modal-overlay { position: fixed; inset: 0; z-index: 3000; background: rgba(14,14,14,.55); backdrop-filter: blur(6px); display: flex; align-items: center; justify-content: center; padding: 20px; overflow-y: auto; }
.account-page .modal-box { max-width: 600px; width: 100%; max-height: calc(100dvh - 40px); overflow-y: auto; padding: 28px; box-shadow: 0 20px 40px -20px rgba(0,0,0,.25); }
.modal-box .account-heading { margin-bottom: 0; font-size: 22px; }
.btn-close-modal { border: 0; background: transparent; font-size: 16px; color: var(--sg-muted); cursor: pointer; padding: 8px; }
.btn-close-modal:hover { color: var(--sg-ink); }
.account-page .logout-confirm-box { max-width: 430px; width: 100%; padding: 28px; text-align: center; }
.logout-confirm-icon { width: 52px; height: 52px; margin: 0 auto 14px; display: grid; place-items: center; border-radius: 50%; background: #FBEDEC; color: #C0392B; font-size: 22px; }
.account-page .btn-danger-confirm { background: #C0392B; border-color: #C0392B; }
.account-page .btn-danger-confirm:hover { background: #A93226; border-color: #A93226; }
.search-input-wrapper { position: relative; display: flex; align-items: center; }
.search-input-wrapper .sg-input { padding-right: 36px; }
.select-arrow { position: absolute; right: 12px; pointer-events: none; font-size: 12px; color: var(--sg-muted); }
.dropdown-search-list { position: absolute; top: calc(100% + 4px); left: 0; right: 0; max-height: 220px; overflow-y: auto; background: #fff; border: 1px solid var(--sg-line); border-radius: 8px; box-shadow: 0 10px 25px -10px rgba(0,0,0,.15); z-index: 10; list-style: none; padding: 4px 0; margin: 0; }
.dropdown-search-list li { padding: 10px 14px; font-size: 13px; color: var(--sg-ink); cursor: pointer; transition: background .15s; }
.dropdown-search-list li:hover { background: var(--sg-soft); }
.dropdown-search-list li.selected { background: var(--sg-ink); color: #fff; }
.dropdown-search-list .no-result { color: var(--sg-muted); font-size: 12px; text-align: center; padding: 12px; cursor: default; }
.acc-orders :deep(.orders-page) { background: transparent; min-height: auto; padding: 0; }
.acc-orders :deep(.orders-page > .w-full) { padding: 0; max-width: none; }
.acc-orders :deep(.op-title) { font-family: "Barlow Condensed", "Be Vietnam Pro", sans-serif; font-size: 24px; font-weight: 600; }
.acc-orders :deep(.sg-title-bar) { display: none; }
.acc-orders :deep(.op-toolbar) { padding: 16px; border-radius: 12px; }
.acc-orders :deep(.op-search) { border-width: 1px; border-radius: 8px; }
.acc-orders :deep(.stat-pill) { border-width: 1px; border-radius: 8px; font-size: 12px; font-weight: 500; }
.acc-orders :deep(.empty) { padding: 48px 20px; }
.suc-enter-active, .suc-leave-active { transition: opacity .2s; }
.suc-enter-from, .suc-leave-to { opacity: 0; }
@media (min-width: 768px) {
  .account-form-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (min-width: 1024px) {
  .account-container { padding-inline: 32px; }
  .account-grid { grid-template-columns: 280px minmax(0, 1fr); }
  .acc-side { position: sticky; top: calc(var(--sg-header-height) + 24px); }
  .acc-content { padding: 32px; }
}
@media (max-width: 639px) {
  .account-page.account-page { padding-bottom: 48px; }
  .account-grid { gap: 14px; }
  .acc-side { padding: 14px; }
  .acc-identity { flex-direction: row; gap: 12px; padding-bottom: 12px; text-align: left; }
  .acc-side .acc-avatar { width: 46px; height: 46px; margin: 0; font-size: 16px; }
  .acc-nav { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); margin-top: 10px; }
  .acc-nav button { gap: 6px; min-height: 36px; padding: 7px 8px; border-radius: 7px; font-size: 11px; }
  .acc-nav svg { flex-shrink: 0; }
  .acc-content { padding: 24px; }
  .account-section-heading { align-items: flex-start; flex-direction: column; }
  .profile-avatar-editor { align-items: flex-start; padding: 16px; gap: 16px; }
  .profile-avatar-preview { width: 64px; height: 64px; }
  .addr-card { flex-direction: column; }
  .addr-actions { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 16px; }
  .account-page .modal-box { padding: 20px; }
}
@media (max-width: 420px) {
  .account-container { padding-inline: 16px; }
  .acc-content { padding: 20px; }
  .profile-avatar-editor { flex-direction: column; }
  .profile-avatar-actions { width: 100%; }
  .account-page .modal-box .btn-sg, .account-page .modal-box .btn-sg-outline { padding-inline: 16px; }
}
@media (prefers-reduced-motion: reduce) {
  .account-page *, .suc-enter-active, .suc-leave-active { transition: none; }
}
</style>
