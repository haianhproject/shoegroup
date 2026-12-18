<script setup>
import { ref, watch } from 'vue'
import { Image as ImageIcon, Upload } from 'lucide-vue-next'

const props = defineProps({
  id: { type: String, required: true },
  label: { type: String, required: true },
  src: { type: String, default: '' },
  compact: Boolean,
})
defineEmits(['change', 'upload'])
const failed = ref(false)
watch(() => props.src, () => { failed.value = false })
</script>

<template>
  <div class="image-field" :class="{ 'is-compact': compact }">
    <div class="image-preview">
      <img v-if="src && !failed" :src="src" :alt="label" @error="failed = true" />
      <ImageIcon v-else :size="compact ? 20 : 32" :stroke-width="1.5" :aria-label="failed ? 'Không tải được ảnh' : 'Chưa có ảnh'" />
    </div>
    <div class="image-source">
      <label :for="id">{{ label }}</label>
      <input :id="id" :value="src?.startsWith('data:') ? '' : src" @input="$emit('change', $event.target.value)"
        class="sg-input" type="text" inputmode="url" :aria-label="'Đường dẫn ' + label.toLowerCase()"
        :placeholder="src?.startsWith('data:') ? 'Ảnh đã tải từ máy' : 'Dán đường dẫn ảnh'" />
      <label class="btn btn-light image-upload" :title="'Tải ' + label.toLowerCase() + ' từ thiết bị'">
        <Upload :size="15" aria-hidden="true" /><span :class="{ 'sr-only': compact }">Tải ảnh từ thiết bị</span>
        <input type="file" accept="image/*" :aria-label="'Tải ' + label.toLowerCase() + ' từ thiết bị'" @change="$emit('upload', $event)" />
      </label>
    </div>
  </div>
</template>

<style scoped>
.image-field { display: grid; grid-template-columns: minmax(84px, 116px) minmax(0, 1fr); align-items: stretch; gap: 14px; min-width: 0; }
.image-preview { position: relative; display: grid; place-items: center; border: 1px solid var(--admin-line); border-radius: 9px; background: #f6f6f8; color: #999ba9; overflow: hidden; }
.image-preview img { position: absolute; width: 100%; height: 100%; object-fit: contain; }
.image-source { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; align-content: space-between; }
.image-source > label:first-child { font-size: 12px; font-weight: 600; margin: 0; }
.image-field .image-source .sg-input, .image-field .image-upload { min-width: 0; min-height: 36px; height: 36px; padding: 6px 10px; font-size: 12px; }
.image-field .sg-input:not(:focus) { text-overflow: ellipsis; }
.image-field .image-upload { position: relative; gap: 7px; margin: 0; white-space: nowrap; }
.image-upload input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.image-upload:focus-within { outline: 2px solid var(--admin-accent); outline-offset: 2px; }
.image-field.is-compact { grid-template-columns: 60px minmax(0, 1fr); gap: 10px; }
.is-compact .image-source { grid-template-columns: minmax(0, 1fr) 36px; gap: 5px 8px; }
.is-compact .image-source > label:first-child { grid-column: 1 / -1; }
@container editor (max-width: 380px) {
  .image-field { grid-template-columns: 76px minmax(0, 1fr); gap: 10px; }
  .image-field .image-upload { padding-inline: 4px; font-size: 11px; gap: 4px; }
}
</style>
