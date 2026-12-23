// Bán hàng tại quầy và hóa đơn chờ.
import { notify, db, formatRecordCode, ADMIN_READ_TIMEOUT_MS, apiWrite, api, plainText,
  formatPrice, getDisplayName } from './core';
import { logout, currentUser } from '@/stores/authStore';
import { reactive, ref, computed, watch } from 'vue';
import { printInvoice } from './receipt';
import { getDiscountStatus } from './discountStore';
import { validatePosCustomer } from '@/services/posCustomer';
import { getCheckoutAttempt, clearCheckoutAttempt } from '@/services/checkoutAttempt';
import { formatOrderCode } from '@/services/orderCode';
import { refreshOrders } from './data';


export function handleLogout() {
  if (posCartBusy.value || posSubmitting.value) {
    notify("Vui lòng chờ cập nhật giỏ tại quầy hoàn tất trước khi đăng xuất.", "info");
    return false;
  }
  rememberPosDrafts();
  posCartId.value=null;
  posPendingCarts.value=[];
  posDrafts.clear();
  clearPosOrderLocally();
  posCartReady.value = false;
  posConfirmModal.open = false;
  posInvoiceModal.open = false;
  posInvoiceModal.orderId = null;
  if (typeof logout === "function") logout();
  notify("Đã đăng xuất", "info");
  return true;
}

/* POS: mỗi hóa đơn chờ có giỏ và bản nháp khách hàng riêng. */
function newPosCode() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return (
    "Q" +
    String(d.getFullYear()).slice(2) +
    p(d.getMonth() + 1) +
    p(d.getDate()) +
    "-" +
    p(d.getHours()) +
    p(d.getMinutes()) +
    p(d.getSeconds())
  );
}
function newPosOrder() {
  return reactive({
    code: newPosCode(),
    customer_type: "Khách lẻ",
    customer_name: "",
    customer_phone: "",
    customer_note: "",
    customer_id: null,
    cart: [],
    coupon_code: "",
    payment_method: "Tiền mặt",
    cash_given: 0,
    cash_given_auto: true,
  });
}
const posOrder = ref(newPosOrder());
export const activePosOrder = computed(() => posOrder.value);
export const posCartBusy = ref(false);
export const posCartReady = ref(false);
const posCartRevision = ref(0);
export const posPendingCarts = ref([]);
export const posCartId = ref(null);
const posDrafts = new Map();
const draftStorageKey = () => 'shoegroup_pos_drafts_' + (currentUser.value?.id_user || currentUser.value?.id || 'guest');
const isDraft = id => typeof id === 'string' && id.startsWith('draft:');
const draftId = key => 'draft:' + key;

function newDraftTab() {
  const used = new Set(posPendingCarts.value.filter(tab => tab.local).map(tab => tab.code));
  let number = 1;
  while (used.has(String(number))) number++;
  return { id: draftId(crypto.randomUUID()), code: String(number), local: true, item_count: 0, revision: 0 };
}

function rememberPosDrafts() {
  try {
    if(posCartId.value) posDrafts.set(String(posCartId.value),JSON.parse(JSON.stringify(posOrder.value)));
    sessionStorage.setItem(draftStorageKey(), JSON.stringify({
      day: new Date().toLocaleDateString('en-CA'), drafts: [...posDrafts],
      tabs: posPendingCarts.value.filter(tab => tab.local),
      selected: isDraft(posCartId.value) ? posCartId.value : null,
    }));
  } catch {}
}
function loadStoredDrafts() {
  try {
    const saved=JSON.parse(sessionStorage.getItem(draftStorageKey()) || 'null');
    if (saved?.day !== new Date().toLocaleDateString('en-CA')) return;
    for (const [key,draft] of saved.drafts) posDrafts.set(key,draft);
    posPendingCarts.value = (saved.tabs || []).filter(tab => tab.local && isDraft(tab.id));
    if (posPendingCarts.value.some(tab => tab.id === saved.selected)) selectDraft(saved.selected);
  } catch {}
}
function restorePosDraft(id) {
  const draft = posDrafts.get(String(id)) || newPosOrder();
  if (draft.cash_given_auto === undefined) draft.cash_given_auto = !(Number(draft.cash_given) > 0);
  return draft;
}
watch(posOrder,rememberPosDrafts,{deep:true});

