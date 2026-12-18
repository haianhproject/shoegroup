<!-- Mục đích: Trang sản phẩm, tìm kiếm, lọc, sắp xếp và phân trang. -->
<script setup>
import { computed, nextTick, watch, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChevronDown, ChevronLeft, ChevronRight, House, SlidersHorizontal, X } from '@lucide/vue'
import FigmaProductCard from '../components/figma/product/FigmaProductCard.vue'
import FigmaProductGrid from '../components/figma/product/FigmaProductGrid.vue'
import { productsApi } from '../services/apiClient'
import { variantSizeLabel } from '../services/variantSize'
import { normalizeCatalogText as filterText } from '../utils/catalogSearch'

const route = useRoute()
const router = useRouter()
const products = ref([])
const categories = ref([])
const brands = ref([])
const colors = ref([])
const sizes = ref([])
const materials = ref([])
const isLoading = ref(true)
const loadFailed = ref(false)
const filtersOpen = ref(false)
const filterToggle = ref(null)

const pageSize = 9
const sports = computed(() => [...new Set(categories.value.map(category => category.sport).filter(Boolean))])
const collections = [
  { value: '', label: 'Tất cả' },
  { value: 'sale', label: 'Sale' },
  { value: 'new', label: 'Hàng mới' },
]
const sortOptions = [
  { value: 'featured', label: 'Nổi bật' },
  { value: 'price-asc', label: 'Giá thấp đến cao' },
  { value: 'price-desc', label: 'Giá cao đến thấp' },
  { value: 'name', label: 'Tên A–Z' },
]
const sportAliases = {
  running: ['running', 'chay bo'],
  basketball: ['basketball', 'bong ro'],
  training: ['training', 'gym', 'tap'],
  lifestyle: ['lifestyle', 'sneaker'],
  football: ['football', 'bong da'],
  tennis: ['tennis'],
}

const total = ref(0)
const currentPage = ref(1)
const retry = ref(0)
let facets
async function loadFacets() {
  if (facets) return
  const data = await productsApi.facets()
  categories.value = data.categories.map(c => ({ ...c, id: String(c.id) }))
  brands.value = data.brands.map(b => ({ ...b, id: String(b.id) }))
  colors.value = data.colors
  materials.value = data.materials
  const mixedStandards = new Set(data.sizes.map(size => size.standard)).size > 1
  sizes.value = [...new Set(data.sizes.map(size => mixedStandards
    ? variantSizeLabel({ size: size.name, standard: size.standard }) : String(size.name)))]
    .sort((a,b) => a.localeCompare(b, 'vi', { numeric: true }))
  facets = data
}

const values = key => [route.query[key]].flat().filter(Boolean)
const first = key => values(key)[0] || ''
const category = computed(() => /^\d+$/.test(first('category')) ? first('category') : '')
const collection = computed(() => ['sale', 'new'].includes(first('filter')) ? first('filter') : '')
const legacyFilter = computed(() => {
  const filter = first('filter')
  return (collection.value || filter === 'all' ? '' : filter) || (category.value ? '' : first('category'))
})
const legacyAliases = computed(() => sportAliases[legacyFilter.value] || [legacyFilter.value])
const selectedBrand = computed(() => first('brand'))
const selectedSports = computed(() => values('sport'))
const selectedColors = computed(() => values('color'))
const selectedSizes = computed(() => values('size'))
const selectedMaterials = computed(() => values('material'))
const search = computed(() => first('search') || first('q'))
const sortBy = computed({
  get: () => sortOptions.find(option => option.value === first('sort'))?.value || 'featured',
  set: value => updateFilters({ sort: value === 'featured' ? undefined : value }),
})
const selectedGroup = computed(() => {
  if (category.value) return categories.value.find(row => row.id === category.value)?.name || `Nhóm #${category.value}`
  if (legacyFilter.value) {
    return sports.value.find(sport => legacyAliases.value.some(alias => filterText(sport).includes(filterText(alias)))) || legacyFilter.value
  }
  return ''
})
const sideFilterCount = computed(() => selectedSports.value.length + selectedColors.value.length +
  selectedSizes.value.length + selectedMaterials.value.length + Number(Boolean(selectedGroup.value)))
