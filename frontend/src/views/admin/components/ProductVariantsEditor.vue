<script setup>
import { computed, nextTick, ref } from 'vue'
import { ChevronDown, Image as ImageIcon, Plus, Trash2, X } from 'lucide-vue-next'
import ProductImageField from './ProductImageField.vue'
import {
  db, productForm, productFormVariantCount, productFormStockTotal, productFormColorCount,
  colorStockTotal, colorDraft, colorImageDraft, onColorDraftImageFile, addColor, removeColor,
  setColorActive, changeColor, setColorImage, onColorImageFile, addPendingVariants,
  availableVariantSizes, availableSizesForColor, variantAdditionFieldError, variantFieldError,
  removeDraftVariant, changeVariantSize,
} from '../adminStore'

const panel = ref(null)
const i = ref(0)
const c = computed(() => productForm.colors[i.value])
const addingColor = ref(false)
const editingColor = ref(false)
const newColorSelect = ref(null)
const sizePicker = ref(null)
const activeColors = computed(() => db.colors.filter(item => item.active))
const colorOptions = computed(() => activeColors.value.filter(item =>
  !productForm.colors.some(color => color.name === item.name)))
const allActive = computed(() => productForm.active && c.value?.variants.every(v => v.active !== false))
const partlyActive = computed(() => productForm.active && !allActive.value && c.value?.variants.some(v => v.active !== false))

function selectColor(index) {
  i.value = index
  editingColor.value = false
  addingColor.value = false
}
async function toggleAdd() {
  addingColor.value = !addingColor.value
  editingColor.value = false
  if (addingColor.value) {
    await nextTick()
    newColorSelect.value?.focus()
  }
}
async function createColor() {
  const count = productForm.colors.length
  addColor()
  if (productForm.colors.length === count) return
  selectColor(count)
  await nextTick()
  sizePicker.value?.querySelector('input[type="number"]')?.focus({ preventScroll: true })
}

function showSizes(event) {
  const details = event.currentTarget
  if (details.open && details.isConnected) details.scrollIntoView({ block: 'nearest' })
}

async function addSizes() {
  if (!addPendingVariants(i.value)) return
  await nextTick()
  panel.value?.querySelector('.variant-editor-table tbody tr:last-child')?.scrollIntoView({ block: 'nearest' })
}

function discardColor() {
  removeColor(i.value)
  selectColor(Math.max(0, i.value - 1))
}

function invalidColor(color) {
  return color.addition.selection_error || color.variants.some(row =>
    ['size', 'price', 'stock'].some(key => variantFieldError(row, key)))
}

// Khi lưu, mở đúng màu và trường đang lỗi, kể cả khi màu đó bị ẩn.
async function focusInvalid() {
  if (!c.value) return newColorSelect.value?.focus()
  const index = productForm.colors.findIndex(invalidColor)
  if (index >= 0) selectColor(index)
  await nextTick()
  if (c.value.addition.selection_error || !productFormVariantCount.value) {
    sizePicker.value.open = true
    const invalid = sizePicker.value.querySelector('input[aria-invalid=true]')
    const choice = sizePicker.value.querySelector('input[type=checkbox]')
    const target = invalid || choice || sizePicker.value.querySelector('select')
    target?.focus({ preventScroll: true })
    sizePicker.value.scrollIntoView({block: 'nearest'})
  } else {
    panel.value.querySelector('.variant-editor-table [aria-invalid=true]')?.focus()
  }
}
defineExpose({ focusInvalid })
</script>