function clearPosOrderLocally() {
  posOrder.value = newPosOrder();
  posCustomerSearch.value = "";
}

function selectDraft(id) {
  posCartId.value = id;
  posCartRevision.value = 0;
  posOrder.value = restorePosDraft(id);
  posOrder.value.cart = [];
  posCustomerSearch.value = "";
}

export function applyPosStockUpdates(updates = []) {
  for (const update of updates) {
    const variant = db.inventory.find((v) => String(v.id) === String(update.id));
    if (variant && Number(update.version || 0) >= Number(variant.version || 0)) {
      variant.stock = Number(update.stock);
      variant.version = Number(update.version || 0);
    }
  }
}

// Giữ thứ tự các tab khi máy chủ cấp mã CQ, kể cả sau khi mất phản hồi lần giữ hàng đầu.
function syncPosTabs(carts) {
  const saved = new Map(carts.map(cart => [cart.id, { ...cart, code: cart.code || formatRecordCode("CQ", cart.id) }]));
  const issued = new Map(carts.filter(c => c.draft_key).map(c => [draftId(c.draft_key), c.id]));
  const tabs = [];
  for (const tab of posPendingCarts.value) {
    const id = issued.get(tab.id) ?? tab.id;
    if (id !== tab.id) {
      if (posDrafts.has(tab.id)) posDrafts.set(String(id), posDrafts.get(tab.id));
      if (posCartId.value === tab.id) posCartId.value = id;
    }
    if (saved.has(id)) {
      tabs.push(saved.get(id));
      saved.delete(id);
    } else if (isDraft(id)) tabs.push(tab);
  }
  posPendingCarts.value = [...tabs, ...saved.values()];
  if (!posPendingCarts.value.length) posPendingCarts.value.push(newDraftTab());
  const ids = new Set(posPendingCarts.value.map(c => String(c.id)));
  for(const id of posDrafts.keys()) if(!ids.has(id)) posDrafts.delete(id);
}

function applyPosCart(data) {
  applyPosStockUpdates([...data.items.map(item => ({ id: item.variant_id, stock: item.stock, version: item.version })), ...(data.stockUpdates || [])]);
  if (data.carts) syncPosTabs(data.carts);
  // Khi đang nhập phiếu tạm, không lấy sản phẩm của phiếu khác từ lần làm mới định kỳ.
  const id = isDraft(posCartId.value) ? posCartId.value : data.cart_id ?? posPendingCarts.value[0]?.id;
  if (id && id !== posCartId.value) {
    posOrder.value = restorePosDraft(id);
    posCustomerSearch.value = "";
  }
  posCartId.value = id ?? null;
  posCartRevision.value = isDraft(id) ? 0 : data.revision;
  activePosOrder.value.cart = isDraft(id) ? [] : data.items.map((item) => {
    const product = db.products.find((p) => String(p.id) === String(item.product_id));
    return {
      ...item,
      key: item.variant_id,
      price: effectiveVariantPrice(product || { price: item.base_price }, { ...item, id: item.variant_id }),
    };
  });
  posCartReady.value = true;
  rememberPosDrafts();
}

async function readPosCart() {
  if (!posCartId.value && !posPendingCarts.value.length) loadStoredDrafts();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ADMIN_READ_TIMEOUT_MS);
  let result;
  try {
    const selected = posCartId.value;
    const remote = selected && !isDraft(selected);
    const read = id => apiWrite("/pos/cart" + (id ? "?cart_id=" + id : ""), { signal:controller.signal });
    result = await read(remote ? selected : null);
    if ([404,409].includes(result.status) && remote) result = await read();
    if (isDraft(selected) && result.ok) {
      const issued = result.data?.carts?.find(c => c.draft_key && draftId(c.draft_key) === selected);
      if (issued && issued.id !== result.data.cart_id) result = await read(issued.id);
    }
  } finally { clearTimeout(timer); }
  const response = result?.ok ? result.data : null;
  if (!response?.success) {
    posCartReady.value = false;
    notify("Không tải được giỏ tại quầy. Vui lòng tải lại trước khi bán hàng.", "error");
    return false;
  }
  applyPosCart(response);
  return true;
}