const hasFilters = computed(() => Boolean(collection.value || selectedBrand.value || search.value || sideFilterCount.value))
const collectionLabel = computed(() => collections.find(option => option.value === collection.value)?.label)
const brandLabel = computed(() => selectedBrand.value
  ? brands.value.find(isSelectedBrand)?.name ?? (isLoading.value ? '' : 'Thương hiệu đã chọn')
  : '')
const breadcrumbContext = computed(() => search.value ? 'Kết quả tìm kiếm'
  : brandLabel.value || selectedGroup.value
    || (selectedSports.value.length === 1 ? selectedSports.value[0] : '')
    || (collection.value ? collectionLabel.value : ''))

const activeFilters = computed(() => [
  ...(search.value ? [{ key: 'search', label: 'Từ khóa: ' + search.value, clear: () => updateFilters({ search: undefined, q: undefined }) }] : []),
  ...(collection.value ? [{ key: 'collection', label: collectionLabel.value, clear: () => updateFilters({ filter: undefined }) }] : []),
  ...(brandLabel.value ? [{ key: 'brand', label: brandLabel.value, clear: () => updateFilters({ brand: undefined }) }] : []),
  ...(selectedGroup.value ? [{ key: 'category', label: selectedGroup.value, clear: removeGroup }] : []),
  ...[
    ['sport', selectedSports.value, value => value],
    ['color', selectedColors.value, value => value],
    ['size', selectedSizes.value, value => 'Cỡ ' + value],
    ['material', selectedMaterials.value, value => materials.value.find(row => String(row.id) === value)?.name || 'Chất liệu đã chọn'],
  ].flatMap(([key, options, label]) => options.map(value => ({
    key: key + ':' + value,
    label: label(value),
    clear: () => updateFilters({ [key]: options.filter(option => option !== value) }),
  }))),
])

function updateFilters(changes) {
  return router.push({ path: route.path, query: { ...route.query, page: undefined, ...changes } })
}

function clearFilters() {
  updateFilters({
    filter: undefined, brand: undefined, category: undefined, sport: undefined,
    color: undefined, size: undefined, material: undefined, search: undefined, q: undefined,
  })
}

function setCollection(value) {
  if (!value) {
    clearFilters()
    return
  }
  const changes = { filter: value }
  // Giữ bộ môn khi đổi Sale/Hàng mới từ liên kết cũ dùng query filter.
  if (legacyFilter.value && !category.value && sports.value.includes(selectedGroup.value)) {
    changes.sport = [...new Set([...selectedSports.value, selectedGroup.value])]
    changes.category = undefined
  }
  updateFilters(changes)
}

function toggleFacet(key, rawValue) {
  const value = String(rawValue)
  const selected = values(key)
  const next = selected.includes(value) ? selected.filter(item => item !== value) : [...selected, value]
  const changes = { [key]: next.length ? next : undefined }
  if (key === 'sport' && selectedGroup.value) {
    changes.category = undefined
    changes.filter = collection.value || undefined
  }
  updateFilters(changes)
}

function isSelectedBrand(brand) {
  return selectedBrand.value === brand.id || filterText(selectedBrand.value) === filterText(brand.name)
}

function removeGroup() {
  updateFilters({ category: undefined, filter: collection.value || undefined })
}

async function closeFilters() {
  filtersOpen.value = false
  await nextTick()
  filterToggle.value?.focus()
}

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))
const pages = computed(() => {
  const start = Math.max(1, Math.min(currentPage.value - 2, totalPages.value - 4))
  return Array.from({length: Math.min(5,totalPages.value)}, (_,i) => start + i)
})
watch(() => route.hash, hash => {
  if (hash === '#brands') filtersOpen.value = false
})

