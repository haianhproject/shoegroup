
<!-- Mục đích: Trang quản lý chất liệu được gắn với sản phẩm giày. -->
<!-- Trang: Quản Lý Chất Liệu -->

<script setup>
import { computed, ref } from 'vue'
import AdminSearch from '../components/AdminSearch.vue'
import ActivityStatus from '../components/ActivityStatus.vue';
import {
  openForm,
  toggleCatalogStatus,
  filteredMaterials,
  getMaterialProductCount,
} from '../adminStore'

const search = ref('')
const rows = computed(() => {
  const query = search.value.trim().toLowerCase()
  return filteredMaterials.value.filter(material => [material.code, material.name]
    .some(value => String(value ?? '').toLowerCase().includes(query)))
})
</script>

<template>
  <div class="fade-in materials-page admin-catalog-page">
    <header class="page-header admin-page-head">
      <h1>Chất liệu</h1>
      <button type="button" class="btn btn-dark" @click="openForm('materials')">
        <i class="icon icon-plus-lg" aria-hidden="true"></i> Thêm chất liệu
      </button>
    </header>

    <div class="admin-list">
      <div class="admin-list-toolbar">
        <AdminSearch v-model="search" label="Tìm chất liệu" placeholder="Tìm theo mã hoặc tên chất liệu…" />
        <p class="admin-list-counts" role="status"><span><strong>{{ rows.length }}</strong> chất liệu</span></p>
      </div>
      <div class="table-responsive" tabindex="0" role="region" aria-label="Bảng chất liệu">
        <table class="table materials-table admin-data-table admin-catalog-table">
          <colgroup>
            <col class="admin-col-code"><col><col><col class="admin-col-status"><col class="admin-col-actions-compact">
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Mã chất liệu</th>
              <th scope="col">Tên chất liệu</th>
              <th scope="col">Số sản phẩm</th>
              <th scope="col">Trạng thái</th>
              <th scope="col">Thao tác</th>
            </tr>
          </thead>

          <tbody>
            <tr
              v-for="m in rows"
              :key="m.id"
            >
              <td><span class="admin-record-code">{{ m.code }}</span></td>

              <!-- Tên chất liệu -->
              <td>
                <span class="material-name">
                  {{ m.name }}
                </span>
              </td>

              <!-- Số lượng sản phẩm -->
              <td class="catalog-identity" data-count>
                <span class="product-count">
                  {{ getMaterialProductCount(m.id) }}
                </span>
              </td>

              <!-- Trạng thái -->
              <td>
                <ActivityStatus :active="m.active" />
              </td>

              <!-- Hành động -->
              <td>
                <div class="admin-row-actions">
                  <!-- Chỉnh sửa chất liệu -->
                  <button
                    type="button"
                    @click="openForm('materials', m)"
                    class="btn btn-sm btn-light border edit-button"
                    title="Chỉnh sửa"
                    aria-label="Chỉnh sửa chất liệu"
                  >
                    <i class="icon icon-pencil"></i>
                  </button>
                  <input type="checkbox" role="switch" :checked="m.active" @change="toggleCatalogStatus('materials',m,$event)" :aria-label="'Trạng thái chất liệu '+m.name" :title="m.active?'Ngừng hoạt động':'Bật hoạt động'">
                </div>
              </td>
            </tr>

            <tr v-if="!rows.length">
              <td colspan="5" class="text-center text-gray-600">Không có chất liệu phù hợp.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<style scoped>
.materials-table { --admin-table-min: 640px; }
</style>