export async function loadPosCart() {
  if (posCartBusy.value || posSubmitting.value) return;
  posCartBusy.value = true;
  try { return await readPosCart(); }
  finally { posCartBusy.value = false; }
}

async function writePosCart(variantId, quantity) {
  if (posCartBusy.value || posSubmitting.value || !posCartReady.value) return false;
  const local = isDraft(posCartId.value);
  if (local && !quantity) return false;
  const base = local ? '/pos/cart/drafts/' + posCartId.value.slice('draft:'.length) : '/pos/cart';
  const path = variantId == null ? base : base + '/items/' + variantId;
  posCartBusy.value = true;
  try {
    const result = await apiWrite(path, {
      method: variantId == null ? "DELETE" : "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quantity, cart_id: local ? null : posCartId.value, revision: posCartRevision.value }),
    });
    if (!result.ok) {
      notify(result.data?.message || "Chưa xác nhận được thay đổi giỏ. Đang tải lại để kiểm tra.", "error");
      await readPosCart();
      const inventory = await api("/inventory");
      if (Array.isArray(inventory)) applyPosStockUpdates(inventory);
      return false;
    }
    applyPosCart(result.data);
    return true;
  } finally { posCartBusy.value = false; }
}

export async function resetPosOrder() {
  if (posCartBusy.value || posSubmitting.value || !posCartReady.value) return;
  if (isDraft(posCartId.value) || await writePosCart(null)) clearPosOrderLocally();
}
export async function switchPosCart(id) {
  if(posCartBusy.value || posSubmitting.value || String(id)===String(posCartId.value)) return;
  rememberPosDrafts();
  if (isDraft(id)) {
    selectDraft(id);
    rememberPosDrafts();
    return;
  }
  posCartId.value=id;
  posOrder.value=restorePosDraft(id);
  posCustomerSearch.value="";
  posCartReady.value=false;
  await loadPosCart();
}
export async function addPendingPosCart() {
  if (posCartBusy.value || posSubmitting.value || !posCartReady.value) return;
  const tab = newDraftTab();
  posPendingCarts.value.push(tab);
  await switchPosCart(tab.id);
}
export async function closePendingPosCart(id) {
  if (posCartBusy.value || posSubmitting.value || posConfirmModal.open || !posCartReady.value) return false;
  const cart = posPendingCarts.value.find(row => String(row.id) === String(id));
  if (!cart) return false;
  if (cart.local) {
    if (posPendingCarts.value.length === 1) return false;
    posPendingCarts.value = posPendingCarts.value.filter(row => row.id !== cart.id);
    posDrafts.delete(cart.id);
    if (posCartId.value === cart.id) {
      posCartId.value = null;
      await switchPosCart(posPendingCarts.value[0].id);
    }
    rememberPosDrafts();
    return true;
  }
  posCartBusy.value = true;
  try {
    rememberPosDrafts();
    const result = await apiWrite('/pos/carts/' + cart.id, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: cart.revision, current_cart_id: isDraft(posCartId.value) ? null : posCartId.value }),
    });
    if (!result.ok) {
      notify(result.data?.message || 'Chưa xác nhận được việc xóa hóa đơn. Đang tải lại để kiểm tra.', 'error');
      await readPosCart();
      const inventory = await api('/inventory');
      if (Array.isArray(inventory)) applyPosStockUpdates(inventory);
      return false;
    }
    applyPosCart(result.data);
    rememberPosDrafts();
    notify('Đã xóa hóa đơn chờ và trả lại hàng đang giữ vào kho.', 'success');
    return true;
  } finally { posCartBusy.value = false; }
}
export const posInvoiceModal = reactive({
  open: false,
  orderId: null,
  code: "",
  customer_name: "",
  customer_phone: "",
  payment_method: "",
  items: [],
  subtotal: 0,
  discount: 0,
  total: 0,
  handled_by: "",
  completed_at: null,
  cash_given: null,
  change: null,
});
export const posInvoiceCompletedAt = computed(() => {
  if (posInvoiceModal.completed_at || !posInvoiceModal.orderId) return posInvoiceModal.completed_at;
  const order = db.orders.find(row => String(row.id) === String(posInvoiceModal.orderId)
    && (row.payment_confirmed_at || row.received_confirmed_at));
  return order?.payment_confirmed_at || order?.received_confirmed_at || null;
});
export function closePosInvoice() {
  posInvoiceModal.open = false;
}
export function openLastPosInvoice() {
  if (posInvoiceModal.orderId) {
    posInvoiceModal.open = true;
  }
}
export function printPosInvoice() {
  if (!posInvoiceModal.orderId) return;
  printInvoice({
    id: posInvoiceModal.orderId,
    tracking_code: posInvoiceModal.code,
    customer_name: posInvoiceModal.customer_name,
    customer_phone: posInvoiceModal.customer_phone,
    payment_method: posInvoiceModal.payment_method,
    total: posInvoiceModal.total,
    subtotal: posInvoiceModal.subtotal,
    discount: posInvoiceModal.discount,
    products: posInvoiceModal.items,
    channel: 'Offline',
    handled_by: posInvoiceModal.handled_by,
    payment_confirmed_at: posInvoiceCompletedAt.value,
    status: 'Đã nhận hàng',
    cash_given: posInvoiceModal.cash_given,
  });
}
export const posSearch = ref("");
export const posSizeFilter = ref("");
export const posColorFilter = ref("");

