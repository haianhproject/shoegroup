<!-- Mục đích: Khuyến mại theo sản phẩm/màu cho mọi size, giữ nguyên phạm vi các chương trình cũ. -->
<script setup>
import { computed } from 'vue'
import AdminSearch from '../components/AdminSearch.vue'
import AdminDrawer from '../components/AdminDrawer.vue'
import {
  db, filteredVariantDiscounts, variantDiscountSearch, variantStatusFilter, discountStatuses,
  variantColorOptions, variantDiscountTypes,
  variantDiscountModal, openVariantDiscountForm, openVariantDiscountDetail, closeVariantDiscountForm, saveVariantDiscount,
  getVariantInfo, formatVariantDiscountValue, getVariantDiscountStatus, variantAlreadyDiscounted,
  formatPromotionDate, toggleVariantDiscount, isExpired,
} from '../adminStore'
import fallbackProductImage from '../../../../img/hero-sneakers.jpg'

const readOnly=computed(()=>variantDiscountModal.mode==='view')
const legacyScope=computed(()=>variantDiscountModal.data.apply_scope==='variant')
const productOptions=computed(()=>db.products.filter(p=>p.active!==false && variantColorOptions.value.some(c=>String(c.product_id)===String(p.id))))
const colorOptions=computed(()=>variantColorOptions.value.filter(c=>String(c.product_id)===String(variantDiscountModal.data.product_id)))
function selectProduct() {
  Object.assign(variantDiscountModal.data,{variant_id:'',color_id:'',color:'',color_hex:'',apply_scope:'color'})
}
function selectColor() {
  const selected=colorOptions.value.find(c=>String(c.variant_id)===String(variantDiscountModal.data.variant_id))
  if(selected) Object.assign(variantDiscountModal.data,{color_id:selected.color_id,color:selected.raw_color,color_hex:selected.color_hex})
}
function imageError(event) {
  event.target.onerror=null
  event.target.src=fallbackProductImage
}
</script>

