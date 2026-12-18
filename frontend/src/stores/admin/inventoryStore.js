// Số liệu tồn kho, giá và số lượng biến thể.
import { normalizeStatusText } from '@/stores/orderStore';
import { computed } from 'vue';
import { db, formatPrice } from './core';
import { isOrderInProgress } from '@/services/orderQueue';


/* ---------------- BADGE COUNTS ---------------- */
export function isPaymentSettled(o) {
  const status = normalizeStatusText(o?.payment_status || "");
  return ["da thanh toan", "cho hoan tien", "hoan tien"].includes(status);
}
export const pendingOrdersCount = computed(
  () => db.orders.filter((o) => o.status === "Chờ xác nhận").length,
);
export const lowStockCount = computed(
  () =>
    db.inventory.filter((v) => Number(v.stock) === 0).length,
);
export const incompleteOrdersCount = computed(
  () =>
    db.orders.filter(
      isOrderInProgress,
    ).length,
);
export const outOfStockProductsCount = computed(() => {
  const stockByProduct = {};
  db.inventory.forEach((v) => {
    if(v.active===false) return;
    const pid = String(v.product_id);
    stockByProduct[pid] = (stockByProduct[pid] || 0) + (Number(v.stock) || 0);
  });
  return db.products.filter((p) => {
    if (p.active === false) return false;
    const total = stockByProduct[String(p.id)] || 0;
    return total <= 0;
  }).length;
});
export const activeProductCount = computed(
  () => db.products.filter((p) => p.active !== false).length,
);
export const categoryCount = computed(() => db.categories.length);
export const brandCount = computed(() => db.brands.length);
export const materialCount = computed(() => db.materials.length);
export const colorCount = computed(() => db.colors.length);
export const sizeCount = computed(() => db.sizes.length);
export const discountCount = computed(() => db.discounts.length);
export const customerCount = computed(() => db.customers.length);

export function productVariants(productId) {
  const rows = db.inventory.filter(
    (v) => String(v.product_id) === String(productId),
  );
  if (rows.length) return rows;
  const p = db.products.find((x) => String(x.id) === String(productId));
  if (!p || !Array.isArray(p.variants)) return [];
  return p.variants.map((v) => ({
    id: v.id ?? v.ProductVariantID,
    product_id: productId,
    size: String(v.size ?? v.Size ?? ""),
    color: v.color ?? v.ColorName ?? "",
    color_hex: v.hex ?? v.color_hex ?? v.ColorHex ?? "",
    sku: v.sku ?? v.ChildSKU ?? "",
    stock: Number(v.stock ?? v.StockQuantity ?? 0) || 0,
    version: v.version ?? v.Version,
    price: v.price ?? v.SalePrice,
    active: v.active ?? v.IsActive ?? true,
    standard:v.standard ?? v.SizeStandard ?? "EU",
    size_id:v.size_id ?? v.SizeID,
    color_id:v.color_id ?? v.ColorID,
  }));
}


export function productPriceLabel(product) {
  const variants = productVariants(product.id);
  const active = variants.filter(v => v.active !== false);
  const prices = (active.length ? active : variants)
    .map(v => Number(v.price))
    .filter(n => Number.isFinite(n) && n > 0);
  let min = prices.length ? Math.min(...prices) : Number(product.min_price);
  let max = prices.length ? Math.max(...prices) : Number(product.max_price);
  // Fallback về product.price khi min/max chưa hợp lệ
  if (!Number.isFinite(min) || min <= 0) min = Number(product.price) || 0;
  if (!Number.isFinite(max) || max <= 0) max = min;
  if (max < min) [min,max]=[max,min];
  if (!Number.isFinite(min) || min <= 0) return 'Chưa có giá';
  return formatPrice(min) + (max > min ? ' - ' + formatPrice(max) : '');
}
export function productVariantCount(productId) {
  const n = productVariants(productId).length;
  if (n) return n;
  const p = db.products.find((x) => String(x.id) === String(productId));
  return p ? Number(p.variant_count) || 0 : 0;
}
export function productStockTotal(productId) {
  const rows = productVariants(productId);
  const p = db.products.find((x) => String(x.id) === String(productId));
  if (rows.length) {
    const variants = p?.active === false ? rows : rows.filter(v => v.active !== false);
    return variants.reduce((sum, variant) => sum + (Number(variant.stock) || 0), 0);
  }
  return p ? Number(p.total_stock) || 0 : 0;
}