function activeVariantDiscount(productId, color, variantId) {
  const now = Date.now();
  return db.variantDiscounts
    .filter((discount) => {
      if (String(discount.product_id) !== String(productId)) return false;
      const scope = discount.apply_scope === "variant" ? "variant" : "color";
      if (scope === "variant") {
        if (String(discount.variant_id) !== String(variantId)) return false;
      } else if (String(discount.color || "") !== String(color || "")) return false;
      if (discount.active === false || discount.active === 0) return false;
      const start = discount.start_date ? new Date(discount.start_date).getTime() : null;
      const end = discount.end_date ? new Date(discount.end_date).getTime() : null;
      if ((start && start > now) || (end && end < now)) return false;
      const limit = Number(discount.quantity || 0);
      return limit <= 0 || Number(discount.used || 0) < limit;
    })
    .sort((a, b) => Number(b.id || 0) - Number(a.id || 0))[0] || null;
}

function effectiveVariantPrice(product, variant) {
  const base = Math.max(0, Number(variant?.price ?? variant?.base_price ?? ((Number(product?.price) || 0) + (Number(variant?.price_adjustment) || 0))));
  const discount = activeVariantDiscount(variant?.product_id ?? product?.id, variant?.color, variant?.id);
  if (!discount) return base;
  const value = Number(discount.value) || 0;
  if (discount.discount_type === "Cố định") {
    return value > 0 && value < base ? value : base;
  }
  let reduction = (base * value) / 100;
  const cap = Number(discount.max_discount) || 0;
  if (cap > 0) reduction = Math.min(reduction, cap);
  return Math.round(Math.max(0, base - reduction) * 100) / 100;
}

function posProductAttributes(product) {
  const lookup = (rows, id) => rows.find(row => String(row.id) === String(id))?.name || "";
  return {
    product_code: product?.code,
    brand: product?.brand || lookup(db.brands, product?.brand_id),
    category: product?.category || lookup(db.categories, product?.category_id),
    material: lookup(db.materials, product?.material_id),
    description: product?.description || "",
  };
}

