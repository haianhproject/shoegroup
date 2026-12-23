<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import { AlignLeft, ArrowLeft, Check, ChevronDown } from 'lucide-vue-next'
import ProductImageField from './ProductImageField.vue'
import ProductVariantsEditor from './ProductVariantsEditor.vue'
import {
  activeCategories, closeProductForm, confirmModal, db, onProductImageFile, productDirty,
  productFieldError, productForm, productNameLimit, productSaving, productTouched, requestSaveProduct,
} from '../adminStore'

const editor = ref(null)
const variants = ref(null)
const description = ref(null)
const descriptionToggle = ref(null)
const descriptionOpen = ref(false)
const excerpt = computed(() => productForm.description?.trim().replace(/\s+/g, ' ') || '')
const fields = computed(() => [
  { id: 'product-category', key: 'category_id', label: 'Danh mục', options: activeCategories.value, required: true },
  { id: 'product-brand', key: 'brand_id', label: 'Thương hiệu', options: db.brands },
  { id: 'product-material', key: 'material_id', label: 'Chất liệu', options: db.materials },
])

onMounted(() => {
  const content = editor.value.closest('.admin-content')
  if (content) content.scrollTop = 0
  if (!productForm.id && window.matchMedia('(pointer: fine)').matches)
    editor.value.querySelector('#product-name').focus({ preventScroll: true })
})

async function toggleDescription() {
  descriptionOpen.value = !descriptionOpen.value
  await nextTick()
  if (descriptionOpen.value) {
    description.value.focus({ preventScroll: true })
    description.value.scrollIntoView({ block: 'nearest' })
  } else descriptionToggle.value.focus({ preventScroll: true })
}

async function save() {
  requestSaveProduct()
  if (confirmModal.open || productSaving.value) return
  await nextTick()
  const invalid = editor.value.querySelector('.product-fields [aria-invalid="true"]')
  if (invalid) invalid.focus()
  else variants.value?.focusInvalid()
}
</script>

<template>
  <div ref="editor" class="product-editor">
    <header class="product-editor-head">
      <button @click="closeProductForm" type="button" class="btn btn-light product-back" aria-label="Quay lại danh sách sản phẩm" :disabled="productSaving">
        <ArrowLeft :size="18" aria-hidden="true" />
      </button>
      <h1>{{ productForm.id ? 'Chỉnh sửa sản phẩm' : 'Thêm sản phẩm mới' }}</h1>
      <div class="product-editor-save">
        <span v-if="productDirty" class="dirty-note" role="status">Chưa lưu thay đổi</span>
        <button v-if="productDirty" @click="closeProductForm" type="button" class="btn btn-light cancel" aria-label="Hủy thay đổi" :disabled="productSaving">Hủy</button>
        <button @click="save" :disabled="productSaving" type="button" class="btn btn-dark save" aria-label="Lưu sản phẩm">
          <Check :size="17" aria-hidden="true" /><span>{{ productSaving ? 'Đang lưu…' : 'Lưu' }}<span v-if="!productSaving" class="save-suffix"> sản phẩm</span></span>
        </button>
      </div>
    </header>

    <section class="product-overview" aria-label="Thông tin cơ bản">
      <div class="product-fields">
        <div class="product-name-field">
          <label for="product-name">Tên sản phẩm <span class="form-required" aria-hidden="true">*</span>
            <span class="name-length">{{ productForm.name.length }}/{{ productNameLimit }}</span>
          </label>
          <input id="product-name" v-model="productForm.name" @input="productTouched.name = true" type="text"
            required :maxlength="productNameLimit" class="sg-input" placeholder="Ví dụ: Giày Sneaker Classic"
            :aria-invalid="!!productFieldError('name')" :aria-describedby="productFieldError('name') ? 'product-name-error' : undefined" />
          <p v-if="productFieldError('name')" id="product-name-error" class="field-error" role="alert">{{ productFieldError('name') }}</p>
        </div>
        <div v-for="field in fields" :key="field.key" :class="{ 'product-category-field': field.required }">
          <label :for="field.id">{{ field.label }} <span v-if="field.required" class="form-required" aria-hidden="true">*</span></label>
          <select :id="field.id" v-model="productForm[field.key]" class="sg-input" :required="field.required"
            @change="productTouched[field.key] = true" :aria-invalid="!!productFieldError(field.key)"
            :aria-describedby="productFieldError(field.key) ? field.id + '-error' : undefined">
            <option value="">Chọn {{ field.label.toLowerCase() }}</option>
            <option v-for="item in field.options" :key="item.id" :value="item.id">{{ item.name }}</option>
          </select>
          <p v-if="productFieldError(field.key)" :id="field.id + '-error'" class="field-error" role="alert">{{ productFieldError(field.key) }}</p>
        </div>
        <div class="description-field">
          <button ref="descriptionToggle" type="button" class="description-toggle" @click="toggleDescription"
            :aria-expanded="descriptionOpen" aria-controls="product-description" :aria-label="descriptionOpen ? 'Thu gọn mô tả' : 'Mở mô tả'">
            <AlignLeft :size="16" aria-hidden="true" />
            <span>Mô tả</span>
            <span v-if="!descriptionOpen" class="description-preview">{{ excerpt || 'Thêm mô tả sản phẩm…' }}</span>
            <ChevronDown :size="16" class="description-chevron" aria-hidden="true" />
          </button>
          <textarea v-show="descriptionOpen" ref="description" id="product-description" v-model="productForm.description"
            rows="3" class="sg-input" aria-label="Mô tả sản phẩm" placeholder="Nhập mô tả sản phẩm…" @keydown.esc.stop="toggleDescription" />
        </div>
      </div>
      <div class="product-media">
        <ProductImageField id="product-image-url" label="Ảnh đại diện" :src="productForm.image_url"
          @change="productForm.image_url = $event" @upload="onProductImageFile" />
        <div class="product-publish">
          <label><input id="activeSwitch" v-model="productForm.active" type="checkbox" role="switch" />
            {{ productForm.active ? 'Hoạt động' : 'Ngừng hoạt động' }}</label>
          <label><input id="featSwitch" v-model="productForm.is_featured" type="checkbox" aria-label="Sản phẩm nổi bật" /> Nổi bật</label>
        </div>
      </div>
    </section>

    <ProductVariantsEditor ref="variants" />
  </div>