watch([() => route.fullPath.split('#')[0], retry], async (_, previous, cleanup) => {
  const controller = new AbortController()
  const { signal } = controller
  cleanup(() => controller.abort())
  isLoading.value = true
  loadFailed.value = false
  try {
    await loadFacets()
    if (signal.aborted) return
    const brand = brands.value.find(isSelectedBrand)
    if (selectedBrand.value && !brand) {
      products.value = []
      total.value = 0
      currentPage.value = 1
      return
    }
    const namedGroup = legacyFilter.value && sports.value.includes(selectedGroup.value)
    const params = {
      page: Math.min(100000, Math.max(1, parseInt(first('page'),10) || 1)),
      limit: pageSize, sort: sortBy.value, categoryId: category.value,
      brandId: brand?.id,
      sport: namedGroup ? [selectedGroup.value] : selectedSports.value,
      q: search.value || (namedGroup ? '' : legacyFilter.value),
      filter: collection.value, color: selectedColors.value, size: selectedSizes.value,
      material: selectedMaterials.value,
    }
    const result = await productsApi.list(params, { signal })
    if (signal.aborted) return
    products.value = result.data
    total.value = result.pagination.total
    currentPage.value = result.pagination.page
  } catch {
    if (!signal.aborted) loadFailed.value = true
  } finally {
    if (!signal.aborted) isLoading.value = false
  }
}, { immediate: true })

async function updatePage(page) {
  const target = Math.min(Math.max(1, page), totalPages.value)
  await router.push({ path: route.path, query: { ...route.query, page: target === 1 ? undefined : String(target) } })
  window.scrollTo({ top: 0 })
}
</script>

