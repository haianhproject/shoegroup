<!-- Mục đích: Trang quản lý các kích thước dùng để tạo biến thể giày. -->
<!-- Trang: Quản Lý Kích Thước -->
<script setup>
import ActivityStatus from '../components/ActivityStatus.vue';
import AdminSearch from '../components/AdminSearch.vue';
import { openForm, filteredSizes, toggleCatalogStatus, sizeCount, sizeSearch, sizeStandardFilter, sizeStatusFilter } from '../adminStore'
</script>

<template>
  <div class="fade-in admin-catalog-page">
    <header class="page-header admin-page-head">
      <h1>Quản lý kích cỡ</h1>
      <button @click="openForm('sizes')" class="btn btn-dark btn-sm rounded-2 font-bold shadow-sm px-3"><i class="icon icon-plus-lg mr-1"></i> Thêm kích cỡ</button>
    </header>
    <section class="admin-list" aria-label="Danh sách kích cỡ">
      <div class="admin-list-toolbar">
        <AdminSearch v-model="sizeSearch" label="Tìm kích cỡ" placeholder="Tìm kích cỡ…" />
        <select v-model="sizeStandardFilter" class="sg-input admin-list-filter" aria-label="Lọc hệ kích cỡ"><option value="">Tất cả hệ</option><option>EU</option><option>US</option><option>UK</option></select>
        <select v-model="sizeStatusFilter" class="sg-input admin-list-filter" aria-label="Lọc trạng thái"><option value="">Tất cả trạng thái</option><option value="active">Hoạt động</option><option value="inactive">Ngừng hoạt động</option></select>
        <p class="admin-list-counts" role="status"><span><strong>{{ filteredSizes.length }}<template v-if="filteredSizes.length !== sizeCount"> / {{ sizeCount }}</template></strong> kích cỡ</span></p>
      </div>
    <div class="table-responsive" tabindex="0" role="region" aria-label="Bảng kích cỡ"><table class="table align-middle mb-0 admin-catalog-table">
      <thead><tr class="text-gray-600 text-sm uppercase"><th class="pl-4">ID</th><th>Kích cỡ</th><th>Hệ kích cỡ</th><th>Trạng thái</th><th class="text-end pr-4">Thao tác</th></tr></thead>
      <tbody>
        <tr v-for="s in filteredSizes" :key="s.id">
          <td class="pl-4 text-gray-600 text-sm" v-text="'#' + s.id"></td>
          <td class="font-medium" v-text="s.name"></td>
          <td class="text-sm text-gray-600" v-text="s.standard || '—'"></td>
          <td><ActivityStatus :active="s.active" /></td>
          <td class="text-end pr-4">
            <div class="admin-row-actions">
            <button @click="openForm('sizes', s)" class="btn btn-sm btn-light border rounded-2 mr-1" title="Sửa kích cỡ" aria-label="Sửa kích cỡ"><i class="icon icon-pencil"></i></button>
            <input type="checkbox" role="switch" :checked="s.active" @change="toggleCatalogStatus('sizes',s,$event)" :aria-label="'Trạng thái kích cỡ '+s.name" :title="s.active?'Ngừng hoạt động':'Bật hoạt động'">
            </div>
          </td>
        </tr>
        <tr v-if="!filteredSizes.length"><td colspan="5" class="text-center text-gray-600 py-4">Không có kích cỡ phù hợp.</td></tr>
      </tbody>
    </table></div>
    </section>
  </div>
</template>
