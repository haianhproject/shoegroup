<!-- Cùng cách trình bày phản hồi thao tác, dùng màu của từng khu vực. -->
<script setup>
import { CircleCheck, CircleX, Info, TriangleAlert, X } from 'lucide-vue-next'

const icons = { success: CircleCheck, error: CircleX, warning: TriangleAlert, info: Info }
const props = defineProps({
  notices: { type: Array, required: true },
  admin: { type: Boolean, default: false },
})
const emit = defineEmits(['dismiss'])
</script>

<template>
  <TransitionGroup
    tag="div"
    name="notice"
    class="notice-stack"
    :class="{ 'notice-stack-admin': props.admin }"
    role="region"
    aria-label="Thông báo thao tác"
  >
    <div
      v-for="notice in props.notices"
      :key="notice.id"
      class="notice-card"
      :class="'notice-' + notice.type"
      :role="notice.type === 'error' ? 'alert' : 'status'"
    >
      <span class="notice-symbol"><component :is="icons[notice.type] || Info" :size="19" aria-hidden="true" /></span>
      <div class="notice-text">
        <strong v-if="notice.title">{{ notice.title }}</strong>
        <p v-if="notice.message">{{ notice.message }}</p>
      </div>
      <button type="button" class="notice-close" aria-label="Đóng thông báo" @click="emit('dismiss', notice.id)">
        <X :size="16" aria-hidden="true" />
      </button>
    </div>
  </TransitionGroup>
</template>

<style scoped>
.notice-stack {
  --notice-border: var(--sg-line);
  --notice-radius: var(--sg-r-lg);
  --notice-ink: var(--sg-ink);
  --notice-muted: var(--sg-muted);
  --notice-accent: var(--sg-primary);
  --notice-accent-soft: var(--sg-primary-soft);
  position: fixed;
  top: calc(var(--sg-header-height, 68px) + 12px);
  right: clamp(12px, 2vw, 24px);
  z-index: 10010;
  display: grid;
  gap: 8px;
  width: min(360px, calc(100vw - 24px));
  pointer-events: none;
}
.notice-stack-admin {
  --notice-border: var(--admin-line, #dedde7);
  --notice-radius: 9px;
  --notice-ink: var(--admin-ink, #292936);
  --notice-muted: var(--admin-muted, #585865);
  --notice-accent: var(--admin-accent, #55588c);
  --notice-accent-soft: var(--admin-accent-soft, #eeedf7);
  top: 72px;
}
.notice-card {
  --tone: var(--notice-accent);
  --wash: var(--notice-accent-soft);
  display: grid;
  grid-template-columns: 33px minmax(0, 1fr) 28px;
  gap: 9px;
  align-items: start;
  padding: 10px;
  background: #fff;
  border: 1px solid var(--notice-border);
  border-radius: var(--notice-radius);
  box-shadow: 0 10px 24px #17263816;
  pointer-events: auto;
}
.notice-success { --tone: #246445; --wash: #eaf5ee; }
.notice-warning { --tone: #805213; --wash: #fff5e3; }
.notice-error { --tone: #963045; --wash: #fff0f1; }
.notice-symbol { display: grid; place-items: center; width: 33px; height: 33px; border-radius: 8px; background: var(--wash); color: var(--tone); }
.notice-text { display: grid; gap: 2px; align-self: center; font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.notice-text strong { font-size: 13px; color: var(--notice-ink); font-weight: 650; }
.notice-text p { margin: 0; color: var(--notice-muted); }
.notice-close { display: grid; place-items: center; width: 28px; height: 28px; border: 0; border-radius: 6px; background: transparent; color: var(--notice-muted); cursor: pointer; }
.notice-close:hover { background: var(--notice-accent-soft); color: var(--notice-accent); }
.notice-close:focus-visible { outline: 2px solid var(--notice-accent); }
.notice-enter-active, .notice-leave-active { transition: transform .18s ease, opacity .18s ease; }
.notice-enter-from, .notice-leave-to { transform: translateY(-5px); opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .notice-enter-active, .notice-leave-active { transition: none; }
}
</style>