<template>
  <div class="catalog-page">
    <div class="store-breadcrumb-bar">
      <nav class="store-container store-breadcrumb" aria-label="Đường dẫn">
        <router-link to="/"><House :size="15" aria-hidden="true" /> Trang chủ</router-link>
        <ChevronRight :size="13" aria-hidden="true" />
        <template v-if="breadcrumbContext">
          <router-link to="/products">Sản phẩm</router-link>
          <ChevronRight :size="13" aria-hidden="true" />
          <span aria-current="page">{{ breadcrumbContext }}</span>
        </template>
        <span v-else aria-current="page">Sản phẩm</span>
      </nav>
    </div>
    <div class="store-container catalog-inner">
      <div class="catalog-layout" :class="{ 'filters-open': filtersOpen }">
        <header class="catalog-header">
          <h1>Sản phẩm <span v-if="!isLoading && !loadFailed" class="catalog-result-count" role="status">({{ total }})</span></h1>
          <div class="catalog-toolbar">
            <button
              ref="filterToggle" type="button" class="catalog-filter-toggle"
              :aria-expanded="filtersOpen" aria-controls="catalog-filters"
              @click="filtersOpen = !filtersOpen"
            ><SlidersHorizontal :size="16" aria-hidden="true" /> Bộ lọc <span v-if="sideFilterCount">({{ sideFilterCount }})</span></button>
            <div class="catalog-sort">
              <label for="product-sort">Sắp xếp</label>
              <div>
                <select id="product-sort" v-model="sortBy">
                  <option v-for="option in sortOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                </select>
                <ChevronDown :size="15" aria-hidden="true" />
              </div>
            </div>
          </div>
        </header>
        <aside id="catalog-filters" class="catalog-filters" aria-label="Bộ lọc sản phẩm" @keydown.esc="filtersOpen && closeFilters()">
          <div class="catalog-filter-heading">
            <h2>Bộ lọc</h2>
            <button v-if="hasFilters" type="button" @click="clearFilters">Xóa lọc</button>
          </div>
          <button v-if="selectedGroup" type="button" class="catalog-group-filter" :aria-label="'Bỏ lọc ' + selectedGroup" @click="removeGroup">
            {{ selectedGroup }} <X :size="14" aria-hidden="true" />
          </button>

          <details name="catalog-facets" v-if="sports.length" open>
            <summary>Bộ môn <span v-if="selectedSports.length">({{ selectedSports.length }})</span><ChevronDown :size="15" aria-hidden="true" /></summary>
            <label v-for="sport in sports" :key="sport" class="catalog-option">
              <input type="checkbox" :checked="selectedSports.includes(sport)" @change="toggleFacet('sport', sport)">
              {{ sport }}
            </label>
          </details>

          <details name="catalog-facets" v-if="sizes.length">
            <summary>Kích cỡ <span v-if="selectedSizes.length">({{ selectedSizes.length }})</span><ChevronDown :size="15" aria-hidden="true" /></summary>
            <div class="catalog-size-list">
              <button v-for="size in sizes" :key="size" type="button" :aria-pressed="selectedSizes.includes(size)" :aria-label="'Cỡ ' + size" @click="toggleFacet('size', size)">{{ size }}</button>
            </div>
          </details>

          <details name="catalog-facets" v-if="colors.length">
            <summary>Màu sắc <span v-if="selectedColors.length">({{ selectedColors.length }})</span><ChevronDown :size="15" aria-hidden="true" /></summary>
            <label v-for="color in colors" :key="color.id" class="catalog-option">
              <input type="checkbox" :checked="selectedColors.includes(color.name)" @change="toggleFacet('color', color.name)">
              <span class="catalog-color" :style="{ backgroundColor: color.hex || '#e4e4e7' }" aria-hidden="true"></span>{{ color.name }}
            </label>
          </details>

          <details name="catalog-facets" v-if="materials.length">
            <summary>Chất liệu <span v-if="selectedMaterials.length">({{ selectedMaterials.length }})</span><ChevronDown :size="15" aria-hidden="true" /></summary>
            <label v-for="material in materials" :key="material.id" class="catalog-option">
              <input type="checkbox" :checked="selectedMaterials.includes(String(material.id))" @change="toggleFacet('material', material.id)">
              {{ material.name }}
            </label>
          </details>
          <button type="button" class="apply-filters" @click="closeFilters">Xem kết quả</button>
        </aside>

        <section class="catalog-results" aria-label="Kết quả sản phẩm" :aria-busy="isLoading">
          <div class="catalog-quick-filters">
            <div class="catalog-collections" role="group" aria-label="Bộ sưu tập">
              <button
                v-for="option in collections" :key="option.value" type="button"
                :aria-pressed="option.value ? collection === option.value : !hasFilters"
                @click="setCollection(option.value)"
              >{{ option.label }}</button>
            </div>
            <div v-if="brands.length" id="brands" class="catalog-brands" role="group" aria-label="Thương hiệu">
              <button
                v-for="brand in brands" :key="brand.id" type="button" :aria-pressed="isSelectedBrand(brand)"
                @click="updateFilters({ brand: isSelectedBrand(brand) ? undefined : brand.id })"
              >{{ brand.name }}</button>
            </div>
          </div>

          <div v-if="activeFilters.length" class="catalog-selection">
            <div class="catalog-selection-items">
              <span>Đã lọc</span>
              <button
                v-for="filter in activeFilters" :key="filter.key" type="button"
                :aria-label="'Bỏ lọc ' + filter.label" @click="filter.clear"
              ><span>{{ filter.label }}</span><X :size="13" aria-hidden="true" /></button>
            </div>
          </div>

          <p v-if="isLoading" class="catalog-message" role="status">Đang tải sản phẩm…</p>
          <div v-else-if="loadFailed" class="catalog-message" role="alert">
            <p>Chưa tải được sản phẩm.</p>
            <button type="button" @click="retry++">Thử lại</button>
          </div>
          <div v-else-if="!total" class="catalog-message">
            <p>Không tìm thấy sản phẩm.</p>
            <button v-if="hasFilters" type="button" @click="clearFilters">Xóa bộ lọc</button>
          </div>
          <FigmaProductGrid v-else class="catalog-grid">
            <FigmaProductCard v-for="product in products" :key="product.id" :product="product" />
          </FigmaProductGrid>

          <nav v-if="!loadFailed && !isLoading && totalPages > 1" class="catalog-pagination" aria-label="Phân trang sản phẩm">
            <button type="button" :disabled="currentPage === 1" aria-label="Trang trước" @click="updatePage(currentPage - 1)">
              <ChevronLeft :size="17" aria-hidden="true" />
            </button>
            <button
              v-for="page in pages" :key="page" type="button"
              :aria-current="page === currentPage ? 'page' : undefined" @click="updatePage(page)"
            >{{ page }}</button>
            <button type="button" :disabled="currentPage === totalPages" aria-label="Trang sau" @click="updatePage(currentPage + 1)">
              <ChevronRight :size="17" aria-hidden="true" />
            </button>
          </nav>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped src="../assets/catalog.css"></style>
