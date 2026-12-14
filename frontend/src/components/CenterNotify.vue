<!-- Cùng cách trình bày phản hồi thao tác, dùng màu của từng khu vực. -->
<script setup>
import { computed } from 'vue'
import { CircleCheck, CircleX, Info, TriangleAlert, X } from 'lucide-vue-next'

const icons = { success: CircleCheck, error: CircleX, warning: TriangleAlert, info: Info }
const props = defineProps({
  notices: { type: Array, required: true },
  admin: { type: Boolean, default: false },
})
const emit = defineEmits(['dismiss'])
const notice = computed(() => props.notices[0])
</script>

<template>
  <div
    class="notice-stack"
    :class="{ 'notice-stack-admin': props.admin }"
    role="region"
    aria-label="Thông báo thao tác"
  >
    <Transition name="notice" mode="out-in">
      <div v-if="notice" :key="notice.id" class="notice-line" :class="'notice-' + notice.type">
        <component :is="icons[notice.type] || Info" class="notice-symbol" :size="16" aria-hidden="true" />
        <p class="notice-text" :role="notice.type === 'error' ? 'alert' : 'status'">
          <strong v-if="notice.title">{{ notice.title }}</strong>
          <span v-if="notice.title && notice.message" aria-hidden="true"> · </span>
          <span v-if="notice.message">{{ notice.message }}</span>
        </p>
        <button type="button" class="notice-close" aria-label="Đóng thông báo" @click="emit('dismiss', notice.id)">
          <X :size="14" aria-hidden="true" />
        </button>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.notice-stack {
  --notice-border: var(--sg-line);
  --notice-ink: var(--sg-ink);
  --notice-muted: var(--sg-muted);
  --notice-accent: var(--sg-primary);
  --notice-accent-soft: var(--sg-primary-soft);
  position: fixed;
  top: max(7px, env(safe-area-inset-top));
  left: 50%;
  translate: -50% 0;
  z-index: 10010;
  width: max-content;
  max-width: min(620px, calc(100vw - 20px));
  pointer-events: none;
}
.notice-stack-admin {
  --notice-border: var(--admin-line, #dedde7);
  --notice-ink: var(--admin-ink, #292936);
  --notice-muted: var(--admin-muted, #585865);
  --notice-accent: var(--admin-accent, #55588c);
  --notice-accent-soft: var(--admin-accent-soft, #eeedf7);
}
.notice-line {
  --tone: var(--notice-accent);
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) 25px;
  gap: 7px;
  align-items: center;
  padding: 4px 5px 4px 10px;
  background: #fff;
  border: 1px solid var(--notice-border);
  border-radius: 8px;
  box-shadow: 0 5px 16px #17263822;
}
.notice-success { --tone: #246445; }
.notice-warning { --tone: #805213; }
.notice-error { --tone: #963045; }
.notice-symbol { color: var(--tone); }
.notice-text { margin: 0; font-size: 13px; line-height: 1.4; color: var(--notice-muted); overflow-wrap: anywhere; }
.notice-text strong { color: var(--notice-ink); font-weight: 650; }
.notice-close { display: grid; place-items: center; width: 25px; height: 25px; border: 0; border-radius: 5px; background: transparent; color: var(--notice-muted); cursor: pointer; pointer-events: auto; }
.notice-close:hover { background: var(--notice-accent-soft); color: var(--notice-accent); }
.notice-close:focus-visible { outline: 2px solid var(--notice-accent); }
.notice-enter-active, .notice-leave-active { transition: transform .18s ease, opacity .18s ease; }
.notice-enter-from, .notice-leave-to { transform: translateY(-12px); opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .notice-enter-active, .notice-leave-active { transition: none; }
}
</style>
