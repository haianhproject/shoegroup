<!-- Thanh tìm kiếm, tài khoản và giỏ hàng dùng chung cho khu mua sắm. -->
<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowRight, Search, ShoppingCart, UserRound } from '@lucide/vue'
import { api } from '../../../services/apiClient'
import { cartCount, formatCurrency, showDrawer } from '../../../stores/cartStore'
import { isAuthenticated } from '../../../stores/authStore'
import { catalogSearchText, normalizeCatalogText } from '../../../utils/catalogSearch'
import BrandLogo from '../../BrandLogo.vue'

const route = useRoute()
const router = useRouter()
const catalogRoutes = ['products', 'product-list', 'category', 'brand', 'search']
const onCatalog = computed(() => catalogRoutes.includes(route.name))
const searchInput = ref(null)
const searchSuggestions = ref(null)
const searchOpen = ref(false)
const searchQuery = ref('')
const rows = ref([])
const isSearching = ref(false)
const searchFailed = ref(false)
let refreshedAt = 0

const keyword = computed(() => normalizeCatalogText(searchQuery.value))
const suggestions = computed(() => keyword.value
  ? rows.value.filter(product => product.searchText.includes(keyword.value)).slice(0, 5)
  : [])

async function loadSearchProducts() {
  if (isSearching.value || Date.now() - refreshedAt < 30_000) return
  isSearching.value = true
  searchFailed.value = false
  try {
    const result = await api.get('/products')
    const products = Array.isArray(result) ? result : result?.products ?? result?.data ?? []
    rows.value = products
      .filter(product => ![false, 0, '0'].includes(product.active ?? product.IsActive))
      .map(product => ({
        id: product.id_product ?? product.id,
        name: product.product_name ?? product.name,
        brand: product.brand_name ?? product.brand,
        image: product.image_url ?? product.image,
        price: product.sale_price || product.price || 0,
        searchText: catalogSearchText(product),
      }))
      .filter(product => product.id != null && product.name)
    refreshedAt = Date.now()
  } catch {
    searchFailed.value = true
  } finally {
    isSearching.value = false
  }
}

function closeSearch(event) {
  if (!event.currentTarget.contains(event.relatedTarget)) searchOpen.value = false
}

function dismissSearch() {
  if (!searchOpen.value) return
  searchInput.value?.focus()
  searchOpen.value = false
}

async function focusFirstSuggestion() {
  searchOpen.value = true
  await nextTick()
  searchSuggestions.value?.querySelector('a')?.focus()
}

function submitSearch() {
  const search = searchQuery.value.trim() || undefined
  searchOpen.value = false
  router.push(onCatalog.value
    ? { path: route.path, query: { ...route.query, search, q: undefined, page: undefined } }
    : { name: 'products', query: { search } })
}

watch([keyword, searchOpen], ([text, open], _, onCleanup) => {
  if (!text || !open) return
  const delay = setTimeout(loadSearchProducts, 180)
  onCleanup(() => clearTimeout(delay))
})

watch(() => route.fullPath, () => {
  searchOpen.value = false
  searchQuery.value = onCatalog.value
    ? String([route.query.search ?? route.query.q].flat().find(Boolean) ?? '')
    : ''
}, { immediate: true })
</script>

<template>
  <header class="storefront-header fixed inset-x-0 top-0">
    <div class="store-container store-nav-inner">
      <router-link to="/" class="store-header-logo" aria-label="ShoeGroup — Trang chủ">
        <BrandLogo :size="26" inverse monochrome />
      </router-link>

      <form class="store-search" role="search" @submit.prevent="submitSearch" @focusout="closeSearch" @keydown.esc.stop="dismissSearch">
        <div class="store-search-field">
          <input
            ref="searchInput" v-model="searchQuery" type="search" autocomplete="off"
            aria-label="Tìm sản phẩm" placeholder="Tìm tên giày, thương hiệu, màu sắc…"
            :aria-controls="searchOpen ? 'store-search-suggestions' : undefined"
            @focus="searchOpen = true" @click="searchOpen = true" @keydown.down.prevent="focusFirstSuggestion"
          >
          <button type="submit" aria-label="Tìm kiếm">
            <Search :size="19" :stroke-width="1.75" aria-hidden="true" />
          </button>
        </div>

        <Transition name="store-suggestions">
          <div v-if="searchOpen" id="store-search-suggestions" ref="searchSuggestions" class="store-search-suggestions">
            <p v-if="keyword && isSearching && !suggestions.length" role="status">Đang tìm sản phẩm…</p>
            <ul v-if="suggestions.length" aria-label="Sản phẩm gợi ý">
              <li v-for="product in suggestions" :key="product.id">
                <router-link :to="{ name: 'ProductDetail', params: { id: product.id } }" class="store-search-product">
                  <img v-if="product.image" :src="product.image" alt="" width="40" height="40" decoding="async">
                  <span><small v-if="product.brand">{{ product.brand }}</small><strong>{{ product.name }}</strong></span>
                  <span v-if="product.price" class="store-search-price">{{ formatCurrency(product.price) }}</span>
                </router-link>
              </li>
            </ul>
            <p v-else-if="keyword && searchFailed" role="status">Chưa tải được gợi ý. Bạn vẫn có thể tìm kiếm.</p>
            <router-link to="/products" class="store-search-browse" @click="searchOpen = false">
              Xem tất cả sản phẩm <ArrowRight :size="15" aria-hidden="true" />
            </router-link>
          </div>
        </Transition>
      </form>

      <div class="store-nav-actions">
        <button type="button" class="store-icon-button" aria-label="Giỏ hàng" @click="showDrawer">
          <ShoppingCart :size="22" :stroke-width="1.7" aria-hidden="true" />
          <span v-if="cartCount" class="store-cart-count" aria-hidden="true">{{ cartCount }}</span>
        </button>
        <router-link :to="isAuthenticated ? '/account' : '/login'" class="store-icon-button" aria-label="Tài khoản">
          <UserRound :size="22" :stroke-width="1.7" aria-hidden="true" />
        </router-link>
      </div>
    </div>
  </header>
</template>
