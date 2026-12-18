<!-- Mục đích: Trang quản lý sản phẩm và biến thể, gồm danh sách cùng form thêm/sửa. -->
<!-- Trang: Quản Lý Sản Phẩm (danh sách + form thêm/sửa) -->
<script setup>
import { vDialogFocus } from '../../../directives/dialogFocus'
import { needsCatalogSetup } from '../../../stores/admin/productStore';
import { canManageProducts } from '../../../stores/authStore';
import ActivityStatus from '../components/ActivityStatus.vue';
import AdminSearch from '../components/AdminSearch.vue';
import { computed, nextTick, watch } from 'vue'
import ProductEditor from '../components/ProductEditor.vue'
import {
  productSearch, filterCategory, filterProductState, formatProductCode, db, activeProductCount,
  openProductForm, filteredProducts, formatPrice, activeCategories, productPriceLabel, productFormOpen, productForm,
  toggleProductStatus, productDetailModal, openProductDetail, closeProductDetail, productVariants, productVariantCount,
  productStockTotal, getMaterialName, LOW_STOCK_THRESHOLD,
} from "../adminStore";

// Trở về đúng dòng đang thao tác khi đóng trình chỉnh sửa.
let listScrollTop = 0
watch(productFormOpen, async open => {
  const content = document.getElementById('admin-content')
  if (!content) return
  if (open) listScrollTop = content.scrollTop
  else {
    await nextTick()
    content.scrollTop = listScrollTop
  }
})

const featuredProductCount = computed(() => db.products.filter((p) => p.is_featured).length);
const hasProductFilters = computed(() => Boolean(productSearch.value || filterCategory.value || filterProductState.value));
const productImagePlaceholder = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><rect width="160" height="160" rx="12" fill="#f3f3f4"/><rect x="48" y="49" width="64" height="62" rx="8" fill="none" stroke="#b6b6bb" stroke-width="3"/><circle cx="68" cy="69" r="7" fill="#b6b6bb"/><path d="m50 99 23-23 15 15 9-9 14 17" fill="none" stroke="#b6b6bb" stroke-width="3" stroke-linejoin="round"/></svg>')}`;

function resetProductFilters() {
  productSearch.value = "";
  filterCategory.value = "";
  filterProductState.value = "";
}

function onProductImageError(event) {
  event.target.onerror = null;
  event.target.src = productImagePlaceholder;
}
</script>

