<script setup>
import { formatDateOnly, formatPromotionDate, promotionDateInput } from '../adminStore'

defineProps({ start: String, end: String })

// Các chương trình tính trọn ngày chỉ cần ghi ngày. Giữ giờ khi có mốc cụ thể.
function label(value, endOfDay = false) {
  const local = promotionDateInput(value, endOfDay)
  if (!local) return '—'
  const time = local.slice(11, 19)
  const day = formatDateOnly(local)
  if (time === (endOfDay ? '23:59:59' : '00:00:00')) return day
  return day + ' ' + (time.endsWith(':00') ? time.slice(0, 5) : time)
}
</script>

<template>
  <div class="promotion-period">
    <span :title="formatPromotionDate(start)">Từ {{ label(start) }}</span>
    <span :title="formatPromotionDate(end, true)">Đến {{ label(end, true) }}</span>
  </div>
</template>
