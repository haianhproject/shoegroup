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
      <h1>Kích cỡ</h1>
      <button @click="openForm('sizes')" type="button" class="btn btn-dark"><i class="icon icon-plus-lg" aria-hidden="true"></i> Thêm kích cỡ</button>
    </header>
    <section class="admin-list" aria-label="Danh sách kích cỡ">
      <div class="admin-list-toolbar">
        <AdminSearch v-model="sizeSearch" label="Tìm kích cỡ" placeholder="Ví dụ: EU 40, US 8…" />
        <select v-model="sizeStandardFilter" class="sg-input admin-list-filter" aria-label="Lọc hệ kích cỡ"><option value="">Tất cả hệ</option><option>EU</option><option>US</option><option>UK</option></select>
        <select v-model="sizeStatusFilter" class="sg-input admin-list-filter" aria-label="Lọc trạng thái"><option value="">Tất cả trạng thái</option><option value="active">Hoạt động</option><option value="inactive">Ngừng hoạt động</option></select>
        <p class="admin-list-counts" role="status"><span><strong>{{ filteredSizes.length }}<template v-if="filteredSizes.length !== sizeCount"> / {{ sizeCount }}</template></strong> kích cỡ</span></p>
      </div>
      <div class="table-responsive" tabindex="0" role="region" aria-label="Bảng kích cỡ">
        <table class="table admin-data-table admin-catalog-table">
          <thead>
            <tr><th scope="col">Kích cỡ</th><th scope="col">Hệ kích cỡ</th><th scope="col">Trạng thái</th><th scope="col">Thao tác</th></tr>
          </thead>
          <tbody>
            <tr v-for="s in filteredSizes" :key="s.id">
              <td class="font-medium" data-label="Kích cỡ" v-text="s.name"></td>
              <td class="text-sm text-gray-600" data-label="Hệ kích cỡ" v-text="s.standard || '—'"></td>
              <td><ActivityStatus :active="s.active" /></td>
              <td>
                <div class="admin-row-actions">
                  <button type="button" @click="openForm('sizes', s)" title="Sửa kích cỡ" aria-label="Sửa kích cỡ"><i class="icon icon-pencil" aria-hidden="true"></i></button>
                  <input type="checkbox" role="switch" :checked="s.active" @change="toggleCatalogStatus('sizes',s,$event)" :aria-label="'Trạng thái kích cỡ '+s.name" :title="s.active?'Ngừng hoạt động':'Bật hoạt động'">
                </div>
              </td>
            </tr>
            <tr v-if="!filteredSizes.length"><td colspan="4" class="text-center text-gray-600 py-4">Không có kích cỡ phù hợp.</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
