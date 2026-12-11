<!-- Mục đích: Trang sản phẩm, tìm kiếm, lọc, sắp xếp và phân trang. -->
<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChevronDown, ChevronLeft, ChevronRight, House, SlidersHorizontal, X } from '@lucide/vue'
import FigmaProductCard from '../components/figma/product/FigmaProductCard.vue'
import FigmaProductGrid from '../components/figma/product/FigmaProductGrid.vue'
import { api } from '../services/apiClient'
import { catalogSearchText, normalizeCatalogText as filterText } from '../utils/catalogSearch'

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

const pageSize = 8
const isActive = entry => ![false, 0, '0'].includes(entry.active)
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

async function fetchAll() {
  isLoading.value = true
  loadFailed.value = false
  try {
    const [productRows, categoryRows, brandRows, colorRows, sizeRows, materialRows] = await Promise.all([
      api.get('/products'), api.get('/categories'), api.get('/brands'),
      api.get('/colors'), api.get('/sizes'), api.get('/materials'),
    ])
    const sportByCategory = new Map(categoryRows.map(category => [
      String(category.id ?? category.id_category), (category.sport || '').trim(),
    ]))
    categories.value = categoryRows.filter(isActive).map(category => ({
      id: String(category.id ?? category.id_category),
      name: category.name ?? category.category_name,
      sport: (category.sport || '').trim(),
    }))
    brands.value = (Array.isArray(brandRows) ? brandRows : []).filter(isActive).map(brand => ({
      id: String(brand.id ?? brand.id_brand), name: brand.name ?? brand.brand_name,
    }))
    colors.value = colorRows.filter(isActive)
    sizes.value = [...new Set(sizeRows.filter(isActive).map(size => String(size.name)))]
      .sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }))
    materials.value = materialRows.filter(isActive)
    products.value = productRows.filter(isActive).map(product => ({
      id_product: product.id ?? product.id_product,
      product_name: product.name ?? product.product_name,
      price: product.price,
      sale_price: product.sale_price,
      id_category: product.category_id ?? product.id_category,
      category_name: product.category_name ?? product.category,
      sport: sportByCategory.get(String(product.category_id ?? product.id_category)) ?? '',
      is_new: product.is_new ?? product.isNew ?? product.new_arrival ?? product.is_featured ?? product.IsFeatured ?? false,
      is_featured: product.is_featured ?? product.IsFeatured ?? false,
      tag: product.tag,
      material_id: product.material_id,
      material_name: product.material_name || product.material || '',
      f_sizes: (product.sizes || []).map(String),
      f_colors: (product.colors || []).map(color => color.name ?? color.color_name ?? color.color_label ?? color).filter(Boolean),
      image_url: product.image_url,
      brand_name: product.brand_name || product.brand || '',
      id_brand: product.id_brand ?? product.brand_id ?? null,
      variants: product.variants || [],
      colors: product.colors || [],
      total_stock: product.total_stock ?? product.stock ?? null,
    }))
  } catch {
    loadFailed.value = true
  } finally {
    isLoading.value = false
  }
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

const filtered = computed(() => {
  let list = [...products.value]
  const keyword = filterText(search.value)
  if (keyword) list = list.filter(product => catalogSearchText(product).includes(keyword))
  if (category.value) list = list.filter(product => String(product.id_category) === category.value)
  if (legacyFilter.value) list = list.filter(product => {
    const content = filterText(`${product.category_name} ${product.sport} ${product.product_name}`)
    return legacyAliases.value.some(alias => content.includes(filterText(alias)))
  })
  if (selectedBrand.value) {
    list = list.filter(product => isSelectedBrand({ id: String(product.id_brand), name: product.brand_name }))
  }
  if (collection.value === 'sale') {
    list = list.filter(product => Number(product.sale_price) > 0 && Number(product.sale_price) < Number(product.price))
  }
  if (collection.value === 'new') {
    list = list.filter(product => product.is_new || product.is_featured || ['Mới', 'New'].includes(product.tag))
  }
  if (selectedSports.value.length) list = list.filter(product => selectedSports.value.includes(product.sport))
  if (selectedColors.value.length) list = list.filter(product => product.f_colors.some(color => selectedColors.value.includes(color)))
  if (selectedSizes.value.length) list = list.filter(product => product.f_sizes.some(size => selectedSizes.value.includes(size)))
  if (selectedMaterials.value.length) list = list.filter(product => selectedMaterials.value.includes(String(product.material_id)))
  if (sortBy.value === 'price-asc') list.sort((a, b) => a.price - b.price)
  else if (sortBy.value === 'price-desc') list.sort((a, b) => b.price - a.price)
  else if (sortBy.value === 'name') list.sort((a, b) => (a.product_name || '').localeCompare(b.product_name || '', 'vi'))
  else list.sort((a, b) => Number(Boolean(b.is_featured)) - Number(Boolean(a.is_featured)))
  return list
})

const totalPages = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize)))
const currentPage = computed(() => Math.min(totalPages.value, Math.max(1, Number.parseInt(first('page'), 10) || 1)))
const paginatedProducts = computed(() => {
  const start = (currentPage.value - 1) * pageSize
  return filtered.value.slice(start, start + pageSize)
})

async function updatePage(page) {
  const target = Math.min(Math.max(1, page), totalPages.value)
  await router.push({ path: route.path, query: { ...route.query, page: target === 1 ? undefined : String(target) } })
  window.scrollTo({ top: 0 })
}

onMounted(fetchAll)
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
          <h1>Sản phẩm</h1>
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
            <div v-if="brands.length" class="catalog-brands" role="group" aria-label="Thương hiệu">
              <button
                v-for="brand in brands" :key="brand.id" type="button" :aria-pressed="isSelectedBrand(brand)"
                @click="updateFilters({ brand: isSelectedBrand(brand) ? undefined : brand.id })"
              >{{ brand.name }}</button>
            </div>
          </div>

          <div v-if="activeFilters.length || (!isLoading && !loadFailed)" class="catalog-selection">
            <div v-if="activeFilters.length" class="catalog-selection-items">
              <span>Đã lọc</span>
              <button
                v-for="filter in activeFilters" :key="filter.key" type="button"
                :aria-label="'Bỏ lọc ' + filter.label" @click="filter.clear"
              ><span>{{ filter.label }}</span><X :size="13" aria-hidden="true" /></button>
            </div>
            <p v-if="!isLoading && !loadFailed" class="catalog-result-count" role="status"><strong>{{ filtered.length }}</strong> sản phẩm</p>
          </div>

          <p v-if="isLoading" class="catalog-message" role="status">Đang tải sản phẩm…</p>
          <div v-else-if="loadFailed" class="catalog-message" role="alert">
            <p>Chưa tải được sản phẩm.</p>
            <button type="button" @click="fetchAll">Thử lại</button>
          </div>
          <div v-else-if="!filtered.length" class="catalog-message">
            <p>Không tìm thấy sản phẩm.</p>
            <button v-if="hasFilters" type="button" @click="clearFilters">Xóa bộ lọc</button>
          </div>
          <FigmaProductGrid v-else class="catalog-grid">
            <FigmaProductCard v-for="product in paginatedProducts" :key="product.id_product" :product="product" />
          </FigmaProductGrid>

          <nav v-if="totalPages > 1" class="catalog-pagination" aria-label="Phân trang sản phẩm">
            <button type="button" :disabled="currentPage === 1" aria-label="Trang trước" @click="updatePage(currentPage - 1)">
              <ChevronLeft :size="17" aria-hidden="true" />
            </button>
            <button
              v-for="page in totalPages" :key="page" type="button"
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
