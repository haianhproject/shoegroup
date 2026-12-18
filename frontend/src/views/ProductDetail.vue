<!-- Mục đích: Trang chi tiết sản phẩm, chọn màu/size và thêm sản phẩm vào giỏ. -->
<script setup>
import { ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ChevronRight, House } from '@lucide/vue'
import FigmaProductCard from '../components/figma/product/FigmaProductCard.vue'
import FigmaProductGrid from '../components/figma/product/FigmaProductGrid.vue'
import { api, productsApi } from '../services/apiClient'
import ProductPicker from '../components/ProductPicker.vue'
import { normalizeProduct } from '../composables/useProductVariants'

const route = useRoute()
const product = ref(null)
const relatedProducts = ref([])
const isLoading = ref(true)
const failed = ref(false)
const retry = ref(0)

watch([() => route.params.id, () => route.query.color, retry], async ([id, color], _, cleanup) => {
  const controller = new AbortController()
  const { signal } = controller
  cleanup(() => controller.abort())
  isLoading.value = true
  failed.value = false
  product.value = null
  relatedProducts.value = []
  if (!/^\d+$/.test(id)) { isLoading.value = false; return }
  try {
    const raw = await api.get('/v2/products/' + id, { signal })
    if (signal.aborted) return
    const row = normalizeProduct(raw)
    const requested = row.colors.find(c => c.name === color)
    if (requested) row.preview = row.variants.find(v => v.color === color)
    product.value = row
  } catch (err) {
    if (!signal.aborted) failed.value = err.status !== 404
  } finally {
    if (!signal.aborted) isLoading.value = false
  }
  if (signal.aborted || !product.value) return
  try {
    const result = await productsApi.list({ categoryId: product.value.category_id, exclude: id, available: 1, limit: 4 }, { signal })
    if (!signal.aborted) relatedProducts.value = result.data
  } catch { /* Related products are optional. */ }
}, { immediate: true })
</script>

<template>
  <div class="product-detail-page min-h-screen bg-white text-[#0F172A]">
    <div v-if="isLoading" class="flex min-h-[520px] items-center justify-center gap-3" aria-live="polite">
      <span class="sg-spinner text-slate-900" aria-hidden="true"></span>
      <span class="text-sm font-semibold text-slate-500">Đang chuẩn bị sản phẩm...</span>
    </div>

    <div v-else-if="product" class="mx-auto w-full max-w-[1360px] px-4 pb-24 pt-6 sm:px-6 lg:px-10 lg:pt-8">
      <!-- Breadcrumbs -->
      <nav class="store-breadcrumb mb-6 rounded-[var(--sg-r)] border border-[var(--sg-line)] bg-[var(--sg-soft)] px-3" aria-label="Đường dẫn">
        <router-link to="/"><House :size="14" aria-hidden="true" /> Trang chủ</router-link>
        <ChevronRight :size="13" aria-hidden="true" />
        <router-link to="/products">Sản phẩm</router-link>
        <ChevronRight :size="13" aria-hidden="true" />
        <span aria-current="page">{{ product.product_name }}</span>
      </nav>

      <ProductPicker :product="product" />
      <div class="trust-line">
        <span>Cam kết chính hãng</span><span>Giao hàng toàn quốc</span><span>Trả hàng trong 14 ngày</span>
      </div>

      <!-- Related Products Section -->
      <section v-if="relatedProducts.length" class="mt-10">
        <div class="mb-8">
          <span class="text-[11px] font-bold uppercase tracking-[0.2em] text-store-primary">Gợi ý cho bạn</span>
          <h2 class="figma-display text-2xl font-bold text-slate-900 md:text-3xl mt-1">Sản phẩm liên quan</h2>
        </div>
        <FigmaProductGrid :columns="4">
          <FigmaProductCard v-for="item in relatedProducts" :key="item.id" :product="item" />
        </FigmaProductGrid>
      </section>
    </div>

    <div v-else-if="failed" class="py-24 text-center" role="alert">
      <p>Chưa tải được sản phẩm.</p>
      <button type="button" class="btn-sg-warm mt-4" @click="retry++">Thử lại</button>
    </div>
    <!-- 404 Not Found State with Vector SVG -->
    <div v-else class="mx-auto flex min-h-[520px] max-w-md flex-col items-center justify-center px-6 text-center">
      <div class="mb-6 flex h-24 w-24 items-center justify-center rounded-full bg-red-50 text-store-primary">
        <svg class="h-12 w-12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
      </div>
      <h1 class="figma-display text-2xl font-bold text-slate-900">Không tìm thấy sản phẩm</h1>
      <p class="mt-2 text-sm text-slate-500 leading-relaxed">Sản phẩm này có thể đã ngừng kinh doanh hoặc đường dẫn không còn tồn tại.</p>
      <router-link to="/products" class="btn-sg-warm mt-6 inline-block">Khám phá sản phẩm khác</router-link>
    </div>
  </div>
</template>

<style scoped>
.trust-line { display:flex; justify-content:space-around; flex-wrap:wrap; gap:10px; margin-top:28px; padding:18px; border-block:1px solid var(--sg-line); font-size:13px; color:var(--sg-primary); font-weight:600 }
@media (max-width:600px) {
  .trust-line { display:none }
  .store-breadcrumb { margin-bottom:14px }
}
</style>