<template>
  <!-- DANH SÁCH -->
  <div v-if="!productFormOpen" class="fade-in products-page admin-catalog-page">
    <header class="products-page-head admin-page-head">
      <h1>Quản lý sản phẩm</h1>
      <button v-if="canManageProducts" @click="openProductForm()" type="button" class="btn btn-dark">
        <i class="icon icon-plus-lg" aria-hidden="true"></i> Thêm sản phẩm
      </button>
    </header>

    <section class="admin-list" aria-label="Danh sách sản phẩm">
      <div class="admin-list-toolbar">
        <AdminSearch v-model="productSearch" label="Tìm sản phẩm" placeholder="Tìm mã sản phẩm, SKU hoặc tên giày" />
        <select v-model="filterCategory" class="sg-input admin-list-filter" aria-label="Lọc sản phẩm theo danh mục">
          <option value="">Tất cả bộ môn</option>
          <option v-for="c in activeCategories" :key="c.id" :value="c.id" v-text="c.name"></option>
        </select>
        <select v-model="filterProductState" class="sg-input admin-list-filter" aria-label="Lọc theo tồn kho và trạng thái">
          <option value="">Tất cả trạng thái</option>
          <option value="available">Đang có hàng</option>
          <option value="low">Sắp hết hàng</option>
          <option value="out">Hết hàng</option>
          <option value="unpublished">Chưa có biến thể hợp lệ</option>
          <option value="inactive">Ngừng hoạt động</option>
        </select>
        <button v-if="hasProductFilters" @click="resetProductFilters" type="button" class="admin-list-reset">Xóa bộ lọc</button>
        <p class="admin-list-counts" role="status">
          <span><strong>{{ filteredProducts.length }}<span v-if="filteredProducts.length !== db.products.length"> / {{ db.products.length }}</span></strong> sản phẩm</span>
          <span><strong>{{ activeProductCount }}</strong> hoạt động</span>
          <span><strong>{{ featuredProductCount }}</strong> nổi bật</span>
        </p>
      </div>
      <div class="table-responsive" tabindex="0" role="region" aria-label="Bảng sản phẩm, có thể cuộn ngang">
        <table class="table products-table admin-data-table admin-catalog-table" :class="{ 'is-empty': !filteredProducts.length }">
          <colgroup v-if="filteredProducts.length">
            <col class="admin-col-code"><col class="admin-col-image"><col><col class="product-col-price">
            <col class="product-col-stock"><col class="admin-col-status"><col class="admin-col-actions">
          </colgroup>
          <thead v-if="filteredProducts.length">
            <tr>
              <th scope="col">Mã sản phẩm</th>
              <th scope="col">Hình ảnh</th>
              <th scope="col">Tên sản phẩm</th>
              <th scope="col">Khoảng giá</th>
              <th scope="col" class="text-center">Tồn kho</th>
              <th scope="col">Trạng thái</th>
              <th scope="col">Thao tác</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in filteredProducts" :key="p.id">
              <td class="products-id"><span class="admin-record-code">{{ p.code || formatProductCode(p.id) }}</span></td>
              <td>
                <img :src="p.image_url || productImagePlaceholder" :alt="p.name" class="products-thumbnail" loading="lazy" @error="onProductImageError" />
              </td>
              <td>
                <div class="products-item-info">
                  <button type="button" class="products-name" @click="openProductDetail(p)" v-text="p.name"></button>
                  <span v-if="p.is_featured" class="products-featured">Nổi bật</span>
                </div>
              </td>
              <td class="products-price">
                <strong>{{ productPriceLabel(p) }}</strong>
                <small v-if="needsCatalogSetup(p)" class="products-setup-note">
                  Chưa hiển thị trên cửa hàng. Cần một biến thể hoạt động có giá bán lớn hơn 0.
                </small>
              </td>
              <td class="text-center">
                <div class="products-inventory" :class="{ 'is-empty': productStockTotal(p.id) <= 0 }">
                  <div class="products-stock-value">
                    <strong class="products-stock">{{ productStockTotal(p.id) }}</strong>
                    <span class="products-stock-unit">đôi</span>
                  </div>
                  <span v-if="productStockTotal(p.id) <= LOW_STOCK_THRESHOLD" class="products-stock-note">{{ productStockTotal(p.id) <= 0 ? 'Hết hàng' : 'Sắp hết' }}</span>
                </div>
              </td>
              <td>
                <ActivityStatus :active="p.active" />
              </td>
              <td>
                <div class="admin-row-actions">
                  <button @click="openProductDetail(p)" type="button" :aria-label="'Xem chi tiết ' + p.name" title="Xem chi tiết sản phẩm"><i class="icon icon-eye" aria-hidden="true"></i></button>
                  <button v-if="canManageProducts" @click="openProductForm(p)" type="button" :aria-label="'Chỉnh sửa ' + p.name" title="Chỉnh sửa sản phẩm"><i class="icon icon-pencil" aria-hidden="true"></i></button>
                  <input v-if="canManageProducts" type="checkbox" role="switch" :checked="p.active" @change="toggleProductStatus(p,$event)" :aria-label="'Trạng thái '+p.name" :title="p.active?'Ngừng hoạt động':'Bật hoạt động'">
                </div>
              </td>
            </tr>
            <tr v-if="!filteredProducts.length">
              <td colspan="7">
                <div class="products-empty">
                  <span class="products-empty-icon"><i class="icon icon-box-seam" aria-hidden="true"></i></span>
                  <h2>{{ hasProductFilters ? 'Không tìm thấy sản phẩm' : 'Danh mục đang trống' }}</h2>
                  <p>{{ hasProductFilters ? 'Thử từ khóa khác hoặc xóa bộ lọc để xem thêm sản phẩm.' : 'Thêm sản phẩm đầu tiên để bắt đầu quản lý cửa hàng.' }}</p>
                  <button v-if="hasProductFilters" @click="resetProductFilters" type="button" class="btn btn-light border rounded-2">Xóa bộ lọc</button>
                  <button v-else-if="canManageProducts" @click="openProductForm()" type="button" class="btn btn-dark">Thêm sản phẩm</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <footer v-if="filteredProducts.length" class="products-table-footer">Hiển thị {{ filteredProducts.length }} trên {{ db.products.length }} sản phẩm</footer>
    </section>
  </div>

  <!-- FORM THÊM/SỬA -->
  <ProductEditor v-else :key="productForm.id || 'new-product'" />

  <!-- MODAL CHI TIẾT SẢN PHẨM (thông tin + biến thể + tồn kho trong một nơi) -->
  <div
    v-if="productDetailModal.open"
    class="custom-modal-overlay product-detail-overlay"
    @click.self="closeProductDetail"
  >
    <div v-dialog-focus="closeProductDetail" class="custom-modal-box fade-in-scale product-detail-dialog" role="dialog" aria-modal="true" aria-labelledby="product-detail-title">
      <div v-if="productDetailModal.product" class="product-detail-layout">
        <header class="product-detail-header">
          <div class="product-detail-identity">
            <img
              :src="
                productDetailModal.product.image_url ||
                productImagePlaceholder
              "
              :alt="productDetailModal.product.name"
              class="product-detail-cover"
              @error="onProductImageError"
            />
            <div class="product-detail-title-group">
              <p class="product-detail-eyebrow">CHI TIẾT SẢN PHẨM</p>
              <h2
                id="product-detail-title"
                v-text="productDetailModal.product.name"
              ></h2>
              <div class="product-detail-meta">
                <span>{{ productDetailModal.product.code || formatProductCode(productDetailModal.product.id) }}</span>
              </div>
              <div class="product-detail-badges">
                <ActivityStatus :active="productDetailModal.product.active" />
                <span v-if="productDetailModal.product.is_featured" class="product-detail-featured"><i class="icon icon-star-fill" aria-hidden="true"></i>Nổi bật</span>
              </div>
            </div>
          </div>
          <button @click="closeProductDetail" type="button" class="products-action product-detail-close" aria-label="Đóng chi tiết sản phẩm" title="Đóng"><i class="icon icon-x-lg" aria-hidden="true"></i></button>
        </header>

        <div class="product-detail-body">
          <section class="product-detail-summary" aria-label="Tổng quan sản phẩm">
            <div><span>Khoảng giá</span><strong>{{ productPriceLabel(productDetailModal.product) }}</strong></div>
            <div><span>Số biến thể</span><strong>{{ productVariantCount(productDetailModal.product.id) }}</strong></div>
            <div><span>Tổng tồn kho</span><strong :class="{ 'is-low': productStockTotal(productDetailModal.product.id) <= LOW_STOCK_THRESHOLD }">{{ productStockTotal(productDetailModal.product.id) }}</strong></div>
          </section>

          <section class="product-detail-information" aria-labelledby="product-information-title">
            <div>
              <h3 id="product-information-title">Thông tin sản phẩm</h3>
              <dl class="product-detail-attributes">
                <div><dt>Danh mục</dt><dd>{{ productDetailModal.product.category || '—' }}</dd></div>
                <div><dt>Thương hiệu</dt><dd>{{ productDetailModal.product.brand || '—' }}</dd></div>
                <div><dt>Chất liệu</dt><dd>{{ getMaterialName(productDetailModal.product.material_id) }}</dd></div>
              </dl>
            </div>
            <div class="product-detail-description">
              <h3>Mô tả</h3>
              <p>{{ productDetailModal.product.description || 'Chưa có mô tả cho sản phẩm này.' }}</p>
            </div>
          </section>

          <section class="product-detail-variants" aria-labelledby="product-variants-title">
            <div class="product-detail-section-head">
              <div>
                <p class="product-detail-section-kicker">DANH SÁCH BIẾN THỂ</p>
                <h3 id="product-variants-title">Màu sắc kích cỡ và tồn kho</h3>
              </div>
              <span>{{ productVariantCount(productDetailModal.product.id) }} biến thể</span>
            </div>
            <div class="table-responsive product-detail-table-wrap" tabindex="0" role="region" aria-label="Danh sách biến thể sản phẩm, có thể cuộn ngang">
              <table class="table mb-0 align-middle product-detail-table">
            <thead>
              <tr>
                <th>SKU</th>
                <th>Ảnh</th>
                <th>Màu sắc</th>
                <th>Kích cỡ</th>
                <th>Giá bán</th>
                <th class="text-end">Tồn kho</th><th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="v in productVariants(productDetailModal.product.id)"
                :key="v.id"
              >
                <td class="product-detail-sku">{{ v.sku || '—' }}</td>
                <td><img :src="v.image_url || productDetailModal.product.image_url || productImagePlaceholder" :alt="'Biến thể ' + (v.color || '') + ' ' + (v.size || '')" class="product-detail-variant-image" @error="onProductImageError" /></td>
                <td>
                  <span class="product-detail-color"><span class="color-dot" :style="{ background: v.color_hex || '#ccc' }" aria-hidden="true"></span><span>{{ v.color || 'Mặc định' }}</span></span>
                </td>
                <td>{{ v.standard || 'EU' }} {{ v.size }}</td>
                <td class="product-detail-variant-price">{{ formatPrice(v.price ?? productDetailModal.product.price) }}</td>
                <td class="text-end"><span class="product-detail-stock" :class="{ 'is-empty': Number(v.stock) <= 0, 'is-low': Number(v.stock) > 0 && Number(v.stock) <= LOW_STOCK_THRESHOLD }">{{ v.stock }}</span></td><td>{{ !productDetailModal.product.active || !v.active ? 'Ngừng hoạt động' : Number(v.stock)===0 ? 'Hết hàng' : 'Hoạt động' }}</td>
              </tr>
              <tr v-if="!productVariants(productDetailModal.product.id).length">
                <td colspan="7"><div class="product-detail-empty"><i class="icon icon-box-seam" aria-hidden="true"></i><strong>Chưa có biến thể</strong><span>Chỉnh sửa sản phẩm để thêm màu sắc, kích cỡ và số lượng.</span></div></td>
              </tr>
            </tbody>
              </table>
            </div>
          </section>
        </div>

        <footer class="product-detail-footer">
          <button @click="closeProductDetail" type="button" class="btn btn-light border rounded-2">Đóng</button>
        </footer>
      </div>
    </div>
  </div>
