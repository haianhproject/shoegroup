<!-- Nội dung khổ dọc dùng cho biên nhận online và hóa đơn tại quầy. -->
<script setup>
import BrandLogo from './BrandLogo.vue'

defineProps({
  title: { type: String, required: true },
  headingId: { type: String, required: true },
  headingTag: { type: String, default: 'h2' },
  code: { type: String, default: '' },
  date: { type: String, default: '' },
  timestamp: { type: String, default: '' },
  items: { type: Array, required: true },
  subtotal: { type: [Number, String], required: true },
  discount: { type: [Number, String], default: 0 },
  shipping: { type: [Number, String], default: null },
  total: { type: [Number, String], required: true },
})

const currency = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' })
const money = value => currency.format(Number(value) || 0)
</script>

<template>
  <article class="receipt-paper" :aria-labelledby="headingId">
    <header class="receipt-paper-heading">
      <BrandLogo :size="19" monochrome />
      <component :is="headingTag" :id="headingId">{{ title }}</component>
      <p>
        <strong v-if="code">#{{ code }}</strong>
        <time v-if="date" :datetime="timestamp || undefined">{{ date }}</time>
      </p>
    </header>

    <dl class="receipt-paper-details">
      <slot name="details" />
    </dl>

    <div v-if="items.length" class="receipt-paper-items" role="region" aria-label="Sản phẩm trên hóa đơn" :tabindex="items.length > 2 ? 0 : undefined">
      <table>
        <thead>
          <tr>
            <th scope="col">Sản phẩm</th>
            <th scope="col"><abbr title="Số lượng">SL</abbr></th>
            <th scope="col">Thành tiền</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(item, index) in items" :key="item.key ?? index">
            <td>
              <strong>{{ item.name }}</strong>
              <small v-if="item.variant">{{ item.variant }}</small>
              <small v-if="item.quantity > 1">{{ money(item.unitPrice) }} / đôi</small>
            </td>
            <td>{{ item.quantity }}</td>
            <td>{{ money(item.unitPrice * item.quantity) }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <dl class="receipt-paper-totals">
      <div><dt>Tiền hàng</dt><dd>{{ money(subtotal) }}</dd></div>
      <div v-if="discount > 0"><dt>Giảm giá</dt><dd>−{{ money(discount) }}</dd></div>
      <div v-if="shipping != null"><dt>Phí giao hàng</dt><dd>{{ shipping > 0 ? money(shipping) : 'Miễn phí' }}</dd></div>
      <div class="receipt-paper-grand"><dt>Tổng thanh toán</dt><dd>{{ money(total) }}</dd></div>
      <slot name="settlement" />
    </dl>
  </article>
</template>

<style scoped>
.receipt-paper {
  --paper-ink: var(--admin-ink, var(--sg-ink, #233341));
  --paper-muted: var(--admin-muted, var(--sg-muted, #546474));
  --paper-line: var(--admin-line, var(--sg-line, #d9e2e8));
  --paper-accent: var(--admin-accent-dark, var(--sg-primary, #1b5c80));
  padding: clamp(14px, 3vw, 22px);
  padding-block: clamp(12px, 2.4dvh, 20px);
  color: var(--paper-ink);
  background: #fff;
  font-size: 13px;
  line-height: 1.42;
  font-variant-numeric: tabular-nums;
}

.receipt-paper-heading { text-align: center; padding-bottom: 11px; }
.receipt-paper-heading :deep(.brand-logo) { color: var(--paper-accent); }
.receipt-paper-heading :is(h1, h2) { margin: 5px 0 3px; font: inherit; font-size: 19px; font-weight: 720; }
.receipt-paper-heading p { margin: 0; display: flex; flex-wrap: wrap; justify-content: center; gap: 2px 9px; color: var(--paper-muted); font-size: 11px; }
.receipt-paper-heading strong { color: var(--paper-ink); overflow-wrap: anywhere; }

.receipt-paper-details, .receipt-paper-totals { display: grid; gap: 4px; padding-block: 9px; margin: 0; border-top: 1px solid var(--paper-line); }
.receipt-paper-details :deep(div), .receipt-paper-totals :deep(div) { display: flex; justify-content: space-between; align-items: baseline; gap: 6px 12px; }
.receipt-paper-details :deep(dt), .receipt-paper-totals :deep(dt) { color: var(--paper-muted); }
.receipt-paper-details :deep(dt) { flex: 0 0 auto; }
.receipt-paper-details :deep(dd), .receipt-paper-totals :deep(dd) { min-width: 0; margin: 0; text-align: right; font-weight: 550; overflow-wrap: anywhere; }
.receipt-paper-details :deep(small) { display: block; font-size: 11px; font-weight: 400; color: var(--paper-muted); }
.receipt-paper-details :deep(.receipt-paid) { color: #246147; font-weight: 650; }

.receipt-paper-items { max-height: clamp(92px, 21dvh, 160px); overflow-y: auto; overscroll-behavior: contain; border-top: 1px dashed var(--paper-line); }
.receipt-paper-items table { width: 100%; border-collapse: separate; border-spacing: 0; color: inherit; }
.receipt-paper-items th { position: sticky; top: 0; background: #fff; font-size: 11px; font-weight: 650; color: var(--paper-muted); border-bottom: 1px solid var(--paper-line); }
.receipt-paper-items :is(th, td) { padding: 6px 0; vertical-align: top; text-align: left; }
.receipt-paper-items :is(th, td):nth-child(2) { padding-inline: 8px; text-align: center; }
.receipt-paper-items :is(th, td):last-child { text-align: right; white-space: nowrap; }
.receipt-paper-items td:first-child { overflow-wrap: anywhere; }
.receipt-paper-items tr + tr td { border-top: 1px solid var(--paper-line); }
.receipt-paper-items abbr { text-decoration: none; }
.receipt-paper-items td strong { font-weight: 650; }
.receipt-paper-items td small { display: block; color: var(--paper-muted); font-size: 11px; }

.receipt-paper-totals { padding-bottom: 0; border-top-style: dashed; }
.receipt-paper-totals .receipt-paper-grand { align-items: baseline; margin: 3px 0 1px; padding-block: 7px 2px; border-top: 1px solid var(--paper-line); }
.receipt-paper-grand dt { color: var(--paper-ink); font-weight: 650; }
.receipt-paper-grand dd { color: var(--paper-accent); font-size: clamp(18px, 5vw, 23px); font-weight: 750; white-space: nowrap; }

@media print {
  .receipt-paper-items { max-height: none; overflow: visible; }
  .receipt-paper-items th { position: static; }
}
</style>
