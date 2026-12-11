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
        <AdminSearch v-model="search" label="Tìm màu sắc" placeholder="Tìm tên màu hoặc mã HEX…" />
        <p class="admin-list-counts" role="status"><span><strong>{{ rows.length }}</strong> màu</span></p>
      </div>
      <div class="table-responsive" tabindex="0" role="region" aria-label="Bảng màu sắc">
        <table class="table admin-data-table colors-table admin-catalog-table">
          <thead>
            <tr>
              <th scope="col">Tên màu</th>
              <th scope="col">Mã HEX</th>
              <th scope="col">Trạng thái</th>
              <th scope="col">Thao tác</th>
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
              <td>
                <div class="admin-row-actions">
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
