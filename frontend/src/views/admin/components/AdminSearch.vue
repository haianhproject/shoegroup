<script setup>
import AdminIcon from './AdminIcon.vue'

const query = defineModel({ type: String, required: true })
defineProps({
  label: { type: String, required: true },
  placeholder: { type: String, required: true },
})
</script>

<template>
  <div class="admin-list-search">
    <AdminIcon name="search" />
    <input v-model="query" type="search" class="sg-input" :aria-label="label" :placeholder="placeholder">
  </div>
</template>
