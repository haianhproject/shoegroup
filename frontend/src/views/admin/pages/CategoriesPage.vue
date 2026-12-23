<!-- Mục đích: Quản lý danh mục giày và bộ môn của từng danh mục. -->
<script setup>
import { computed, ref } from 'vue'
import ActivityStatus from '../components/ActivityStatus.vue'
import AdminSearch from '../components/AdminSearch.vue'
import { db, filteredCategories, getProductCount, openForm, toggleCatalogStatus } from '../adminStore'

const search = ref('')
const rows = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  return filteredCategories.value.filter(category => [category.code, category.name, category.sport]
    .some(value => String(value ?? '').toLowerCase().includes(keyword)))
})
const sportCount = computed(() => new Set(db.categories
  .map(category => (category.sport || '').trim().toLowerCase()).filter(Boolean)).size)
const productCount = computed(() => db.categories
  .reduce((total, category) => total + getProductCount(category.id), 0))
</script>

<template>
  <div class="categories-page admin-catalog-page">
    <header class="page-heading admin-page-head">
      <h1>Bộ môn</h1>
      <button type="button" class="btn btn-dark" @click="openForm('categories')">
        <i class="icon icon-plus-lg" aria-hidden="true"></i> Thêm danh mục
      </button>
    </header>

    <section class="admin-list" aria-label="Danh mục theo bộ môn">
      <div class="admin-list-toolbar">
        <AdminSearch v-model="search" label="Tìm bộ môn" placeholder="Tìm theo mã, tên danh mục hoặc bộ môn…" />
        <p class="admin-list-counts" role="status">
          <span><strong>{{ sportCount }}</strong> bộ môn</span>
          <span><strong>{{ productCount }}</strong> sản phẩm</span>
        </p>
      </div>

      <div class="table-responsive" tabindex="0" role="region" aria-label="Bảng bộ môn">
        <table class="table category-table admin-data-table admin-catalog-table">
          <colgroup>
            <col class="admin-col-code"><col><col><col><col class="admin-col-status"><col class="admin-col-actions-compact">
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Mã bộ môn</th>
              <th scope="col">Tên danh mục</th>
              <th scope="col">Bộ môn</th>
              <th scope="col">Số sản phẩm</th>
              <th scope="col">Trạng thái</th>
              <th scope="col">Thao tác</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="category in rows" :key="category.id">
              <td><span class="admin-record-code">{{ category.code }}</span></td>
              <td class="name-cell">{{ category.name || 'Chưa cập nhật' }}</td>
              <td>{{ category.sport || 'Chưa phân loại' }}</td>
              <td data-count>{{ getProductCount(category.id) }}</td>
              <td><ActivityStatus :active="category.active" /></td>
              <td>
                <div class="admin-row-actions">
                  <button
                    type="button" title="Chỉnh sửa danh mục" :aria-label="'Chỉnh sửa danh mục ' + category.name"
                    @click="openForm('categories', category)"
                  ><i class="icon icon-pencil" aria-hidden="true"></i></button>
                  <input
                    type="checkbox" role="switch" :checked="category.active" :aria-label="'Trạng thái danh mục ' + category.name"
                    :title="category.active ? 'Ngừng hoạt động' : 'Bật hoạt động'"
                    @change="toggleCatalogStatus('categories', category, $event)"
                  >
                </div>
              </td>
            </tr>
            <tr v-if="!rows.length">
              <td colspan="6" class="text-center text-gray-600">Không có danh mục phù hợp.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<style scoped>
.category-table { --admin-table-min: 760px; }
</style>
