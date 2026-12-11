<!-- Mục đích: Khối thương hiệu dùng chung cho các trang xác thực. -->
<script setup>
import heroSneaker from '../../img/hero-sneaker-crimson.png'
</script>

<template>
  <aside class="auth-visual" aria-label="Giới thiệu ShoeGroup">
    <h2>Mua sắm cùng <span>ShoeGroup</span></h2>
    <div class="auth-visual-art">
      <div class="auth-visual-orbit" aria-hidden="true"></div>
      <img
        :src="heroSneaker"
        alt="Sneaker trắng đỏ ShoeGroup"
        class="auth-visual-shoe"
      />
    </div>
    <p class="auth-visual-bottom">Theo dõi đơn hàng và lưu địa chỉ giao hàng</p>
  </aside>
</template>
