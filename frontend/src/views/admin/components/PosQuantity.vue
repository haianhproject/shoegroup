<script setup>
const props = defineProps({
  value: { type: Number, required: true },
  max: { type: Number, required: true },
  label: { type: String, required: true },
  disabled: Boolean,
})
const emit = defineEmits(['change'])
function commit(event) {
  const input = event.target
  const next = input.value === '' ? props.value : Math.min(props.max, Math.max(1, Math.floor(Number(input.value) || 1)))
  input.value = props.value
  if (next !== props.value) emit('change', next)
}
</script>

<template>
  <div class="pos-quantity-control">
    <button type="button" :disabled="disabled || value <= 1" @click="emit('change', value - 1)" :aria-label="'Giảm số lượng ' + label">−</button>
    <input type="number" min="1" :max="max" step="1" inputmode="numeric" :value="value"
      :disabled="disabled || max <= 0" :aria-label="'Số lượng ' + label" @focus="$event.target.select()"
      @change="commit" @keydown.enter.prevent="$event.target.blur()" @keydown.esc="$event.target.value = value">
    <button type="button" :disabled="disabled || value >= max" @click="emit('change', value + 1)" :aria-label="'Tăng số lượng ' + label">+</button>
  </div>
</template>

<style scoped>
.pos-quantity-control {
  display: inline-flex;
  align-items: stretch;
  flex: none;
  height: 31px;
  border: 1px solid var(--admin-line);
  border-radius: 8px;
  background: white;
  overflow: hidden;
}
.pos-quantity-control button { width: 26px; color: var(--admin-accent-dark); font-size: 16px; line-height: 1; cursor: pointer; }
.pos-quantity-control button:disabled { color: #989aa6; }
.pos-quantity-control button:hover:not(:disabled) { background: var(--admin-accent-soft); }
.pos-quantity-control input {
  appearance: textfield;
  width: 32px;
  min-width: 0;
  padding: 0;
  text-align: center;
  font-size: 13px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.pos-quantity-control input::-webkit-inner-spin-button,
.pos-quantity-control input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.pos-quantity-control :focus-visible { outline-offset: -2px; }
</style>
