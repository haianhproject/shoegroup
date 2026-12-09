<!-- Mục đích: Trang quản lý tên, mã màu và trạng thái sử dụng màu sản phẩm. -->
<!-- Trang: Quản Lý Màu Sắc -->

<script setup>
import { computed, ref } from 'vue'
import AdminSearch from '../components/AdminSearch.vue'
import ActivityStatus from '../components/ActivityStatus.vue';
import {
  openForm,
  filteredColors,
  toggleCatalogStatus,
} from '../adminStore'

const search = ref('')
const rows = computed(() => {
  const query = search.value.trim().toLowerCase().replace(/^#/, '')
  return filteredColors.value.filter(color => [color.name, color.hex]
    .some(value => String(value ?? '').toLowerCase().includes(query)))
})
</script>

<template>
  <div class="fade-in colors-page admin-catalog-page">
    <header class="page-header admin-page-head">
      <h1>Quản lý màu sắc</h1>
      <button type="button" class="btn btn-dark" @click="openForm('colors')">
        <i class="icon icon-plus-lg" aria-hidden="true"></i> Thêm màu
      </button>
    </header>

    <div class="admin-list">
      <div class="admin-list-toolbar">
        <AdminSearch v-model="search" label="Tìm màu sắc" placeholder="Tìm màu sắc…" />
        <p class="admin-list-counts" role="status"><span><strong>{{ rows.length }}</strong> màu</span></p>
      </div>
      <div class="table-responsive">
        <table class="table align-middle mb-0 colors-table admin-catalog-table">
          <thead>
            <tr>
              <th>Tên màu</th>
              <th>Mã màu</th>
              <th>Trạng thái</th>
              <th class="text-end pr-4">Thao tác</th>
            </tr>
          </thead>

          <tbody>
            <tr v-for="c in rows" :key="c.id">
              <!-- Tên màu -->
              <td>
                <span class="color-name">
                  {{ c.name }}
                </span>
              </td>

              <!-- Mã màu và ô màu -->
              <td>
                <div class="color-code">
                  <span
                    class="color-swatch-box"
                    :style="{ backgroundColor: c.hex || '#FFFFFF' }"
                    :title="c.hex || '#FFFFFF'"
                  ></span>

                  <span class="hex-text">
                    {{ c.hex || '#FFFFFF' }}
                  </span>
                </div>
              </td>

              <!-- Trạng thái -->
              <td>
                <ActivityStatus :active="c.active" />
              </td>

              <!-- Hành động -->
              <td class="text-end pr-4">
                <div class="action-buttons">
                  <button
                    type="button"
                    @click="openForm('colors', c)"
                    class="btn btn-sm btn-light border edit-button"
                    title="Chỉnh sửa"
                    aria-label="Chỉnh sửa màu sắc"
                  >
                    <i class="icon icon-pencil"></i>
                  </button>
                  <input type="checkbox" role="switch" :checked="c.active" @change="toggleCatalogStatus('colors',c,$event)" :aria-label="'Trạng thái màu '+c.name" :title="c.active?'Ngừng hoạt động':'Bật hoạt động'">
                </div>
              </td>
            </tr>

            <tr v-if="!rows.length">
              <td colspan="4" class="text-center text-gray-600">Không có màu phù hợp.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<style scoped>
.color-code { display: inline-flex; align-items: center; gap: 8px; }
.color-swatch-box { flex: 0 0 24px; height: 24px; border: 1px solid var(--admin-line); border-radius: 6px; }
.hex-text { color: var(--admin-muted); font-variant-numeric: tabular-nums; text-transform: uppercase; }
</style>