export const posCatalogVariants = computed(() => {
  const list = [];
  const covered = new Set();
  db.inventory.forEach((v) => {
    covered.add(String(v.product_id));
    if(v.active===false) return;
    const p = db.products.find((x) => String(x.id) === String(v.product_id));
    if (p && p.active === false) return;
    list.push({
      id: v.id,
      variant_id: v.id,
      product_id: v.product_id,
      product_name: v.product_name || (p ? p.name : "Sản phẩm"),
      ...posProductAttributes(p),
      color: v.color,
      color_hex: v.color_hex,
      size: v.size,
      standard:v.standard || 'EU',
      sku: v.sku,
      stock: Math.max(0, Number(v.stock) || 0),
      image: v.image_url || (p ? p.image_url : ""),
      price: effectiveVariantPrice(p, v),
    });
  });
  db.products.forEach((p) => {
    if (p.active === false) return;
    if (covered.has(String(p.id))) return;
    const pIdStr = "p-" + p.id;
    list.push({
      id: pIdStr,
      variant_id: null,
      product_id: p.id,
      product_name: p.name,
      ...posProductAttributes(p),
      color: "",
      color_hex: "",
      size: "",
      sku: p.sku || "",
      stock: 0,
      no_variant: true,
      image: p.image_url || "",
      price: Number(p.price) || 0,
    });
  });
  return list;
});
const posSizeKey = variant => `${variant.standard || 'EU'}|${variant.size}`;
export const posSizeOptions = computed(() => [...new Map(posCatalogVariants.value
  .filter(v => v.size).map(v => [posSizeKey(v), { value: posSizeKey(v), label: `${v.standard || 'EU'} ${v.size}` }])).values()]
  .sort((a, b) => a.label.localeCompare(b.label, 'vi', { numeric: true })));
export const posColorOptions = computed(() => [...new Set(posCatalogVariants.value.map(v => v.color).filter(Boolean))]
  .sort((a, b) => a.localeCompare(b, 'vi')));
export const posVariants = computed(() => {
  const terms = plainText(posSearch.value).split(/\s+/).filter(Boolean);
  return posCatalogVariants.value.filter(v => {
    if (posSizeFilter.value && posSizeKey(v) !== posSizeFilter.value) return false;
    if (posColorFilter.value && v.color !== posColorFilter.value) return false;
    if (!terms.length) return true;
    const fields = [v.product_name, v.color, v.size, v.standard, v.sku, v.brand,
      v.category, v.material, v.product_code || formatRecordCode("SP", v.product_id)].map(plainText);
    return terms.every(term => fields.some(field => field.includes(term)));
  }).sort((a, b) => Number(a.stock <= 0) - Number(b.stock <= 0));
});

