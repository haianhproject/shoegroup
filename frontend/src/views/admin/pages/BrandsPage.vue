<!-- Mục đích: Danh sách thương hiệu, logo, số sản phẩm và trạng thái hoạt động. -->
<script setup>
import ActivityStatus from '../components/ActivityStatus.vue';
import AdminSearch from '../components/AdminSearch.vue';
import { openForm, filteredBrands, brandSearch, brandStatusFilter, getBrandProductCount, toggleCatalogStatus } from '../adminStore';
import { genericBrandLogo, resolveBrandLogo } from '../../../utils/brandLogos';
function fallback(event) { event.target.onerror=null; event.target.src=genericBrandLogo; }
</script>
<template>
  <div class="brands-page fade-in admin-catalog-page">
    <header class="brands-toolbar admin-page-head">
      <h1>Thương hiệu</h1>
      <button type="button" class="btn btn-dark" @click="openForm('brands')"><i class="icon icon-plus-lg" aria-hidden="true"></i> Thêm thương hiệu</button>
    </header>
    <section class="admin-list" aria-label="Danh sách thương hiệu">
    <div class="admin-list-toolbar">
      <AdminSearch v-model="brandSearch" label="Tìm thương hiệu" placeholder="Tìm theo mã hoặc tên thương hiệu" />
      <select v-model="brandStatusFilter" class="sg-input admin-list-filter" aria-label="Lọc trạng thái thương hiệu">
        <option value="">Tất cả trạng thái</option>
        <option value="active">Hoạt động</option>
        <option value="inactive">Ngừng hoạt động</option>
      </select>
      <p class="admin-list-counts" role="status"><span><strong>{{ filteredBrands.length }}</strong> thương hiệu</span></p>
    </div>
    <div class="table-responsive" tabindex="0" role="region" aria-label="Bảng thương hiệu">
      <table class="table brands-table admin-data-table admin-catalog-table">
        <colgroup>
          <col class="admin-col-code"><col class="admin-col-image"><col><col><col class="admin-col-status"><col class="admin-col-actions-compact">
        </colgroup>
        <thead><tr><th scope="col">Mã thương hiệu</th><th scope="col">Logo</th><th scope="col">Tên thương hiệu</th><th scope="col">Số sản phẩm</th><th scope="col">Trạng thái</th><th scope="col">Thao tác</th></tr></thead>
        <tbody>
          <tr v-for="b in filteredBrands" :key="b.id">
            <td><span class="admin-record-code">{{ b.code }}</span></td>
            <td><img :src="resolveBrandLogo(b)" :alt="b.name" class="brand-logo" @error="fallback"></td>
            <td class="brand-name">{{ b.name }}</td>
            <td data-count>{{ getBrandProductCount(b.id) }}</td>
            <td><ActivityStatus :active="b.active" /></td>
            <td><div class="admin-row-actions">
              <button type="button" class="btn btn-sm btn-light border" @click="openForm('brands',b)" title="Sửa thương hiệu" :aria-label="'Sửa thương hiệu '+b.name"><i class="icon icon-pencil"></i></button>
              <input type="checkbox" role="switch" :checked="b.active" @change="toggleCatalogStatus('brands',b,$event)" :aria-label="'Trạng thái thương hiệu '+b.name" :title="b.active?'Ngừng hoạt động':'Bật hoạt động'">
            </div></td>
          </tr>
          <tr v-if="!filteredBrands.length"><td colspan="6" class="text-center py-4 text-gray-600">Không có thương hiệu phù hợp.</td></tr>
        </tbody>
      </table>
    </div>
    </section>
  </div>
</template>
<style scoped>
.brands-table { --admin-table-min: 760px; }
.brand-logo { width:64px;height:42px;object-fit:contain;background:white; }
</style>
