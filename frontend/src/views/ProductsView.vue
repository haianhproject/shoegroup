<!-- Mục đích: Trang sản phẩm, tìm kiếm, lọc, sắp xếp và phân trang. -->
<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChevronDown, ChevronLeft, ChevronRight, Search, SlidersHorizontal, X } from 'lucide-vue-next'
import FigmaProductCard from '../components/figma/product/FigmaProductCard.vue'
import FigmaProductGrid from '../components/figma/product/FigmaProductGrid.vue'
import { api } from '../services/apiClient'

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
const filterText = value => String(value ?? '').normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd').trim()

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
const search = computed({
  get: () => first('search') || first('q'),
  set: value => updateFilters({ search: value || undefined, q: undefined }, true),
})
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

function updateFilters(changes, replace = false) {
  const location = { path: route.path, query: { ...route.query, page: undefined, ...changes } }
  return replace ? router.replace(location) : router.push(location)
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
  if (keyword) list = list.filter(product => filterText([
    product.product_name, product.brand_name, product.category_name,
    product.sport, product.material_name, ...product.f_colors,
  ].join(' ')).includes(keyword))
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
    <div class="catalog-inner">
      <div class="catalog-header">
        <header class="catalog-heading">
          <h1>Sản phẩm</h1>
          <span v-if="!isLoading && !loadFailed" role="status">{{ filtered.length }} sản phẩm</span>
        </header>
        <div class="catalog-toolbar">
          <button
            ref="filterToggle"
            type="button"
            class="catalog-filter-toggle"
            :aria-expanded="filtersOpen"
            aria-controls="catalog-filters"
            @click="filtersOpen = !filtersOpen"
          ><SlidersHorizontal :size="16" aria-hidden="true" /> Bộ lọc <span v-if="sideFilterCount">({{ sideFilterCount }})</span></button>
          <div class="catalog-search">
            <Search :size="17" aria-hidden="true" />
            <input v-model="search" type="search" aria-label="Tìm sản phẩm" placeholder="Tìm theo tên, màu, chất liệu…">
          </div>
          <div class="catalog-sort">
            <label class="sr-only" for="product-sort">Sắp xếp</label>
            <select id="product-sort" v-model="sortBy">
              <option v-for="option in sortOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
            <ChevronDown :size="15" aria-hidden="true" />
          </div>
        </div>
      </div>

      <div class="catalog-quick-filters">
        <div class="catalog-collections" role="group" aria-label="Bộ sưu tập">
          <button
            v-for="option in collections"
            :key="option.value"
            type="button"
            :aria-pressed="option.value ? collection === option.value : !hasFilters"
            @click="setCollection(option.value)"
          >{{ option.label }}</button>
        </div>
        <div v-if="brands.length" class="catalog-brands" role="group" aria-label="Thương hiệu">
          <button
            v-for="brand in brands"
            :key="brand.id"
            type="button"
            :aria-pressed="isSelectedBrand(brand)"
            @click="updateFilters({ brand: isSelectedBrand(brand) ? undefined : brand.id })"
          >{{ brand.name }}</button>
        </div>
      </div>

      <div class="catalog-layout" :class="{ 'filters-open': filtersOpen }">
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

<style scoped>
.catalog-page { background: var(--sg-surface); }
.catalog-inner { width: min(1360px, 100% - 2 * clamp(14px, 3vw, 40px)); margin-inline: auto; padding: 23px 0 70px; }
.catalog-header { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 14px; }
.catalog-heading { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 14px; }
.catalog-heading h1 { margin: 0; font-size: clamp(34px, 4vw, 52px); line-height: 1; text-transform: uppercase; }
.catalog-heading > span { color: var(--sg-muted); font-size: 12px; }
.catalog-quick-filters { display: flex; align-items: center; gap: 13px; margin-bottom: 16px; }
.catalog-collections, .catalog-brands { display: flex; align-items: center; gap: 6px; }
.catalog-collections { flex-shrink: 0; padding-right: 13px; border-right: 1px solid var(--sg-line); }
.catalog-brands { min-width: 0; overflow-x: auto; padding-block: 4px; scrollbar-width: thin; scrollbar-color: #d9dce0 transparent; }
.catalog-quick-filters button, .catalog-size-list button, .catalog-pagination button {
  flex-shrink: 0;
  border: 1px solid var(--sg-line);
  background: #fff;
  color: var(--sg-ink);
  cursor: pointer;
}
.catalog-quick-filters button { padding: 7px 12px; border-radius: 99px; font-size: 12px; font-weight: 600; white-space: nowrap; }
.catalog-quick-filters button:hover, .catalog-size-list button:hover, .catalog-pagination button:not(:disabled):hover { border-color: var(--sg-ink); }
.catalog-quick-filters button[aria-pressed="true"], .catalog-size-list button[aria-pressed="true"] {
  background: var(--sg-red-light);
  border-color: #ebadb5;
  color: #b40019;
}
.catalog-collections button[aria-pressed="true"], .catalog-pagination button[aria-current="page"] {
  border-color: var(--sg-red);
  background: var(--sg-red);
  color: #fff;
}
.catalog-toolbar { display: flex; align-items: center; justify-content: space-between; flex: 0 1 540px; min-width: 0; gap: 10px; }
.catalog-search, .catalog-sort select, .catalog-filter-toggle {
  min-height: 40px;
  border: 1px solid var(--sg-line);
  border-radius: 9px;
  background: #fff;
  font-size: 12px;
}
.catalog-search { display: flex; align-items: center; flex: 1; min-width: 0; max-width: 390px; padding-inline: 11px; gap: 8px; }
.catalog-search svg { color: var(--sg-muted); flex-shrink: 0; }
.catalog-search input { min-width: 0; width: 100%; padding-block: 8px; border: 0; background: transparent; outline: 0; }
.catalog-search:focus-within { border-color: var(--sg-ink); }
.catalog-sort { position: relative; flex-shrink: 0; }
.catalog-sort select { appearance: none; min-width: 148px; padding: 6px 30px 6px 11px; font-weight: 600; cursor: pointer; }
.catalog-sort svg { position: absolute; right: 10px; top: 50%; transform: translateY(-50%); pointer-events: none; }
.catalog-filter-toggle { display: none; align-items: center; gap: 5px; padding-inline: 10px; white-space: nowrap; cursor: pointer; }
.catalog-filter-toggle[aria-expanded="true"] { background: var(--sg-red-light); color: #b40019; border-color: #ebadb5; }
.catalog-layout { display: grid; grid-template-columns: minmax(182px, 218px) minmax(0, 1fr); gap: clamp(18px, 2.2vw, 30px); align-items: start; }
.catalog-filters {
  align-self: start;
  position: sticky;
  top: calc(var(--sg-header-height) + 12px);
  max-height: calc(100dvh - var(--sg-header-height) - 24px);
  overflow-y: auto;
  scrollbar-width: thin;
  overscroll-behavior-y: contain;
  border: 1px solid var(--sg-line);
  border-radius: 12px;
  padding: 0 13px;
  font-size: 12px;
}
.catalog-filter-heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px; padding-block: 12px; }
.catalog-filter-heading h2 { margin: 0; font: inherit; font-size: 15px; font-weight: 700; }
.catalog-filter-heading button, .catalog-message button { color: #b40019; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
.catalog-group-filter { display: flex; align-items: center; gap: 6px; border-radius: 6px; background: var(--sg-red-light); padding: 6px 7px; color: #b40019; text-align: left; cursor: pointer; margin-bottom: 8px; }
.catalog-group-filter svg { flex-shrink: 0; }
.catalog-filters details { border-top: 1px solid var(--sg-line); }
.catalog-filters summary { display: flex; align-items: center; gap: 4px; list-style: none; padding-block: 11px; cursor: pointer; font-weight: 650; }
.catalog-filters summary::-webkit-details-marker { display: none; }
.catalog-filters summary > svg { margin-left: auto; flex-shrink: 0; color: var(--sg-muted); }
.catalog-filters details[open] summary > svg { rotate: 180deg; }
.catalog-filters details[open] { padding-bottom: 9px; }
.catalog-option { display: flex; align-items: center; gap: 6px; min-height: 32px; overflow-wrap: anywhere; cursor: pointer; }
.catalog-option input { accent-color: var(--sg-red); flex-shrink: 0; }
.catalog-color { width: 13px; height: 13px; flex-shrink: 0; border: 1px solid #0003; border-radius: 50%; }
.catalog-size-list { display: flex; flex-wrap: wrap; gap: 5px; }
.catalog-size-list button { min-height: 31px; min-width: 36px; padding-inline: 5px; border-radius: 6px; }
.catalog-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; }
.catalog-results { min-width: 0; }
.catalog-message { padding: 35px 6px; text-align: center; color: var(--sg-muted); font-size: 13px; }
.catalog-message button { margin-top: 7px; }
.catalog-pagination { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin-top: 28px; }
.catalog-pagination button { display: grid; place-items: center; min-width: 36px; height: 36px; padding-inline: 7px; border-radius: 8px; font-size: 12px; font-weight: 650; }
.catalog-pagination button:disabled { opacity: .38; cursor: default; }

@media (min-width: 1280px) {
  .catalog-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
@media (max-width: 899px) {
  .catalog-header { display: grid; gap: 12px; }
  .catalog-layout { display: block; }
  .catalog-layout.filters-open { display: grid; grid-template-columns: clamp(120px, 37%, 202px) minmax(0, 1fr); gap: 10px; }
  .catalog-filters { display: none; padding-inline: 9px; }
  .filters-open > .catalog-filters { display: block; }
  .catalog-filter-toggle { display: inline-flex; }
  .catalog-toolbar { flex-wrap: wrap; }
  .catalog-search { max-width: none; }
  .filters-open .catalog-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 609px) {
  .catalog-inner { padding-top: 17px; }
  .catalog-quick-filters { flex-direction: column; align-items: stretch; gap: 4px; }
  .catalog-collections { border-right: 0; padding-right: 0; }
  .catalog-search { flex-basis: 100%; order: -1; }
  .catalog-sort { margin-left: auto; }
  .catalog-quick-filters { margin-bottom: 12px; }
  .catalog-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 11px; }
  .filters-open .catalog-grid { grid-template-columns: minmax(0, 1fr); }
}
</style>