// Chỉ gom biến thể đã qua bộ lọc. Phiếu bán vẫn giữ từng mã biến thể riêng.
export function groupPosProducts(variants, selected = {}) {
  const groups = new Map();
  for (const v of variants) {
    if (!groups.has(v.product_id)) groups.set(v.product_id, new Map());
    const colors = groups.get(v.product_id);
    if (!colors.has(v.color)) colors.set(v.color, []);
    colors.get(v.color).push(v);
  }
  return Array.from(groups, ([id, colors]) => {
    const choices = Array.from(colors.values(), sizes => {
      sizes.sort((a, b) => posSizeKey(a).localeCompare(posSizeKey(b), "vi", { numeric: true }));
      return { sizes, first: sizes.find(v => v.stock > 0) || sizes[0] };
    });
    const color = choices.find(c => c.sizes.some(v => v.id === selected[id])) ||
      choices.find(c => c.first.stock > 0) || choices[0];
    const variant = color.sizes.find(v => v.id === selected[id]) || color.first;
    return { id, choices, sizes: color.sizes, variant };
  });
}
export async function addToCart(v, qty) {
  const order = activePosOrder.value;
  const n = Number(qty);
  if (!Number.isSafeInteger(n) || n < 1 || !v.variant_id) {
    notify("Chọn biến thể và nhập số lượng nguyên dương.", "error");
    return false;
  }
  const available = posVariants.value.find((item) => String(item.id) === String(v.id))?.stock || 0;
  if (n > available) {
    notify(`Kho không đủ (chỉ còn ${available})`, "error");
    return false;
  }
  const key = String(v.id);
  const existing = order.cart.find((c) => String(c.key) === key);
  return writePosCart(v.variant_id, (existing?.quantity || 0) + n);
}
export async function removeCartItem(i) {
  const item = activePosOrder.value.cart[i];
  if (item) return writePosCart(item.variant_id, 0);
}
export function posCartItemMax(c) {
  const stock = db.inventory.find((v) => String(v.id) === String(c.variant_id))?.stock ?? c.stock;
  return Math.min(1000000, c.quantity + Math.max(0, Number(stock) || 0));
}
export async function validateCartItemQty(c, requestedQuantity) {
  const quantity = Math.min(posCartItemMax(c), Math.max(1, Math.floor(Number(requestedQuantity) || 1)));
  if (quantity === c.quantity) return true;
  return writePosCart(c.variant_id, quantity);
}
export const posSubtotal = computed(() => {
  const amount = activePosOrder.value.cart.reduce(
    (s, c) => s + (Number(c.price) || 0) * (Number(c.quantity) || 0),
    0,
  );
  return Math.round(amount * 100) / 100;
});
export const posCouponList = computed(() =>
  db.discounts.filter((d) => getDiscountStatus(d).label === 'Đang diễn ra'),
);
function findPosCoupon(code) {
  const key = String(code ?? "").trim().toUpperCase();
  return key ? db.discounts.find(d => String(d.code).toUpperCase() === key) : undefined;
}
function posCouponError(coupon) {
  if (!coupon || getDiscountStatus(coupon).label !== "Đang diễn ra") return "Mã giảm giá không khả dụng.";
  if (Number(coupon.min_order) > posSubtotal.value) {
    return "Đơn từ " + formatPrice(coupon.min_order) + " mới dùng được mã này.";
  }
  return "";
}
export const posDiscountAmount = computed(() => {
  const d = findPosCoupon(activePosOrder.value.coupon_code);
  if (posCouponError(d)) return 0;
  const sub = posSubtotal.value;
  if(d.discount_type==='freeship') return 0;
  let amt =
    d.discount_type === "Cố định"
      ? Number(d.value) || 0
      : Math.round((sub * (Number(d.value) || 0)) / 100);
  if (Number(d.max_discount) > 0 && amt > Number(d.max_discount))
    amt = Number(d.max_discount);
  return Math.min(amt, sub);
});
export const posGrandTotal = computed(() =>
  Math.round(Math.max(0, posSubtotal.value - posDiscountAmount.value) * 100) / 100,
);
let fillingPosCash = false;

// Keep automatic cash per draft, and preserve an amount edited by the cashier.
watch(() => [posOrder.value, posOrder.value.cash_given], ([order, cash], previous) => {
  if (!fillingPosCash && previous && order === previous[0] && cash !== previous[1]) order.cash_given_auto = false;
}, { flush: 'sync' });
export function usePosExactCash() {
  activePosOrder.value.cash_given_auto = true;
  fillingPosCash = true;
  // Tiền mặt nhận theo đồng nguyên, còn giá trên hóa đơn theo giá đã tính tại máy chủ.
  try { activePosOrder.value.cash_given = Math.ceil(posGrandTotal.value); }
  finally { fillingPosCash = false; }
}
watch(() => [posOrder.value, posGrandTotal.value], () => {
  if (activePosOrder.value.cash_given_auto !== false) usePosExactCash();
}, { flush: 'sync', immediate: true });
export const posChange = computed(
  () => (Number(activePosOrder.value.cash_given) || 0) - posGrandTotal.value,
);
export function applyPosCoupon(code) {
  const coupon = findPosCoupon(code);
  const error = posCouponError(coupon);
  if (!error) activePosOrder.value.coupon_code = coupon.code;
  return error;
}
export function clearPosCoupon() {
  activePosOrder.value.coupon_code = "";
}
export const posCustomerSearch = ref("");
export const posCustomerSaving = ref(false);
export const selectedPosCustomer = computed(() => {
  const order = activePosOrder.value;
  if (order.customer_type !== "Có tài khoản" || !order.customer_id) return null;
  return db.customers.find((c) => !c.is_walkin && String(c.id) === String(order.customer_id)) ?? null;
});
export const posCustomerReady = computed(
  () => validatePosCustomer(activePosOrder.value).ok,
);

watch(() => [activePosOrder.value, selectedPosCustomer.value?.phone], ([order, phone]) => {
  if (String(phone || "").trim()) order.customer_phone = phone;
}, { flush: "sync" });

