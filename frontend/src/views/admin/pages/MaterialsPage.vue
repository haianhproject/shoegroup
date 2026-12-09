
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
  const query = search.value.trim().toLowerCase().replace(/^#/, '')
  return filteredMaterials.value.filter(material => [material.name, material.id]
    .some(value => String(value ?? '').toLowerCase().includes(query)))
})
</script>

<template>
  <div class="fade-in materials-page admin-catalog-page">
    <header class="page-header admin-page-head">
      <h1>Quản lý chất liệu</h1>
      <button type="button" class="btn btn-dark" @click="openForm('materials')">
        <i class="icon icon-plus-lg" aria-hidden="true"></i> Thêm chất liệu
      </button>
    </header>

    <div class="admin-list">
      <div class="admin-list-toolbar">
        <AdminSearch v-model="search" label="Tìm chất liệu" placeholder="Tìm chất liệu…" />
        <p class="admin-list-counts" role="status"><span><strong>{{ rows.length }}</strong> chất liệu</span></p>
      </div>
      <div class="table-responsive">
        <table class="table align-middle mb-0 materials-table admin-catalog-table">
          <thead>
            <tr>
              <th class="pl-3">ID</th>
              <th>Tên chất liệu</th>
              <th class="text-center">Số sản phẩm</th>
              <th class="text-center">Trạng thái</th>
              <th class="text-end pr-3">Thao tác</th>
            </tr>
          </thead>

          <tbody>
            <tr
              v-for="m in rows"
              :key="m.id"
            >
              <!-- STT -->
              <td class="pl-3 text-gray-600">
                #{{ m.id }}
              </td>

              <!-- Tên chất liệu -->
              <td>
                <span class="material-name">
                  {{ m.name }}
                </span>
              </td>

              <!-- Số lượng sản phẩm -->
              <td class="text-center">
                <span class="product-count">
                  {{ getMaterialProductCount(m.id) }}
                </span>
              </td>

              <!-- Trạng thái -->
              <td class="text-center">
                <ActivityStatus :active="m.active" />
              </td>

              <!-- Hành động -->
              <td class="text-end pr-3">
                <div class="action-buttons">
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
