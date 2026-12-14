<!-- Mục đích: Component gốc, chọn khung giao diện khách hàng hoặc quản trị theo route hiện tại. -->
<script setup>
import { useRoute } from 'vue-router'
import { computed, watch } from 'vue'

import TheNavbar from './components/TheNavbar.vue'
import TheFooter from './components/TheFooter.vue'
import CenterNotify from './components/CenterNotify.vue'
import PromoModal from './components/PromoModal.vue'
import ZaloChat from './components/ZaloChat.vue'
import CartDrawer from './components/CartDrawer.vue'
import { currentUser } from './stores/authStore'
import { uiState, dismissNotify } from './stores/uiStore'

const route = useRoute()

const isAdmin = computed(() => route.path.startsWith('/admin'))
const isCheckout = computed(() => ['checkout', 'order-success'].includes(route.name))
watch(() => currentUser.value?.id ?? currentUser.value?.id_user, () => {
  uiState.notifications.splice(0)
}, { flush: 'sync' })
</script>

<template>
  <div class="flex min-h-screen flex-col" :class="{ storefront: !isAdmin }">

    <!-- NAVBAR CLIENT -->
    <TheNavbar v-if="!isAdmin" />

    <!-- CONTENT -->
    <main id="main-content" class="flex-1" :class="{ 'store-main': !isAdmin }">
      <router-view />
    </main>

    <!-- FOOTER CLIENT -->
    <TheFooter v-if="!isAdmin && !isCheckout" />

    <!-- CUSTOMER SIDE ONLY -->
    <template v-if="!isAdmin">
      <CartDrawer />
      <PromoModal v-if="!isCheckout" />

      <!-- TRỢ LÝ CỬA HÀNG VÀ HỖ TRỢ ZALO -->
      <ZaloChat v-if="route.name !== 'order-success'" />
    </template>

    <CenterNotify v-if="!isAdmin" :notices="uiState.notifications" @dismiss="dismissNotify" />

  </div>
</template>