export function setPosCustomerType(type) {
  const order = activePosOrder.value;
  if (order.customer_type === type) return;
  Object.assign(order, { customer_type: type, customer_id: null, customer_name: "", customer_phone: "" });
  posCustomerSearch.value = "";
}

function ensurePosCustomerReady() {
  const result = validatePosCustomer(activePosOrder.value);
  if (!result.ok) {
    notify(result.message, "error");
    return false;
  }
  activePosOrder.value.customer_name = result.name;
  activePosOrder.value.customer_phone = result.phone;
  return true;
}

export const posCustomerResults = computed(() => {
  const q = plainText(posCustomerSearch.value);
  if (!q) return [];
  const digits = q.replace(/\D/g, "");
  return db.customers
    .filter((c) => {
      if (c.is_walkin) return false;
      const name = plainText(c.name);
      const phone = String(c.phone || "");
      return (
        name.includes(q) ||
        (digits && phone.includes(digits)) ||
        q.split(/\s+/).every((w) => w && name.includes(w))
      );
    })
    .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
    .slice(0, 20);
});
export function pickPosCustomer(c) {
  const o = activePosOrder.value;
  const numericId = Number(c.id);
  if (c.is_walkin || !Number.isInteger(numericId) || numericId <= 0 || Number(o.customer_id) === numericId) return;
  o.customer_id = numericId;
  o.customer_name = c.name;
  o.customer_phone = c.phone || "";
}

function cachePosCustomerPhone(customerId, phone) {
  if (!customerId || typeof phone !== "string" || !phone.trim()) return;
  const customer = db.customers.find((c) => !c.is_walkin && String(c.id) === String(customerId));
  if (customer && !String(customer.phone || "").trim()) customer.phone = phone;
}

export async function savePosCustomerPhone() {
  const customer = selectedPosCustomer.value;
  if (!customer || String(customer.phone || "").trim() || posCustomerSaving.value || posSubmitting.value || posConfirmModal.open) return false;
  const result = validatePosCustomer(activePosOrder.value);
  if (!result.ok) {
    notify(result.message, "error");
    return false;
  }

  posCustomerSaving.value = true;
  try {
    const response = await apiWrite(`/pos/customers/${customer.id}/phone`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: result.phone }),
    });
    const saved = response.data?.phone;
    if (!response.ok || typeof saved !== "string" || !saved.trim()) {
      notify(response.data?.message || "Chưa lưu được số điện thoại. Vui lòng thử lại.", "error");
      return false;
    }
    cachePosCustomerPhone(customer.id, saved);
    if (saved === result.phone) notify("Đã lưu số điện thoại cho khách hàng", "success");
    else notify("Tài khoản đã có số điện thoại", "info");
    return true;
  } finally {
    posCustomerSaving.value = false;
  }
}
export const posSubmitting = ref(false);
export const posConfirmModal = reactive({open:false});
function validPosPayment() {
  const o=activePosOrder.value;
  if(!o.cart.length) { notify('Chưa có sản phẩm trong đơn','error');return false; }
  if(!ensurePosCustomerReady()) return false;
  if(!['Tiền mặt','Chuyển khoản'].includes(o.payment_method)) { notify('Chọn phương thức thanh toán hợp lệ.','error');return false; }
  if (o.coupon_code) {
    const error = posCouponError(findPosCoupon(o.coupon_code));
    if (error) { notify(error, "error"); return false; }
  }
  if(o.payment_method==='Tiền mặt' && (o.cash_given==='' || o.cash_given==null || !Number.isSafeInteger(Number(o.cash_given)) || Number(o.cash_given)<posGrandTotal.value || Number(o.cash_given)>1000000000000)) {
    notify('Tiền khách đưa phải là số nguyên và đủ thanh toán.','error');return false;
  }
  return true;
}
export function checkoutPos() {
  if (posSubmitting.value || posCustomerSaving.value || posCartBusy.value || !posCartReady.value || posConfirmModal.open) return;
  if (validPosPayment()) posConfirmModal.open = true;
}