<template>
  <section ref="panel" class="variant-panel" aria-labelledby="variant-title">
    <div class="variant-heading">
      <h2 id="variant-title">Biến thể sản phẩm</h2>
      <div class="variant-summary">
        <span>{{ productFormColorCount }} màu</span>
        <span>{{ productFormVariantCount }} biến thể</span>
        <span>Tổng tồn <b>{{ productFormStockTotal }}</b></span>
      </div>
      <button v-if="c" type="button" class="btn btn-light btn-sm add-color-toggle" @click="toggleAdd"
        :aria-expanded="addingColor" :disabled="!addingColor && !colorOptions.length">
        <X v-if="addingColor" :size="15" aria-hidden="true" /><Plus v-else :size="15" aria-hidden="true" />
        {{ addingColor ? 'Đóng' : 'Thêm màu' }}
      </button>
    </div>

    <div v-if="!c || addingColor" class="color-fields new-color">
      <div>
        <label for="new-color">Màu sắc</label>
        <select id="new-color" ref="newColorSelect" v-model="colorDraft" class="sg-input">
          <option value="">Chọn màu</option>
          <option v-for="item in colorOptions" :key="item.id" :value="item.id">{{ item.name }}</option>
        </select>
      </div>
      <ProductImageField id="new-color-image" compact label="Ảnh của màu" :src="colorImageDraft"
        @change="colorImageDraft = $event" @upload="onColorDraftImageFile" />
      <button class="btn btn-dark" type="button" @click="createColor"><Plus :size="16" aria-hidden="true" /> Thêm màu</button>
    </div>

    <div v-if="c" :key="c.id" class="color-editor">
      <div class="color-toolbar">
        <div class="color-options" role="group" aria-label="Chọn màu để sửa biến thể">
          <button v-for="(color, index) in productForm.colors" :key="color.id" type="button"
            :aria-pressed="index === i" :class="{ 'has-error': invalidColor(color) }" @click="selectColor(index)"
            :title="color.name + ' · ' + color.variants.length + ' kích cỡ · Tồn ' + colorStockTotal(color)">
            <span class="swatch" :style="{ backgroundColor: color.hex }"></span>
            {{ color.name }} <span class="color-count">{{ color.variants.length }}<span class="sr-only"> kích cỡ</span></span>
          </button>
        </div>
        <div class="color-controls">
          <label v-if="c.variants.length" class="color-status">
            <input type="checkbox" role="switch" :checked="allActive" :indeterminate="partlyActive"
              :disabled="!productForm.active" @change="setColorActive(i, $event.target.checked)" :aria-label="'Hoạt động màu ' + c.name">
            {{ allActive ? 'Hoạt động' : partlyActive ? 'Một phần' : 'Ngừng hoạt động' }}
          </label>
          <button class="btn btn-sm btn-light edit-color" type="button" :aria-expanded="editingColor" @click="editingColor = !editingColor">
            <img v-if="c.image" :src="c.image" alt="" @error="$event.target.hidden = true" @load="$event.target.hidden = false" />
            <ImageIcon v-else :size="15" aria-hidden="true" /> Ảnh &amp; màu
          </button>
          <button v-if="!c.variants.some(v => v.id)" type="button" class="remove-color" @click="discardColor"
            title="Bỏ màu chưa lưu" :aria-label="'Bỏ màu chưa lưu ' + c.name"><Trash2 :size="16" aria-hidden="true" /></button>
        </div>
      </div>
      <div v-if="editingColor" class="color-fields">
        <div>
          <label for="selected-color">Đổi màu</label>
          <select :value="c.id" @change="changeColor(i, $event.target.value)" id="selected-color" class="sg-input">
            <option :value="c.id">{{ c.name }}</option>
            <option v-for="col in colorOptions" :key="col.id" :value="col.id">{{ col.name }}</option>
          </select>
        </div>
        <ProductImageField id="color-image" compact :label="'Ảnh biến thể ' + c.name" :src="c.image"
          @change="setColorImage(i, $event)" @upload="onColorImageFile($event, i)" />
      </div>
      <details ref="sizePicker" class="variant-size-picker" @toggle="showSizes"
        :open="!c.variants.length || !!c.addition.selection_error || !!c.addition.size_ids.length || c.addition.attempted">
        <summary>Thêm kích cỡ <ChevronDown :size="15" aria-hidden="true" /></summary>
        <div class="variant-add-fields">
          <label>Hệ kích cỡ<select v-model="c.addition.standard" @change="c.addition.size_ids=[];c.addition.selection_error=''" class="sg-input" :aria-label="'Hệ kích cỡ thêm cho '+c.name"><option>EU</option><option>US</option><option>UK</option></select></label>
          <label>Giá mỗi biến thể mới (₫) <span class="form-required" aria-hidden="true">*</span><input v-model.number="c.addition.price" @blur="c.addition.touched.price=true" type="number" min="1" max="1000000000000" step="1" class="sg-input" :aria-label="'Giá biến thể thêm mới '+c.name" :aria-invalid="!!variantAdditionFieldError(c,'price')" :aria-describedby="'variant-add-price-error-'+i"><span v-if="variantAdditionFieldError(c,'price')" :id="'variant-add-price-error-'+i" class="variant-field-error" role="alert">{{ variantAdditionFieldError(c,'price') }}</span></label>
          <label>Tồn mỗi biến thể mới <span class="form-required" aria-hidden="true">*</span><input v-model.number="c.addition.stock" @blur="c.addition.touched.stock=true" type="number" min="0" max="1000000" step="1" class="sg-input" :aria-label="'Tồn biến thể thêm mới '+c.name" :aria-invalid="!!variantAdditionFieldError(c,'stock')" :aria-describedby="'variant-add-stock-error-'+i"><span v-if="variantAdditionFieldError(c,'stock')" :id="'variant-add-stock-error-'+i" class="variant-field-error" role="alert">{{ variantAdditionFieldError(c,'stock') }}</span></label>
        </div>
        <div class="variant-add-sizes" role="group" :aria-label="'Kích cỡ chưa có của '+c.name">
          <label v-for="size in availableSizesForColor(c)" :key="size.id" class="variant-size-choice" :class="{ 'is-selected':c.addition.size_ids.includes(size.id) }">
            <input v-model="c.addition.size_ids" :value="size.id" @change="c.addition.selection_error=''" type="checkbox" :aria-label="'Thêm '+size.standard+' '+size.name+' cho '+c.name">{{ size.standard }} {{ size.name }}
          </label>
          <span v-if="!availableSizesForColor(c).length" class="text-sm text-gray-600">Không còn kích cỡ {{ c.addition.standard }} hoạt động chưa có trong màu này.</span>
        </div>
        <p v-if="variantAdditionFieldError(c,'sizes')" class="variant-field-error" role="alert">{{ variantAdditionFieldError(c,'sizes') }}</p>
        <div class="variant-add-actions">
          <span v-if="c.addition.size_ids.length" class="text-xs text-gray-600" role="status">Đã chọn {{ c.addition.size_ids.length }} kích cỡ</span>
          <button type="button" @click="addSizes" :disabled="!availableSizesForColor(c).length" class="btn btn-sm btn-dark">
            <Plus :size="15" aria-hidden="true" /> Thêm biến thể<span v-if="c.addition.size_ids.length"> ({{ c.addition.size_ids.length }})</span>
          </button>
        </div>
      </details>
        <table v-if="c.variants?.length" class="variant-editor-table" :aria-label="'Biến thể màu '+ c.name">
          <colgroup><col class="variant-col-sku"><col class="variant-col-size"><col class="variant-col-price"><col class="variant-col-stock"><col class="variant-col-state"><col class="variant-col-remove"></colgroup>
          <thead><tr><th scope="col">SKU</th><th scope="col">Kích cỡ</th><th scope="col">Giá bán (VNĐ) <span class="form-required" aria-hidden="true">*</span></th><th scope="col">Tồn kho <span class="form-required" aria-hidden="true">*</span></th><th scope="col">Trạng thái</th><th scope="col"><span class="sr-only">Bỏ dòng mới</span></th></tr></thead>
          <tbody><tr v-for="sv in c.variants" :key="sv.id || sv.size_id || sv.size">
            <td data-label="SKU" class="variant-sku-cell"><span>{{ sv.sku || (productForm.id ? 'SKU-'+productForm.id+'-C'+c.id+'-S'+sv.size_id : 'Tự sinh khi lưu') }}</span><span v-if="!sv.id" class="variant-new-badge">Mới</span></td>
            <td data-label="Kích cỡ"><select :value="sv.size_id" @change="changeVariantSize(i,sv,$event.target.value,$event)" class="sg-input" :aria-invalid="!!variantFieldError(sv,'size')" :aria-label="'Kích cỡ '+(sv.sku || c.name+' '+sv.size)">
              <option v-if="!availableVariantSizes.some(s=>String(s.id)===String(sv.size_id))" :value="sv.size_id">{{ sv.standard || 'EU' }} {{ sv.size }}</option>
              <option v-for="s in availableVariantSizes" :key="s.id" :value="s.id" :disabled="c.variants.some(v=>v!==sv && String(v.size_id)===String(s.id))">{{ s.standard }} {{ s.name }}</option>
            </select><p v-if="variantFieldError(sv,'size')" class="text-xs text-red-600 mt-1 mb-0" role="alert">{{ variantFieldError(sv,'size') }}</p></td>
            <td data-label="Giá bán (VNĐ) *"><input v-model.number="sv.price" @blur="sv.touched={...sv.touched,price:true}" :aria-invalid="!!variantFieldError(sv,'price')" type="number" min="1" max="1000000000000" step="1" required class="sg-input" :aria-label="'Giá '+c.name+' '+sv.size"><p v-if="variantFieldError(sv,'price')" class="text-xs text-red-600 mt-1 mb-0" role="alert">{{ variantFieldError(sv,'price') }}</p></td>
            <td data-label="Tồn kho *"><input v-model.number="sv.stock" @blur="sv.touched={...sv.touched,stock:true}" :aria-invalid="!!variantFieldError(sv,'stock')" type="number" min="0" max="1000000" step="1" required class="sg-input" :aria-label="'Tồn kho '+c.name+' '+sv.size"><p v-if="variantFieldError(sv,'stock')" class="text-xs text-red-600 mt-1 mb-0" role="alert">{{ variantFieldError(sv,'stock') }}</p></td>
            <td data-label="Trạng thái" class="variant-state-cell"><label><input v-model="sv.active" :disabled="!productForm.active" type="checkbox" role="switch" :aria-label="'Hoạt động biến thể '+(sv.sku || c.name+' '+sv.size)"><span>{{ !productForm.active || sv.active === false ? 'Ngừng hoạt động' : 'Hoạt động' }}</span></label><span v-if="Number(sv.stock) === 0" class="variant-stock-note">Hết hàng</span></td>
            <td class="variant-remove-cell"><button v-if="!sv.id" type="button" @click="removeDraftVariant(i,sv)" class="variant-remove" :aria-label="'Bỏ biến thể mới '+c.name+' '+sv.standard+' '+sv.size" title="Bỏ biến thể chưa lưu"><X :size="15" aria-hidden="true" /></button></td>
          </tr></tbody>
        </table>
      <div v-if="c.variants.length" class="color-footer">
        <span>{{ c.name }} · {{ c.variants.length }} kích cỡ</span>
        <span>Tồn kho màu này <b>{{ colorStockTotal(c) }}</b></span>
      </div>
    </div>
  </section>
