<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { ChevronDown } from 'lucide-vue-next'
import { activePosOrder, applyPosCoupon, clearPosCoupon, formatDiscountValue, posCouponList } from '../adminStore'

const props = defineProps({ disabled: Boolean, dropUp: Boolean, compact: Boolean })
const appliedCode = computed(() => activePosOrder.value.coupon_code || '')
const input = ref(null)
const text = ref(appliedCode.value)
const expanded = ref(false)
const highlighted = ref(-1)
const error = ref('')
const options = computed(() => {
  const search = text.value === appliedCode.value ? '' : text.value.trim().toLowerCase()
  const coupons = posCouponList.value.filter(coupon =>
    [coupon.code, coupon.name].some(value => String(value || '').toLowerCase().includes(search)),
  )
  return [{ code: '', label: 'Không giảm giá' }, ...coupons.map(coupon => ({
    code: coupon.code,
    label: coupon.code,
    detail: coupon.name || (coupon.discount_type === 'freeship' ? 'Miễn phí vận chuyển' : formatDiscountValue(coupon)),
  }))]
})
const optionId = index => `pos-coupon-option-${index}`
const activeOption = computed(() => expanded.value && options.value[highlighted.value])

function resetInput() {
  text.value = appliedCode.value
  expanded.value = false
  highlighted.value = -1
  error.value = ''
}
watch([activePosOrder, appliedCode, () => props.disabled], resetInput)

function onInput() {
  expanded.value = true
  highlighted.value = -1
  error.value = ''
}

function toggleOptions() {
  if (expanded.value) {
    resetInput()
    return
  }
  input.value?.focus()
  expanded.value = true
}

function onFocusOut(event) {
  if (!event.currentTarget.contains(event.relatedTarget)) resetInput()
}

function choose(code) {
  expanded.value = false
  highlighted.value = -1
  if (!code) clearPosCoupon()
  else {
    error.value = applyPosCoupon(code)
    if (error.value) {
      text.value = code
      return
    }
  }
  resetInput()
}

function confirm(event) {
  if (event.isComposing) return
  event.preventDefault()
  choose(activeOption.value?.code ?? text.value.trim())
}

async function moveHighlight(direction) {
  expanded.value = true
  const count = options.value.length
  if (!activeOption.value) highlighted.value = direction > 0 ? 0 : count - 1
  else highlighted.value = (highlighted.value + direction + count) % count
  await nextTick()
  document.getElementById(optionId(highlighted.value))?.scrollIntoView({ block: 'nearest' })
}
</script>

<template>
  <div class="pos-coupon" :class="{ 'is-compact': compact, 'is-drop-up': dropUp }" @focusout="onFocusOut">
    <label for="pos-coupon-input">Ưu đãi</label>
    <div class="pos-coupon-control">
      <input
        id="pos-coupon-input" ref="input" v-model="text" type="text" class="sg-input"
        role="combobox" aria-autocomplete="list" aria-controls="pos-coupon-options"
        :aria-expanded="expanded" :aria-activedescendant="activeOption ? optionId(highlighted) : undefined"
        :aria-invalid="!!error" :aria-describedby="error ? 'pos-coupon-error' : undefined"
        placeholder="Chọn hoặc nhập mã" autocomplete="off" autocapitalize="characters"
        enterkeyhint="done" spellcheck="false" maxlength="50"
        :disabled="disabled"
        @input="onInput" @click="expanded = true" @keydown.enter="confirm"
        @keydown.down.prevent="moveHighlight(1)" @keydown.up.prevent="moveHighlight(-1)"
        @keydown.esc.stop="resetInput"
      >
      <button
        type="button" class="pos-coupon-toggle" tabindex="-1" :disabled="disabled"
        :aria-label="expanded ? 'Đóng danh sách ưu đãi' : 'Mở danh sách ưu đãi'"
        @mousedown.prevent @click="toggleOptions"
      ><ChevronDown :size="16" aria-hidden="true" /></button>
      <ul v-show="expanded" id="pos-coupon-options" class="pos-coupon-list" role="listbox" aria-label="Mã giảm giá">
        <li
          v-for="(option, index) in options" :id="optionId(index)" :key="option.code"
          role="option" :aria-selected="option.code === appliedCode"
          :class="{ 'is-highlighted': highlighted === index }"
          @mousedown.prevent @click="choose(option.code)"
        >
          <span>{{ option.label }}</span>
          <small v-if="option.detail">{{ option.detail }}</small>
        </li>
      </ul>
    </div>
    <p v-if="error" id="pos-coupon-error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.pos-coupon { margin-bottom: 12px; }
.pos-coupon.is-compact { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 4px 10px; margin-bottom: 6px; }
.pos-coupon label { display: block; margin-bottom: 6px; color: var(--admin-muted); font-size: 11px; text-transform: uppercase; }
.pos-coupon.is-compact label { margin-bottom: 0; color: var(--admin-muted); font-size: 12px; font-weight: 600; text-transform: none; letter-spacing: 0; white-space: nowrap; }
.pos-coupon.is-compact p { grid-column: 1 / -1; margin-top: 2px; }
.pos-coupon-control { position: relative; min-width: 0; }
.pos-coupon-control input.sg-input { padding-right: 40px; }
.pos-coupon.is-compact .pos-coupon-control input.sg-input { min-height: 32px; height: 32px; padding: 5px 34px 5px 10px; font-size: 12.5px; }
.pos-coupon-toggle {
  position: absolute;
  top: 1px;
  right: 1px;
  bottom: 1px;
  display: grid;
  place-items: center;
  width: 38px;
  border-radius: 0 7px 7px 0;
  color: var(--admin-muted);
  cursor: pointer;
}
.pos-coupon.is-compact .pos-coupon-toggle { width: 32px; }
.pos-coupon-toggle:hover { color: var(--admin-ink); background: var(--admin-canvas); }
.pos-coupon-list {
  position: absolute;
  z-index: 25;
  inset: calc(100% + 4px) 0 auto;
  max-height: min(210px, 36vh);
  margin: 0;
  padding: 4px;
  overflow: auto;
  list-style: none;
  border: 1px solid var(--admin-line);
  border-radius: 8px;
  background: #fff;
  box-shadow: 0 8px 20px #0f172a15;
}
.pos-coupon.is-drop-up .pos-coupon-list { inset: auto 0 calc(100% + 4px); box-shadow: 0 -8px 24px #0f172a18; }
.pos-coupon-list li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 8px;
  padding: 8px 10px;
  border-radius: 5px;
  font-size: 12px;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.pos-coupon-list li:is(:hover, .is-highlighted) { background: var(--admin-canvas); }
.pos-coupon-list li[aria-selected="true"] { color: var(--admin-accent-dark); background: var(--admin-accent-soft); font-weight: 600; }
.pos-coupon-list small { color: var(--admin-muted); font-size: 11px; }
.pos-coupon p { margin: 5px 0 0; color: var(--admin-danger); font-size: 12px; }
</style>