export async function confirmPosCheckout() {
  if (!posConfirmModal.open || posSubmitting.value || posCustomerSaving.value || posCartBusy.value || !posCartReady.value) return false;
  posConfirmModal.open = false;
  if (!validPosPayment()) return false;

  posSubmitting.value = true;
  try {
    const order = activePosOrder.value;
    const subtotal = posSubtotal.value;
    const payload = {
      pos_cart_revision: posCartRevision.value,
      pos_cart_id: posCartId.value,
      user_id: order.customer_type === "Có tài khoản" ? order.customer_id : null,
      customer_name: order.customer_name,
      customer_phone: order.customer_phone,
      payment_method: order.payment_method,
      payment_status: "Đã thanh toán",
      status: "Đã nhận hàng",
      handled_by: getDisplayName.value || "Quầy",
      order_note: order.customer_note || "",
      coupon_code: order.coupon_code || null,
      discount_amount: posDiscountAmount.value,
      total: posGrandTotal.value,
      cash_given: order.payment_method === "Tiền mặt" ? Number(order.cash_given) : null,
      products: order.cart.map(item => ({
        product_variant_id: item.variant_id,
        product_id: item.product_id,
        name: item.name,
        color: item.color,
        size: item.size,
        quantity: item.quantity,
        price: item.price,
        sku: item.sku,
      })),
    };
    const attempt = getCheckoutAttempt(payload);
    const result = await apiWrite("/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": attempt.key },
      body: JSON.stringify(payload),
    });

    if (!result.ok) {
      notify(result.data?.message || "Không thể tạo đơn hàng tại quầy.", "error");
      if (result.data?.code === "POS_CART_CONFLICT") await readPosCart();
      return false;
    }

    const created = result.data || {};
    const id = created.orderId ?? created.OrderID ?? created.id ?? created.order_id;
    if (!id) {
      notify("Máy chủ chưa trả mã hóa đơn. Vui lòng kiểm tra đơn hàng.", "error");
      return false;
    }
    clearCheckoutAttempt(attempt.key);
    cachePosCustomerPhone(payload.user_id, created.customerProfilePhone);

    const createdAt = created.createdAt ?? null;
    const completedAt = created.paymentConfirmedAt ?? null;
    const code = created.orderCode || created.order_code || formatOrderCode(id, createdAt || completedAt);
    const total = created.totalAmount ?? payload.total;
    const discount = created.discountAmount ?? payload.discount_amount;
    const cashGiven = created.cashGiven ?? payload.cash_given;
    const handledBy = created.handledBy || payload.handled_by;
    const products = payload.products.map(item => ({ ...item, image: "" }));

    db.orders.unshift({
      id,
      user_id: payload.user_id,
      date: createdAt ?? completedAt,
      total,
      discount,
      status: payload.status,
      customer_name: payload.customer_name,
      customer_phone: payload.customer_phone,
      customer_address: "",
      cancel_reason: "",
      payment_status: payload.payment_status,
      payment_confirmed_at: completedAt,
      payment_method: payload.payment_method,
      handled_by: handledBy,
      cash_given: cashGiven,
      channel: "Offline",
      tracking_code: code,
      products,
      isExpanded: false,
      _history: [{ status: payload.status, date: completedAt, note: "Bán tại quầy" }],
    });
    Object.assign(posInvoiceModal, {
      open: true,
      orderId: id,
      code,
      customer_name: payload.customer_name,
      customer_phone: payload.customer_phone,
      payment_method: payload.payment_method,
      items: products,
      subtotal: created.subtotalAmount ?? subtotal,
      discount,
      total,
      cash_given: cashGiven,
      change: cashGiven == null ? null : (created.changeAmount ?? cashGiven - total),
      handled_by: handledBy,
      completed_at: completedAt,
    });
    clearPosOrderLocally();
    if (!posInvoiceCompletedAt.value) void refreshOrders();
    await readPosCart();
    return true;
  } catch (error) {
    console.error("Không thể hoàn tất đơn tại quầy:", error);
    notify("Không thể hoàn tất đơn tại quầy. Vui lòng thử lại.", "error");
    return false;
  } finally {
    posSubmitting.value = false;
  }
}
