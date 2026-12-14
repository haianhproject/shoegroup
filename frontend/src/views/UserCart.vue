<!-- Mục đích: Route tương thích mở giỏ hàng và chuyển người dùng về luồng mua sắm phù hợp. -->
<script setup>
import { nextTick, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { showDrawer } from '../stores/cartStore'

const router = useRouter()
onMounted(async () => {
  const failure = await router.replace({ name: 'home' })
  await nextTick()
  if (!failure && router.currentRoute.value.name === 'home') showDrawer()
})
</script>

<template>
  <div class="cart-redirect-page" aria-hidden="true"></div>
</template>

<style scoped>
.cart-redirect-page { min-height: 1px; background: #fff; }
</style>