</template>

<style scoped>
.variant-panel {
  --inset: 20px;
  min-width: 0; padding-inline: var(--inset); background: white;
  border: 1px solid var(--admin-line); border-radius: 14px;
}
.variant-heading, .color-toolbar, .color-controls, .color-options, .variant-summary, .color-status, .color-footer {
  display: flex; align-items: center; flex-wrap: wrap;
}
.variant-heading { gap: 8px 16px; min-height: 58px; padding-block: 12px; }
.variant-heading h2 { margin: 0; font-size: 16px; }
.variant-summary { color: var(--admin-muted); font-size: 12px; gap: 4px 10px; }
.variant-summary span + span::before { content: "·"; margin-right: 10px; }
.variant-summary b, .color-footer b { color: var(--admin-ink); font-variant-numeric: tabular-nums; }
.add-color-toggle { margin-left: auto; }
.color-fields {
  display: grid; grid-template-columns: minmax(170px, 1fr) minmax(0, 2fr); gap: 14px;
  align-items: end; padding: 14px; border-radius: 9px; background: #f7f7fa; margin: 0 0 14px;
}
.color-fields > div { min-width: 0; }
.color-fields.new-color { grid-template-columns: minmax(160px, 1fr) minmax(0, 2fr) auto; }
.color-fields label { display: block; font-size: 12px; font-weight: 600; margin: 0 0 5px; }
.color-fields :is(select.sg-input, .btn) { height: 36px; min-height: 36px; padding-block: 6px; }
.color-editor { position: relative; container-type: inline-size; border-top: 1px solid var(--admin-line); }
.color-toolbar { justify-content: space-between; gap: 10px 18px; min-height: 60px; padding: 12px 142px 12px 0; }
.color-controls, .color-options { gap: 8px; }
.color-controls { margin-left: auto; }
.color-options button, .variant-size-picker summary, .color-controls .btn {
  display: inline-flex; justify-content: center; align-items: center; gap: 7px;
  font-size: 12px; font-weight: 550; border: 1px solid var(--admin-line); border-radius: 8px;
  padding: 5px 10px; color: var(--admin-muted); min-height: 34px; background: white; cursor: pointer;
}
.color-options button:hover, .color-options button[aria-pressed=true], .variant-size-picker summary:hover, .variant-size-picker[open] summary, .color-controls .edit-color[aria-expanded=true] {
  background: var(--admin-accent-soft); color: var(--admin-accent-dark); border-color: #cacbe2;
}
.color-options button[aria-pressed=true] { font-weight: 650; }
.color-options button.has-error { color: var(--admin-danger); border-color: var(--admin-danger); }
.swatch { width: 14px; height: 14px; border: 1px solid rgb(0 0 0 / 14%); border-radius: 50%; }
.color-count { min-width: 18px; padding: 1px 5px; border-radius: 5px; color: var(--admin-muted); background: rgb(83 87 138 / 9%); font-size: 11px; font-variant-numeric: tabular-nums; }
.color-status { gap: 7px; font-size: 12px; margin: 0 5px 0 0; cursor: pointer; }
.edit-color img { width: 22px; height: 22px; border-radius: 4px; object-fit: contain; }
.remove-color, .variant-remove { display: grid; place-items: center; border-radius: 6px; width: 30px; height: 32px; color: var(--admin-danger); cursor: pointer; }
.remove-color:hover, .variant-remove:hover { background: var(--admin-danger-soft); }
.variant-size-picker { scroll-margin-block: 124px 16px; }
.variant-size-picker summary { position: absolute; inset: 13px 0 auto auto; width: 132px; color: var(--admin-accent-dark); list-style: none; }
.variant-size-picker summary::-webkit-details-marker { display: none; }
.variant-size-picker[open] summary svg { transform: rotate(180deg); }
.variant-size-picker[open] { background: #f7f7fa; padding: 14px; border-radius: 9px; margin-bottom: 14px; }
.variant-add-fields > label { font-size: 12px; font-weight: 550; }
.variant-add-fields .sg-input { min-height: 36px; padding: 7px 10px; }
.variant-add-sizes { font-size: 12px; }
.variant-size-choice { background: white; }
.color-editor .variant-size-choice.is-selected { background: var(--admin-accent-soft); border-color: var(--admin-accent); }
.color-footer { padding-block: 12px; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--admin-muted); }
.variant-add-fields { display: grid; grid-template-columns: 88px minmax(0, 1.4fr) minmax(0, 1fr); gap: 10px; margin-bottom: 10px; }
.variant-add-fields > label { min-width: 0; }
.variant-add-fields .sg-input { display: block; width: 100%; margin-top: 5px; }
.variant-add-sizes { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.color-editor .variant-size-choice { display: inline-flex; align-items: center; gap: 5px; min-height: 32px; margin: 0; padding: 5px 8px; border: 1px solid #dedee2; border-radius: 4px; cursor: pointer; }
.variant-size-choice.is-selected { border-color: #29292d; background: #f0f6f2; }
.variant-size-choice input { flex: 0 0 auto; }
.variant-add-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 10px; padding-bottom: 2px; }
.variant-add-actions .btn { min-height: 34px; }
.variant-field-error { display: block; margin: 5px 0 8px; color: #b91c1c; font-size: 11px; line-height: 1.5; }
.variant-editor-table { width: 100%; table-layout: fixed; border-collapse: collapse; }
.variant-editor-table tbody tr { scroll-margin-block: 72px 12px; }
.variant-col-sku { width: 20%; }
.variant-col-size { width: 17%; }
.variant-col-price { width: 23%; }
.variant-col-stock { width: 15%; }
.variant-col-state { width: 20%; }
.variant-col-remove { width: 5%; }
.variant-editor-table th { padding: 9px 8px; border-bottom: 1px solid #e6e6e9; background: #f8f8f9; color: #6b6b73; font-size: 11px; font-weight: 600; text-align: left; overflow-wrap: anywhere; }
.variant-editor-table td { padding: 9px 8px; border-bottom: 1px solid #ededee; font-size: 12px; vertical-align: middle; overflow-wrap: anywhere; }
.variant-editor-table .sg-input { width: 100%; min-height: 36px; height: 36px; padding: 7px 6px; font-size: 12px; }
.variant-sku-cell > span:first-child { display: block; line-height: 1.5; }
.variant-new-badge { display: inline-block; margin-top: 5px; padding: 2px 5px; border-radius: 4px; background: #e9f5ed; color: #226e40; font-size: 10px; }
.color-editor .variant-state-cell label { display: flex; align-items: center; gap: 6px; margin: 0; line-height: 1.5; }
.variant-state-cell input { flex: 0 0 15px; width: 15px; height: 15px; margin: 0; }
.variant-stock-note { display: block; margin-top: 4px; color: var(--admin-danger); font-size: 10px; }
.variant-editor-table .variant-remove-cell { padding-right: 0; padding-left: 0; }

@container (max-width: 560px) {
  .variant-editor-table, .variant-editor-table tbody { display: block; }
  .variant-editor-table colgroup, .variant-editor-table thead { display: none; }
  .variant-editor-table tr { position: relative; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; padding: 14px 0; border-top: 1px solid #e6e6e9; }
  .variant-editor-table td { display: block; min-width: 0; padding: 0; border: 0; }
  .variant-editor-table td[data-label]::before { content: attr(data-label); display: block; margin-bottom: 5px; color: #707078; font-size: 10px; }
  .variant-editor-table .variant-sku-cell { grid-column: 1 / -1; padding-right: 38px; }
  .variant-editor-table .variant-sku-cell > span:first-child { display: inline; }
  .variant-new-badge { margin: 0 0 0 8px; }
  .variant-editor-table .variant-state-cell { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 10px; }
  .variant-editor-table .variant-state-cell::before { flex-basis: 100%; margin-bottom: 0; }
  .variant-stock-note { margin: 0; }
  .variant-editor-table .variant-remove-cell { position: absolute; top: 14px; right: 0; }
}
@container (max-width: 380px) {
  .variant-add-fields { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .variant-add-fields > label:first-child { grid-column: 1 / -1; }
  .variant-add-fields > label:first-child .sg-input { max-width: 110px; }
}

@container editor (max-width: 770px) {
  .variant-panel { --inset: 14px; }
}
@container editor (max-width: 620px) {
  .variant-heading { gap: 8px; }
  .variant-summary { order: 3; flex: 1 0 100%; }
  .color-toolbar { padding-right: 0; gap: 10px; }
  .color-options { flex-basis: 100%; }
  .color-controls { margin-left: 0; }
  .variant-size-picker summary { position: static; width: 100%; margin-bottom: 10px; }
  .color-fields, .color-fields.new-color { grid-template-columns: minmax(0, 1fr); gap: 10px; }
}
@container editor (max-width: 400px) {
  .variant-heading h2 { font-size: 14px; }
  .variant-heading .add-color-toggle { padding: 6px 8px; gap: 4px; }
  .variant-add-fields > label { font-size: 11px; }
  .color-fields, .variant-size-picker[open] { padding: 10px; }
  .color-footer, .variant-summary { font-size: 11px; }
  .color-controls { gap: 6px; }
}
</style>
