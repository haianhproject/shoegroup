import { computed, ref, watch } from 'vue'
import { variantSizeLabel } from '../services/variantSize'

const active = row => ![false, 0, '0'].includes(row.active)
export const effectivePrice = v => Number(v.sale_price) > 0 && Number(v.sale_price) < Number(v.price)
  ? Number(v.sale_price) : Number(v.price)
const order = new Intl.Collator('vi', { numeric: true })

export function normalizeProduct(raw) {
  const variants = (raw.variants || []).filter(active).map(v => ({
    ...v,
    size: String(v.size ?? v.size_name ?? '').trim(),
    color: String(v.color ?? v.color_name ?? '').trim(),
    stock: Math.max(0, Number(v.stock) || 0),
    price: Number(v.price ?? raw.price),
  })).filter(v => v.price > 0)
  const colors = [...new Set(variants.map(v => v.color))].map(name => {
    const color = raw.colors?.find(c => c.name === name)
    const variant = variants.find(v => v.color === name)
    return { name, image: color?.image || variant.image || '', hex: color?.hex || variant.hex }
  })
  const available = variants.filter(v => v.stock > 0)
  const candidates = available.length ? available : variants
  const preview = variants.find(v => v.id === raw.preview_id)
    || candidates.reduce((best, v) => !best || effectivePrice(v) < effectivePrice(best) ? v : best, null)
  return {
    ...raw, variants, colors, preview,
    id_product: raw.id ?? raw.id_product, product_name: raw.name ?? raw.product_name,
    brand_name: raw.brand ?? raw.brand_name, category_name: raw.category ?? raw.category_name,
    in_stock: available.length > 0,
    cover: colors.find(c => c.name === preview?.color)?.image || raw.image_url,
    variablePrice: new Set(candidates.map(effectivePrice)).size > 1,
  }
}

// One selection model for the quick view and product page. Only an explicit size can be ordered.
export function useProductVariants(product) {
  const selectedColor = ref(null)
  const selectedSize = ref(null)
  const quantity = ref(1)
  const variants = computed(() => product.value?.variants || [])
  const colors = computed(() => product.value?.colors || [])
  const byColor = computed(() => variants.value.filter(v => v.color === selectedColor.value?.name))
  const availableSizes = computed(() => [...new Set(variants.value.map(variantSizeLabel).filter(Boolean))]
    .sort((a,b) => {
      const [x,y] = [a,b].map(label => label.replace(/^[A-Z]+\s+/, ''))
      return Number(x) - Number(y) || order.compare(x, y)
    }))
  const variantFor = size => byColor.value.find(v => variantSizeLabel(v) === size)
  const sizeStock = size => variantFor(size)?.stock || 0
  const selectedVariant = computed(() => selectedSize.value ? variantFor(selectedSize.value) : null)
  const currentPrice = computed(() => {
    const stocked = byColor.value.filter(v => v.stock > 0)
    const rows = selectedVariant.value ? [selectedVariant.value] : stocked.length ? stocked : byColor.value
    const lowest = rows.reduce((best,v) => !best || effectivePrice(v) < effectivePrice(best) ? v : best, null)
    return {
      value: lowest ? effectivePrice(lowest) : null,
      original: lowest?.price,
      variable: new Set(rows.map(effectivePrice)).size > 1,
    }
  })
  function selectColor(color) {
    selectedColor.value = color
    if (!sizeStock(selectedSize.value)) selectedSize.value = null
    quantity.value = 1
  }
  function selectSize(size) {
    if (!sizeStock(size)) return
    selectedSize.value = size
    quantity.value = 1
  }
  watch(product, row => {
    selectedSize.value = null
    selectColor(colors.value.find(c => c.name === row?.preview?.color) || colors.value[0] || null)
  }, { immediate: true, flush: 'sync' })

  function buildCartPayload() {
    const v = selectedVariant.value
    if (!v || !v.id || v.stock < quantity.value) return null
    return {
      product: { id_product: product.value.id_product ?? product.value.id,
        product_name: product.value.product_name, image_url: product.value.image_url,
        material_name: product.value.material_name, brand_name: product.value.brand_name,
        category_name: product.value.category_name, sport: product.value.sport,
        price: v.price, sale_price: effectivePrice(v) < v.price ? effectivePrice(v) : 0 },
      variantId: v.id, quantity: quantity.value, stockQuantity: v.stock,
      size: { size_name: v.size, standard: v.standard },
      color: { color_name: v.color, color_label: v.color, color_hex: selectedColor.value.hex,
        image: selectedColor.value.image || product.value.image_url },
    }
  }
  return { colors, selectedColor, selectedSize, selectedVariant, availableSizes, quantity,
    currentPrice, selectColor, selectSize, sizeStock, buildCartPayload }
}