</template>

<style scoped>
.products-page {
  min-width: 0;
  color: #0e0e0e;
}

.products-table { --admin-table-min: 904px; }
.products-table.is-empty { --admin-table-min: 0px; }
.product-col-price { width: 17%; }
.product-col-stock { width: 106px; }

.products-thumbnail {
  flex: 0 0 48px;
  width: 48px;
  height: 48px;
  border: 1px solid #ededee;
  border-radius: 8px;
  object-fit: cover;
  background: #f7f7f8;
}

.products-item-info { min-width: 0; overflow-wrap: anywhere; }
.products-name {
  display: block;
  padding: 0;
  border: 0;
  background: none;
  color: var(--admin-ink);
  font-size: 12px;
  font-weight: 650;
  line-height: 1.55;
  text-align: left;
  cursor: pointer;
}
.products-name:hover { color: var(--admin-accent); text-decoration: underline; }
.products-featured { display: inline-block; margin-top: 4px; padding: 2px 6px; border-radius: 4px; background: var(--admin-gold-soft); color: var(--admin-gold-ink); font-size: 10px; line-height: 1.35; }
.products-price { white-space: normal; }
.products-price strong { display: block; font-size: 12px; font-weight: 650; }
.products-setup-note { display:block; margin-top:4px; line-height:1.5; font-size:11px; color:var(--admin-warning) }
.products-price del { display: block; margin-top: 5px; color: #95959b; font-size: 10px; }
.products-inventory { display: inline-flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px; min-width: 68px; min-height: 42px; vertical-align: middle; }
.products-stock-value { display: flex; align-items: baseline; justify-content: center; gap: 5px; line-height: 1.2; }
.admin-shell .admin-catalog-page .products-inventory .products-stock { display: block; color: var(--admin-ink); font-size: 16px; font-weight: 700; font-variant-numeric: tabular-nums; }
.products-stock-unit { color: var(--admin-muted); font-size: 10px; font-weight: 400; }
.products-stock-note { display: inline-flex; align-items: center; justify-content: center; padding: 2px 7px; border-radius: 4px; background: var(--admin-warning-soft); color: var(--admin-warning); font-size: 10px; font-weight: 500; line-height: 1.4; white-space: nowrap; }
.products-inventory.is-empty .products-stock-note { background: var(--admin-danger-soft); color: var(--admin-danger); }
.products-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 1px solid #e8e8ea;
  border-radius: 7px;
  background: #fff;
  color: #68686f;
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
}
.products-action:hover { border-color: #c8c8ce; background: #f5f5f6; color: #0e0e0e; }
.products-table-footer { padding: 15px var(--admin-table-edge); border-top: 1px solid var(--admin-line); color: var(--admin-muted); font-size: 11px; }
.products-empty { display: flex; flex-direction: column; align-items: center; padding: 48px 20px; text-align: center; }
.products-empty-icon { display: grid; place-items: center; width: 52px; height: 52px; margin-bottom: 17px; border-radius: 12px; background: #f5f5f6; color: #6c6c74; font-size: 25px; }
.products-empty h2 { margin: 0 0 8px; font-size: 16px; font-weight: 650; }
.products-empty p { margin: 0 0 20px; color: #818189; font-size: 12px; }
.products-empty .btn { font-size: 12px; }


.product-detail-overlay.custom-modal-overlay { overflow: hidden; }
.product-detail-overlay > .product-detail-dialog {
  display: flex;
  width: 100%;
  max-width: 920px;
  max-height: calc(100vh - 48px);
  max-height: calc(100dvh - 48px);
  overflow: hidden;
}
.product-detail-layout {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  max-height: inherit;
}
.product-detail-header {
  display: flex;
  flex: 0 0 auto;
  align-items: flex-start;
  justify-content: space-between;
  gap: 24px;
  padding: 24px 26px;
  border-bottom: 1px solid #ededee;
}
.product-detail-identity { display: flex; align-items: center; gap: 16px; min-width: 0; }
.product-detail-cover { flex: 0 0 82px; width: 82px; height: 82px; border: 1px solid #e5e5e7; border-radius: 10px; object-fit: cover; background: #f7f7f8; }
.product-detail-title-group { min-width: 0; }
.product-detail-eyebrow,
.product-detail-section-kicker { margin: 0 0 6px; color: #85858c; font-size: 9px; font-weight: 700; letter-spacing: .12em; }
.product-detail-title-group h2 { margin: 0; color: #151518; font-size: 20px; font-weight: 700; line-height: 1.35; }
.product-detail-meta { display: flex; flex-wrap: wrap; gap: 8px 16px; margin-top: 5px; color: #7b7b82; font-size: 10px; }
.product-detail-badges { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 10px; }
.product-detail-featured { display: inline-flex; align-items: center; gap: 5px; padding: 5px 9px; border: 1px solid #ece4d6; border-radius: 6px; background: #fff9ed; color: #8a6320; font-size: 10px; }
.product-detail-close { flex: 0 0 auto; }
.product-detail-body {
  display: grid;
  flex: 1 1 auto;
  gap: 22px;
  min-height: 0;
  padding: 22px 26px 24px;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}
.product-detail-summary { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.product-detail-summary > div { padding: 15px 17px; border: 1px solid #e8e8ea; border-radius: 9px; background: #fafafa; }
.product-detail-summary span { display: block; margin-bottom: 7px; color: #7a7a82; font-size: 10px; }
.product-detail-summary strong { display: block; color: #18181b; font-size: 16px; font-weight: 700; font-variant-numeric: tabular-nums; }
.product-detail-summary strong.is-low { color: var(--admin-warning); }
.product-detail-information { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(240px, .75fr); gap: 24px; }
.product-detail-information h3,
.product-detail-variants h3 { margin: 0 0 13px; color: #202024; font-size: 12px; font-weight: 700; }
.product-detail-attributes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 24px; margin: 0; }
.product-detail-attributes > div { display: grid; grid-template-columns: 92px 1fr; gap: 10px; padding: 9px 0; border-bottom: 1px solid #f0f0f1; }
.product-detail-attributes dt { color: #7d7d84; font-size: 10px; font-weight: 500; }
.product-detail-attributes dd { margin: 0; color: #29292d; font-size: 11px; font-weight: 600; }
.product-detail-description { padding-left: 24px; border-left: 1px solid #ededee; }
.product-detail-description p { margin: 0; color: #707078; font-size: 11px; line-height: 1.8; }
.product-detail-variants { min-width: 0; }
.product-detail-section-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin-bottom: 12px; }
.product-detail-section-head h3 { margin-bottom: 0; }
.product-detail-section-head > span { color: #7b7b83; font-size: 10px; white-space: nowrap; }
.product-detail-table-wrap { width: 100%; max-width: 100%; overflow-x: auto; border: 1px solid #e5e5e7; border-radius: 9px; }
.product-detail-table { min-width: 700px; }
.product-detail-table thead th { padding-block: 10px; font-size: 9px; letter-spacing: .04em; }
.product-detail-table tbody td { padding-block: 10px; color: #343438; font-size: 10px; }
.product-detail-table tbody tr:last-child td { border-bottom: 0; }
.product-detail-variant-image { width: 36px; height: 36px; border: 1px solid #ededee; border-radius: 6px; object-fit: cover; background: #f7f7f8; }
.product-detail-color { display: inline-flex; align-items: center; gap: 7px; font-weight: 600; white-space: nowrap; }
.product-detail-sku { color: #74747c !important; font-variant-numeric: tabular-nums; white-space: nowrap; }
.product-detail-variant-price { font-weight: 600; white-space: nowrap; }
.product-detail-stock { display: inline-flex; min-width: 32px; justify-content: center; padding: 4px 7px; border-radius: 5px; background: var(--admin-success-soft); color: var(--admin-success-ink); font-weight: 700; font-variant-numeric: tabular-nums; }
.product-detail-stock.is-low { background: var(--admin-warning-soft); color: var(--admin-warning); }
.product-detail-stock.is-empty { background: var(--admin-danger-soft); color: var(--admin-danger); }
.product-detail-empty { display: flex; flex-direction: column; align-items: center; gap: 5px; padding: 24px; color: #85858c; text-align: center; }
.product-detail-empty .icon { font-size: 22px; }
.product-detail-empty strong { color: #37373c; font-size: 11px; }
.product-detail-empty span { font-size: 10px; }
.product-detail-footer { display: flex; flex: 0 0 auto; justify-content: flex-end; gap: 9px; padding: 16px 26px; border-top: 1px solid #ededee; background: #fafafa; }
.product-detail-footer .btn { min-height: 38px; padding: 8px 14px; font-size: 11px; }

.products-page :is(button, input, select, [tabindex]):focus-visible { outline: 2px solid #0e0e0e; outline-offset: 3px; }


@media (max-width: 640px) {
  .products-table-footer { padding-block: 14px; }
  .product-detail-overlay > .product-detail-dialog {
    max-height: calc(100vh - 24px);
    max-height: calc(100dvh - 24px);
  }
  .product-detail-header { gap: 14px; padding: 18px; }
  .product-detail-cover { flex-basis: 64px; width: 64px; height: 64px; }
  .product-detail-title-group h2 { font-size: 17px; }
  .product-detail-body { gap: 18px; padding: 18px; }
  .product-detail-summary { grid-template-columns: 1fr; gap: 8px; }
  .product-detail-summary > div { display: flex; align-items: center; justify-content: space-between; padding: 12px 14px; }
  .product-detail-summary span { margin-bottom: 0; }
  .product-detail-information { grid-template-columns: 1fr; gap: 18px; }
  .product-detail-description { padding: 0; border-left: 0; }
  .product-detail-attributes { grid-template-columns: 1fr; }
  .product-detail-footer { padding: 14px 18px; }
}
</style>