<template>
  <div class="fade-in promotion-page">
    <header class="admin-page-head">
      <h1>Quản lý khuyến mại sản phẩm</h1>
      <button type="button" class="btn btn-dark" @click="openVariantDiscountForm()"><i class="icon icon-plus-lg" aria-hidden="true"></i>Thêm khuyến mại</button>
    </header>
    <section class="admin-list" aria-label="Danh sách khuyến mại sản phẩm">
      <div class="admin-list-toolbar">
        <AdminSearch v-model="variantDiscountSearch" label="Tìm khuyến mại sản phẩm" placeholder="Tìm mã KM, sản phẩm hoặc màu" />
        <select v-model="variantStatusFilter" class="sg-input admin-list-filter" aria-label="Lọc trạng thái khuyến mại"><option v-for="s in discountStatuses" :key="s" :value="s">{{ s === 'Tất cả' ? 'Tất cả trạng thái' : s }}</option></select>
        <p class="admin-list-counts" role="status"><span><strong>{{ filteredVariantDiscounts.length }}</strong> khuyến mại</span></p>
      </div>
      <div class="table-responsive" tabindex="0" role="region" aria-label="Danh sách khuyến mại sản phẩm">
        <table class="table admin-data-table promotion-table product-promotion-table">
          <colgroup>
            <col class="admin-col-code">
            <col class="admin-col-image">
            <col>
            <col class="promotion-col-color">
            <col class="promotion-col-value">
            <col class="promotion-col-time">
            <col class="admin-col-status">
            <col class="admin-col-actions">
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Mã khuyến mại</th>
              <th scope="col">Hình ảnh</th>
              <th scope="col">Tên sản phẩm</th>
              <th scope="col">Màu áp dụng</th>
              <th scope="col">Giá trị</th>
              <th scope="col" class="promotion-time">Thời gian</th>
              <th scope="col">Trạng thái</th>
              <th scope="col">Thao tác</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!filteredVariantDiscounts.length"><td colspan="8" class="text-center text-gray-600 py-5">Không có khuyến mại sản phẩm phù hợp.</td></tr>
            <tr v-for="vd in filteredVariantDiscounts" :key="vd.id">
              <td data-label="Mã khuyến mại"><span class="admin-record-code">{{ vd.code }}</span></td>
              <td data-label="Hình ảnh"><img :src="getVariantInfo(vd).image || fallbackProductImage" :alt="getVariantInfo(vd).product_name" width="44" height="44" class="promotion-image" @error="imageError"></td>
              <td class="promotion-product-name" data-label="Tên sản phẩm"><strong>{{ getVariantInfo(vd).product_name }}</strong></td>
              <td data-label="Màu áp dụng"><div class="promotion-color"><span class="promotion-swatch" :style="{backgroundColor:getVariantInfo(vd).color_hex}"></span>{{ getVariantInfo(vd).color }}</div><small class="text-gray-600">{{ vd.apply_scope==='variant' ? 'Chương trình cũ: '+getVariantInfo(vd).size : 'Mọi kích cỡ' }}</small></td>
              <td data-label="Giá trị">{{ formatVariantDiscountValue(vd) }}</td>
              <td class="promotion-time" data-label="Thời gian"><div class="promotion-period"><span>Từ {{ formatPromotionDate(vd.start_date) }}</span><span>Đến {{ formatPromotionDate(vd.end_date,true) }}</span></div></td>
              <td data-label="Trạng thái"><span class="order-pill" :class="getVariantDiscountStatus(vd).cls">{{ getVariantDiscountStatus(vd).label }}</span></td>
              <td data-label="Thao tác"><div class="admin-row-actions">
                <button type="button" class="btn btn-sm btn-light border" @click="openVariantDiscountDetail(vd)" :aria-label="'Xem khuyến mại '+getVariantInfo(vd).product_name" title="Xem chi tiết"><i class="icon icon-eye" aria-hidden="true"></i></button>
                <button type="button" class="btn btn-sm btn-light border" @click="openVariantDiscountForm(vd)" :disabled="isExpired(vd.end_date)" :aria-label="'Sửa khuyến mại '+getVariantInfo(vd).product_name" title="Chỉnh sửa"><i class="icon icon-pencil" aria-hidden="true"></i></button>
                <input type="checkbox" role="switch" :checked="vd.active && !isExpired(vd.end_date)" :disabled="isExpired(vd.end_date)" @change="toggleVariantDiscount(vd,$event)" aria-label="Trạng thái khuyến mại" :title="vd.active?'Ngưng hoạt động':'Bật hoạt động'">
              </div></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <AdminDrawer :open="variantDiscountModal.open" :title="readOnly ? 'Chi tiết khuyến mại sản phẩm' : variantDiscountModal.data.id ? 'Chỉnh sửa khuyến mại sản phẩm' : 'Thêm khuyến mại sản phẩm'" :busy="variantDiscountModal.saving" @close="closeVariantDiscountForm">
      <form id="product-promotion-editor" @submit.prevent="saveVariantDiscount" @input="variantDiscountModal.error=''">
        <fieldset :disabled="readOnly || variantDiscountModal.saving" class="promotion-fields">
          <template v-if="!legacyScope && !readOnly">
            <div class="promotion-field-wide"><label for="promotion-product">Sản phẩm <span class="form-required" aria-hidden="true">*</span></label><select id="promotion-product" v-model="variantDiscountModal.data.product_id" @change="selectProduct" class="sg-input" required><option value="" disabled>Chọn sản phẩm</option><option v-for="p in productOptions" :key="p.id" :value="p.id">{{ p.name }}</option></select></div>
            <div class="promotion-field-wide"><label for="promotion-color">Màu áp dụng <span class="form-required" aria-hidden="true">*</span></label><select id="promotion-color" v-model="variantDiscountModal.data.variant_id" @change="selectColor" class="sg-input" :disabled="!variantDiscountModal.data.product_id" required><option value="" disabled>Chọn màu — áp dụng mọi kích cỡ</option><option v-for="c in colorOptions" :key="c.variant_id" :value="c.variant_id">{{ c.color }} — Mọi kích cỡ</option></select></div>
          </template>
          <div v-else class="promotion-field-wide">
            <label>Sản phẩm và phạm vi áp dụng</label><p class="mb-1 font-medium">{{ getVariantInfo(variantDiscountModal.data).product_name }} — {{ getVariantInfo(variantDiscountModal.data).color }} — {{ legacyScope ? getVariantInfo(variantDiscountModal.data).size : 'Mọi kích cỡ' }}</p>
            <p v-if="legacyScope" class="text-sm text-gray-600">Giữ nguyên phạm vi của chương trình cũ. Chương trình mới được tạo theo màu, áp dụng mọi kích cỡ.</p>
          </div>
          <div><label for="promotion-type">Loại giảm giá <span class="form-required" aria-hidden="true">*</span></label><select id="promotion-type" v-model="variantDiscountModal.data.discount_type" class="sg-input" required><option v-for="t in variantDiscountTypes" :key="t" :value="t">{{ t }}</option></select></div>
          <div><label for="promotion-value">{{ variantDiscountModal.data.discount_type==='Cố định' ? 'Giá bán mới (VNĐ)' : 'Phần trăm giảm (%)' }} <span class="form-required" aria-hidden="true">*</span></label><input id="promotion-value" v-model.number="variantDiscountModal.data.value" type="number" min="1" :max="variantDiscountModal.data.discount_type==='Theo phần trăm'?99:1000000000000" step="1" required class="sg-input"></div>
          <div><label for="promotion-start">Ngày bắt đầu</label><input id="promotion-start" v-model="variantDiscountModal.data.start_date" type="date" :max="variantDiscountModal.data.end_date || undefined" class="sg-input"></div>
          <div><label for="promotion-end">Ngày kết thúc</label><input id="promotion-end" v-model="variantDiscountModal.data.end_date" type="date" :min="variantDiscountModal.data.start_date || undefined" class="sg-input"></div>
          <label v-if="!readOnly" class="promotion-check promotion-field-wide"><input v-model="variantDiscountModal.data.active" type="checkbox" role="switch">{{ variantDiscountModal.data.active?'Bật áp dụng':'Ngưng hoạt động' }}</label>
        </fieldset>
        <p v-if="variantDiscountModal.error" class="text-sm text-red-600 mt-3" role="alert">{{ variantDiscountModal.error }}</p>
        <p v-if="!readOnly && variantDiscountModal.data.active && variantAlreadyDiscounted(variantDiscountModal.data.variant_id,variantDiscountModal.data.id,variantDiscountModal.data.start_date,variantDiscountModal.data.end_date,variantDiscountModal.data.apply_scope)" class="text-sm text-red-600 mt-3" role="alert">Màu/phạm vi này đã có ưu đãi trùng thời gian. Chọn thời gian khác hoặc tạm dừng chương trình cũ.</p>
      </form>
      <dl v-if="variantDiscountModal.data.code" class="promotion-detail mt-4">
        <div><dt>Mã khuyến mại</dt><dd class="admin-record-code">{{ variantDiscountModal.data.code }}</dd></div>
        <div v-if="readOnly"><dt>Trạng thái</dt><dd><span class="order-pill" :class="getVariantDiscountStatus(variantDiscountModal.data).cls">{{ getVariantDiscountStatus(variantDiscountModal.data).label }}</span></dd></div>
      </dl>
      <template #footer>
        <button type="button" class="btn btn-light border" :disabled="variantDiscountModal.saving" @click="closeVariantDiscountForm">{{ readOnly?'Đóng':'Hủy' }}</button>
        <button v-if="readOnly && !isExpired(variantDiscountModal.data.end_date)" type="button" class="btn btn-dark" @click="openVariantDiscountForm({...variantDiscountModal.data})">Chỉnh sửa</button>
        <button v-if="!readOnly" type="submit" form="product-promotion-editor" class="btn btn-dark" :disabled="variantDiscountModal.saving">{{ variantDiscountModal.saving?'Đang lưu…':'Lưu' }}</button>
      </template>
    </AdminDrawer>
  </div>
</template>
