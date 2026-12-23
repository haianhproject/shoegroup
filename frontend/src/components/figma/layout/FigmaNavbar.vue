<!-- Thanh tìm kiếm, tài khoản và giỏ hàng dùng chung cho khu mua sắm. -->
<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowRight, Menu, X, Search, ShoppingCart, UserRound } from '@lucide/vue'
import { productsApi } from '../../../services/apiClient'
import { cartCount, formatCurrency, showDrawer } from '../../../stores/cartStore'
import { isAuthenticated } from '../../../stores/authStore'
import { normalizeCatalogText } from '../../../utils/catalogSearch'
import { effectivePrice, normalizeProduct } from '../../../composables/useProductVariants'
import ZaloChat from '../../ZaloChat.vue'
import BrandLogo from '../../BrandLogo.vue'

const route = useRoute()
const router = useRouter()
const catalogRoutes = ['products', 'product-list', 'category', 'brand', 'search']
const onCatalog = computed(() => catalogRoutes.includes(route.name))
const searchInput = ref(null)
const searchSuggestions = ref(null)
const searchOpen = ref(false)
const searchQuery = ref('')
const menuOpen = ref(false)
const menuButton = ref(null)
const links = [
  ['Tất cả giày', '/products'],
  ['Hàng mới', '/products?filter=new'],
  ['Thương hiệu', '/products#brands'],
  ['Chạy bộ', '/products?filter=running'],
  ['Bóng rổ', '/products?filter=basketball'],
  ['Sale', '/products?filter=sale'],
]
function closeMenu() {
  menuOpen.value = false
  menuButton.value?.focus()
}
const keyword = computed(() => normalizeCatalogText(searchQuery.value))
const suggestions = ref([])
const isSearching = ref(false)
const searchFailed = ref(false)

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
  suggestions.value = []
  isSearching.value = !!text && open
  searchFailed.value = false
  if (!text || !open) return
  const controller = new AbortController()
  const { signal } = controller
  const delay = setTimeout(async () => {
    try {
      const result = await productsApi.list({ q: text, limit: 5, sort: 'featured' }, { signal })
      if (signal.aborted) return
      suggestions.value = result.data.map(normalizeProduct).map(p => ({
        id: p.id, name: p.name, brand: p.brand, image: p.cover, color: p.preview?.color,
        price: effectivePrice(p.preview || p), variable: p.variablePrice,
      }))
    } catch {
      if (!signal.aborted) searchFailed.value = true
    } finally {
      if (!signal.aborted) isSearching.value = false
    }
  }, 180)
  onCleanup(() => { clearTimeout(delay); controller.abort() })
})

watch(() => route.fullPath, () => {
  menuOpen.value = false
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

      <div class="shop-links" @keydown.esc="closeMenu" @focusout="!$event.currentTarget.contains($event.relatedTarget) && (menuOpen = false)">
        <button type="button" ref="menuButton" class="store-icon-button shop-menu" aria-label="Danh mục giày"
          :aria-expanded="menuOpen" aria-controls="shop-nav" @click="menuOpen = !menuOpen">
          <X v-if="menuOpen" :size="21"/><Menu v-else :size="21"/>
        </button>
        <nav id="shop-nav" aria-label="Mua sắm" :class="{ expanded: menuOpen }">
          <router-link v-for="[name, path] in links" :key="path" :to="path" @click="menuOpen = false">{{ name }}</router-link>
        </nav>
      </div>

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
                <router-link :to="{ name: 'ProductDetail', params: { id: product.id }, query: {color: product.color} }" class="store-search-product">
                  <img v-if="product.image" :src="product.image" alt="" width="40" height="40" decoding="async">
                  <span><small v-if="product.brand">{{ product.brand }}</small><strong>{{ product.name }}</strong></span>
                  <span v-if="product.price" class="store-search-price">{{ product.variable ? 'Từ ' : '' }}{{ formatCurrency(product.price) }}</span>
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
        <ZaloChat v-if="route.name !== 'order-success'" />
      </div>
    </div>
  </header>
</template>
