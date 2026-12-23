<!-- Mục đích: Tra cứu khách hàng và lịch sử mua. -->
<script setup>
import { vDialogFocus } from '../../../directives/dialogFocus'
import AdminSearch from '../components/AdminSearch.vue'
import { customerSearch, filteredCustomers, formatPrice, formatDate, viewCustomerDetails, customerModal, closeCustomerDetails, getOrderStatusPill, getTrackingCode } from '../adminStore'
</script>

<template>
  <div class="fade-in admin-catalog-page">
    <header class="admin-page-head"><h1>Khách hàng</h1></header>
    <section class="admin-list" aria-label="Danh sách khách hàng">
      <div class="admin-list-toolbar">
        <AdminSearch v-model="customerSearch" label="Tìm khách hàng" placeholder="Tìm theo mã, tên, email hoặc điện thoại" />
        <p class="admin-list-counts" role="status"><span><strong>{{ filteredCustomers.length }}</strong> khách hàng</span></p>
      </div>
      <div class="table-responsive" role="region" tabindex="0" aria-label="Bảng khách hàng">
        <table class="table customer-table admin-data-table admin-catalog-table">
          <colgroup>
            <col class="admin-col-code"><col><col class="customer-col-phone"><col><col class="customer-col-spend"><col class="admin-col-actions-compact">
          </colgroup>
          <thead><tr>
            <th scope="col">Mã khách hàng</th><th scope="col">Khách hàng</th><th scope="col">Số điện thoại</th><th scope="col">Email</th>
            <th scope="col" class="text-end">Tổng chi tiêu</th><th scope="col">Thao tác</th>
          </tr></thead>
          <tbody>
            <tr v-for="cus in filteredCustomers" :key="cus.id">
              <td><span v-if="cus.code" class="admin-record-code">{{ cus.code }}</span><span v-else class="text-gray-600">Khách lẻ</span></td>
              <td><div class="customer-name"><span class="admin-list-avatar" aria-hidden="true">{{ (cus.name || '?').charAt(0).toUpperCase() }}</span><strong>{{ cus.name || 'Khách lẻ' }}</strong></div></td>
              <td>{{ cus.phone || '—' }}</td><td>{{ cus.email || '—' }}</td>
              <td class="text-end customer-spent" data-label="Tổng chi tiêu">{{ formatPrice(cus.spent) }}</td>
              <td><button type="button" @click="viewCustomerDetails(cus)" class="btn btn-sm btn-light border" :aria-label="'Xem chi tiết ' + (cus.name || 'khách lẻ')"><i class="icon icon-eye" aria-hidden="true"></i> Chi tiết</button></td>
            </tr>
            <tr v-if="!filteredCustomers.length"><td colspan="6" class="text-center text-gray-600 py-5">Không tìm thấy khách hàng.</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- MODAL Chi tiết khách hàng + lịch sử đơn + ảnh sản phẩm -->
    <div v-if="customerModal.open" class="custom-modal-overlay" @click.self="closeCustomerDetails()">
      <div v-dialog-focus="closeCustomerDetails" class="custom-modal-box fade-in-scale" role="dialog" aria-modal="true" aria-label="Chi tiết khách hàng" style="max-width:760px;">
        <div class="p-4 border-b flex justify-between items-center">
          <h6 class="font-bold mb-0 text-gray-900"><i class="icon icon-person-vcard mr-2"></i>Chi tiết khách hàng</h6>
          <button @click="closeCustomerDetails()" class="btn btn-sm btn-light border-0"><i class="icon icon-x-lg"></i></button>
        </div>
        <div class="p-4" style="max-height:72vh;overflow:auto;">
          <div v-if="customerModal.customer" class="flex items-center gap-3 mb-3">
            <div class="rounded-full bg-gray-900 text-white flex items-center justify-center font-bold text-xl" style="width:60px;height:60px;" v-text="(customerModal.customer.name || '?').charAt(0).toUpperCase()"></div>
            <div class="grow">
              <h5 class="font-bold mb-0 text-gray-900" v-text="customerModal.customer.name"></h5>
              <p v-if="customerModal.customer.code" class="admin-record-code text-sm mb-0">{{ customerModal.customer.code }}</p>
              <p class="text-gray-600 text-sm mb-0"><i class="icon icon-telephone mr-1"></i><span v-text="customerModal.customer.phone || '—'"></span></p>
              <p v-if="customerModal.customer.email" class="text-gray-600 text-sm mb-0"><i class="icon icon-envelope mr-1"></i><span v-text="customerModal.customer.email"></span></p>
              <p v-if="customerModal.customer.address" class="text-gray-600 text-sm mb-0"><i class="icon icon-geo-alt mr-1"></i><span v-text="customerModal.customer.address"></span></p>
              <span v-if="customerModal.customer.source" class="badge rounded-1 bg-gray-100 text-gray-600 border mt-1" v-text="'Nguồn: ' + customerModal.customer.source"></span>
            </div>
          </div>

          <div class="grid grid-cols-12 gap-2 mb-4">
            <div class="col-span-6"><div class="bg-light-gray rounded-2 p-3 text-center"><div class="text-gray-600 uppercase" style="font-size:0.68rem;">Tổng chi tiêu</div><div class="font-extrabold text-gray-900 text-lg" v-text="formatPrice(customerModal.customer ? customerModal.customer.spent : 0)"></div></div></div>
            <div class="col-span-6"><div class="bg-light-gray rounded-2 p-3 text-center"><div class="text-gray-600 uppercase" style="font-size:0.68rem;">Số đơn hàng</div><div class="font-extrabold text-gray-900 text-lg" v-text="customerModal.orders.length"></div></div></div>
          </div>

          <h6 class="font-bold text-gray-900 mb-2"><i class="icon icon-bag-check mr-2"></i>Lịch sử đơn hàng</h6>
          <div v-if="customerModal.orders.length === 0" class="text-center text-gray-600 py-4 text-sm border rounded-2">Khách chưa có đơn hàng nào.</div>
          <div v-for="o in customerModal.orders" :key="o.id" class="border rounded-2 p-3 mb-2">
            <div class="flex justify-between items-center mb-2">
              <div>
                <span class="admin-record-code" v-text="getTrackingCode(o) || 'Đơn hàng'"></span>
                <span class="text-gray-600 text-sm ml-2" v-text="formatDate(o.date)"></span>
              </div>
              <span class="order-pill" :class="getOrderStatusPill(o).cls" v-text="getOrderStatusPill(o).label"></span>
            </div>
            <div v-for="(p, i) in o.products" :key="i" class="flex items-center gap-2 py-1">
              <img :src="p.image || 'https://via.placeholder.com/48'" class="rounded-2 border" style="width:48px;height:48px;object-fit:cover;" @error="$event.target.src='https://via.placeholder.com/48'">
              <div class="grow">
                <p class="text-sm font-medium mb-0 text-gray-900 text-truncate" v-text="p.name"></p>
                <p class="text-gray-600 mb-0" style="font-size:0.72rem;" v-text="[p.color, p.size].filter(Boolean).join(' · ') + ' · SL ' + p.quantity"></p>
              </div>
              <span class="text-sm font-medium text-gray-900" v-text="formatPrice(p.price)"></span>
            </div>
            <div v-if="o.products.length === 0" class="text-gray-600 text-sm">Không có chi tiết sản phẩm.</div>
            <div class="flex justify-between border-t pt-2 mt-1">
              <span class="text-gray-600 text-sm">Tổng đơn</span>
              <span class="font-bold text-gray-900" v-text="formatPrice(o.total)"></span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.customer-table { --admin-table-min: 814px; }
.customer-col-phone, .customer-col-spend { width: 128px; }
.customer-name { display: flex; align-items: center; gap: 10px; }
.customer-spent { white-space: nowrap; font-variant-numeric: tabular-nums; font-weight: 600; }
.customer-table .btn { white-space: nowrap; }
</style>