</template>

<style scoped>
.product-editor { container: editor / inline-size; min-width: 0; color: var(--admin-ink); }
.product-editor-head { position: sticky; top: calc(0px - var(--admin-gutter)); z-index: 10; display: flex; align-items: center; gap: 12px; padding-block: 9px 14px; margin-top: -9px; background: var(--admin-canvas); }
.product-editor-head h1 { margin: 0; font-size: var(--admin-title-size); letter-spacing: -.04em; }
.product-editor-head .btn { min-height: 38px; padding: 8px 16px; }
.product-editor-head .product-back { flex: 0 0 38px; padding: 0; color: var(--admin-ink); }
.product-editor-save { margin-left: auto; display: flex; align-items: center; gap: 9px; }
.product-editor-save .save { gap: 0; white-space: nowrap; }
.save svg { margin-right: 7px; }
.dirty-note { margin-right: 5px; color: var(--admin-muted); font-size: 12px; }
.dirty-note::before { content: ''; display: inline-block; width: 6px; height: 6px; border-radius: 50%; margin: 0 7px 2px 0; background: #bc7d28; }
.product-overview { display: grid; grid-template-columns: minmax(0, 1fr) minmax(306px, 35%); gap: 20px; align-items: start; margin-bottom: 14px; padding: 17px 20px; background: #fff; border: 1px solid var(--admin-line); border-radius: 14px; }
.product-fields { display: grid; grid-template-columns: 1.22fr 1fr 1fr; gap: 12px; min-width: 0; }
.product-fields > * { min-width: 0; }
.product-name-field, .description-field { grid-column: 1 / -1; }
.product-fields label { display: block; margin-bottom: 5px; font-size: 12px; font-weight: 600; }
.name-length { float: right; font-size: 11px; font-weight: 400; color: var(--admin-muted); font-variant-numeric: tabular-nums; }
.product-fields :is(select, input).sg-input { min-height: 38px; height: 38px; padding: 7px 10px; font-size: 13px; }
.product-fields #product-name { font-size: 14px; font-weight: 500; }
.product-fields select { text-overflow: ellipsis; }
.field-error { margin: 5px 0 0; color: var(--admin-danger); font-size: 12px; }
.product-editor :deep(:is(input, select, textarea, button, summary)) { scroll-margin-block: 78px 12px; }
.description-toggle { display: flex; align-items: center; gap: 9px; padding: 7px 10px; width: 100%; min-height: 36px; border-radius: 8px; border: 1px solid var(--admin-line); background: #fafafb; font-size: 12px; font-weight: 600; color: var(--admin-accent-dark); cursor: pointer; white-space: nowrap; }
.description-toggle:hover { background: var(--admin-accent-soft); }
.description-preview { min-width: 0; padding-left: 10px; border-left: 1px solid var(--admin-line); overflow: hidden; text-overflow: ellipsis; font-weight: 400; color: var(--admin-muted); }
.description-chevron { margin-left: auto; }
.description-toggle svg { flex: none; }
.description-toggle[aria-expanded=true] .description-chevron { transform: rotate(180deg); }
.description-field textarea { display: block; margin-top: 8px; min-height: 90px; }
.product-media { display: grid; grid-template-rows: 1fr auto; min-width: 0; gap: 16px; padding-left: 20px; border-left: 1px solid var(--admin-line); min-height: 183px; }
.product-publish { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; border-top: 1px solid var(--admin-line); padding-top: 12px; }
.product-publish label { display: flex; gap: 8px; align-items: center; margin: 0; font-size: 12px; font-weight: 500; min-height: 26px; cursor: pointer; }
#featSwitch { width: 16px; height: 16px; margin: 0; cursor: pointer; }
@container editor (max-width: 790px) {
  .product-overview { grid-template-columns: minmax(0, 1fr); gap: 15px; padding: 16px; }
  .product-media { grid-template-columns: minmax(0, 1fr) auto; grid-template-rows: auto; min-height: 0; padding: 15px 0 0; border: 0; border-top: 1px solid var(--admin-line); }
  .product-publish { flex-direction: column; justify-content: center; align-items: flex-start; border: 0; padding: 0 0 0 8px; }
  .dirty-note { font-size: 0; margin-right: 0; }
  .dirty-note::before { vertical-align: middle; margin: 0; }
}
@container editor (max-width: 560px) {
  .product-editor-head { gap: 8px; }
  .product-editor-head h1 { font-size: 18px; line-height: 1.2; }
  .product-editor-head .save { padding: 7px 10px; }
  .product-editor-save { gap: 6px; }
  .save-suffix, .cancel { display: none; }
  .product-overview { padding: 14px; }
  .product-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .product-category-field { grid-column: 1 / -1; }
  .product-media { grid-template-columns: minmax(0, 1fr); gap: 10px; }
  .product-publish { flex-direction: row; align-items: center; justify-content: space-between; padding: 0; }
}
</style>
