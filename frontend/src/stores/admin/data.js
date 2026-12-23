// Nạp dữ liệu và đồng bộ đơn hàng.
import { canonicalAdminOrderStatus, sortOrdersNewestFirst, orderDetail } from './paymentStore';
import { db, api, isLoading, formatProductCode, formatRecordCode, dateInputValue,
  notify } from './core';
import { ref } from 'vue';
import { isEmployee } from '@/stores/authStore';


/* ---------------- DATA LOADING ---------------- */
export function mapOrder(o) {
  return {
    cash_given:o.CashGiven ?? o.cash_given ?? null,
    handled_by_user_id:o.HandledByUserID ?? o.handled_by_user_id ?? null,
    id: o.OrderID ?? o.id,
    user_id: o.UserID ?? o.user_id ?? null,
    order_code: o.OrderCode ?? o.order_code ?? "",
    date: o.created_at ?? o.CreatedAt ?? o.OrderDate ?? o.date,
    total: o.TotalAmount ?? o.total ?? 0,
    historical_refund_amount: o.HistoricalRefundAmount ?? o.historical_refund_amount ?? 0,
    return_adjustment_amount: o.ReturnAdjustmentAmount ?? o.return_adjustment_amount ?? 0,
    active_return_count: Number(o.active_return_count || 0),
    pending_refund_amount: Number(o.pending_refund_amount || 0),
    refunded_amount: Number(o.refunded_amount || 0),
    completed_refunds: Array.isArray(o.completed_refunds) ? o.completed_refunds : [],
    return_count: Number(o.return_count || 0),
    net_shipping_fee: Number(o.net_shipping_fee ?? o.ShippingFee ?? o.shippingFee ?? o.shipping_fee ?? 0),
    shipping_fee: o.ShippingFee ?? o.shippingFee ?? o.shipping_fee ?? 0,
    discount: o.DiscountAmount ?? o.discountAmount ?? o.discount ?? 0,
    status: canonicalAdminOrderStatus(o.Status ?? o.status ?? "Chờ xác nhận"),
    customer_name: o.CustomerName ?? o.customer_name ?? "Khách lẻ",
    customer_phone: o.CustomerPhone ?? o.customer_phone ?? "",
    customer_address: o.ShippingAddress ?? o.customer_address ?? "",
    address_id: o.AddressID ?? o.address_id ?? null,
    address_changed: Boolean(o.AddressChanged ?? o.address_changed),
    note: String(o.OrderNote ?? o.note ?? "").trim(),
    cancel_reason: o.CancelReason ?? o.cancel_reason ?? "",
    payment_status: o.PaymentStatus ?? o.payment_status ?? "Chưa thanh toán",
    payment_due_at: o.PaymentDueAt ?? o.payment_due_at ?? null,
    payment_confirmed_at: o.PaymentConfirmedAt ?? o.payment_confirmed_at ?? null,
    delivered_at: o.DeliveredDate ?? o.delivered_date ?? null,
    received_confirmed_at: o.ReceivedConfirmedDate ?? o.received_confirmed_date ?? null,
    revenue_eligible_at: o.RevenueEligibleDate ?? o.revenue_eligible_date ?? null,
    is_counted_as_revenue: [true, 1, "1"].includes(o.IsCountedAsRevenue ?? o.is_counted_as_revenue),
    stock_issue_status: o.StockIssueStatus ?? o.stock_issue_status ?? null,
    stock_issue_reason: o.StockIssueReason ?? o.stock_issue_reason ?? "",
    stock_deducted_at: o.StockDeductedAt ?? o.stock_deducted_at ?? null,
    stock_restored_at: o.StockRestoredAt ?? o.stock_restored_at ?? null,
    payment_method: o.PaymentMethod ?? o.payment_method ?? "COD",
    handled_by: o.HandledBy ?? o.handled_by ?? "",
    channel: o.channel ?? o.Channel ?? "",
    tracking_code: o.TrackingNumber ?? o.tracking_code ?? "",
    products: (o.products || o.OrderDetails || []).map((d) => ({
      id: d.OrderDetailID ?? d.order_detail_id ?? d.id ?? null,
      order_detail_id: d.OrderDetailID ?? d.order_detail_id ?? d.id ?? null,
      product_id: d.ProductID ?? d.product_id ?? null,
      variant_id: d.ProductVariantID ?? d.variant_id ?? d.product_variant_id ?? null,
      sku:d.SKUSnapshot ?? d.sku ?? '',
      name: d.ProductName ?? d.name ?? "",
      color: d.ColorName ?? d.color ?? "",
      size: d.Size ?? d.size ?? "",
      quantity: d.Quantity ?? d.quantity ?? 1,
      historical_returned_quantity: d.HistoricalReturnedQuantity ?? d.historical_returned_quantity ?? 0,
      returned_quantity: Number(d.ReturnedQuantity ?? d.returned_quantity ?? 0),
      refunded_quantity: Number(d.refunded_quantity || 0),
      price: d.UnitPrice ?? d.price ?? 0,
      image: d.ImageURL ?? d.image ?? "",
    })),
    isExpanded: false,
    _history: (o.history || o.OrderStatusHistory || []).map((h) => ({
      status: h.Status ?? h.status,
      date: h.ChangedAt ?? h.date,
      note: h.Note ?? h.note,
    })),
  };
}

export function mergeOrders(existing, incoming) {
  const existingMap = new Map(existing.map(o => [o.id, o]));

  const merged = incoming.map(fresh => {
    const old = existingMap.get(fresh.id);
    if (!old) return fresh;
    const nextHistory = Array.isArray(fresh._history) && fresh._history.length
      ? fresh._history
      : (old._history || []);
    const changed = Object.keys(fresh).some((field) => {
      if (field === "isExpanded" || field === "_history") return false;
      const oldValue = old[field];
      const freshValue = fresh[field];
      if (oldValue && typeof oldValue === "object") {
        return JSON.stringify(oldValue) !== JSON.stringify(freshValue);
      }
      return oldValue !== freshValue;
    }) || JSON.stringify(old._history || []) !== JSON.stringify(nextHistory);
    if (!changed) return old;
    const isExpanded = old.isExpanded;
    Object.assign(old, fresh, { isExpanded, _history: nextHistory });
    return old;
  });
  return merged;
}

function applyOrdersResponse(orders, isBackground) {
  const freshOrders = sortOrdersNewestFirst((orders || []).map(mapOrder));
  if (isBackground && db.orders.length > 0) {
    db.orders = sortOrdersNewestFirst(mergeOrders(db.orders, freshOrders));
  } else {
    db.orders = freshOrders;
  }

  if (orderDetail.open && orderDetail.order) {
    const liveOrder = db.orders.find((order) => String(order.id) === String(orderDetail.order.id));
    if (liveOrder) orderDetail.order = liveOrder;
  }
  return db.orders;
}

let refreshOrdersInFlight = null;
export const ordersLoadError = ref("");
let ordersRequestVersion = 0;
let appliedOrdersVersion = 0;

async function loadAdminOrders(isBackground) {
  const version = ++ordersRequestVersion;
  const orders = await api("/orders", { cache: "no-store" });
  if (version < appliedOrdersVersion) return orders;
  if (!Array.isArray(orders)) {
    ordersLoadError.value = "Chưa tải được đơn hàng mới nhất. Số liệu đang giữ lần tải thành công trước đó.";
    return null;
  }
  appliedOrdersVersion = version;
  applyOrdersResponse(orders, isBackground);
  ordersLoadError.value = "";
  return orders;
}

export function refreshOrders() {
  if (refreshOrdersInFlight) return refreshOrdersInFlight;
  refreshOrdersInFlight = loadAdminOrders(true).then(orders => orders ? db.orders : null).finally(() => {
    refreshOrdersInFlight = null;
  });
  return refreshOrdersInFlight;
}

let fetchAllDataInFlight = null;

export function fetchAllData(isBackground = false) {
  if (fetchAllDataInFlight) return fetchAllDataInFlight;
  fetchAllDataInFlight = loadAllData(isBackground).finally(() => {
    fetchAllDataInFlight = null;
  });
  return fetchAllDataInFlight;
}

// Sản phẩm, tồn và giá bán phải cùng đợt. Quầy không cần chờ lịch sử đơn.
export const catalogReady = ref(false);
export const catalogError = ref("");
export const catalogLoading = ref(false);
let catalogRequest = null;

export function fetchCatalog() {
  if (catalogRequest) return catalogRequest;
  catalogLoading.value = true;
  catalogRequest = Promise.all([api("/products"), api("/inventory"), api("/variantDiscounts")])
    .then(([products, inventory, variantDiscounts]) => {
      if (![products, inventory, variantDiscounts].every(Array.isArray)) {
        catalogError.value = "Chưa tải được sản phẩm, giá hoặc tồn kho. Tải lại trước khi bán.";
        return false;
      }
      applyCatalog(products, inventory, variantDiscounts);
      catalogError.value = "";
      catalogReady.value = true;
      return true;
    })
    .catch((err) => {
      console.error("[catalog]", err);
      catalogError.value = "Không đọc được dữ liệu sản phẩm. Vui lòng tải lại.";
      return false;
    })
    .finally(() => {
      catalogLoading.value = false;
      catalogRequest = null;
    });
  return catalogRequest;
}

function applyCatalog(products, inventory, variantDiscounts) {
  const nextProducts = products.map((p) => ({
    id: p.ProductID ?? p.id,
    code: p.ProductCode ?? p.product_code ?? formatProductCode(p.ProductID ?? p.id),
    name: p.ProductName ?? p.name,
    price: p.BasePrice ?? p.price ?? 0,
    min_price:p.min_price ?? p.price ?? 0,
    max_price:p.max_price ?? p.price ?? 0,
    sale_price: p.SalePrice ?? p.sale_price ?? 0,
    category_id: p.CategoryID ?? p.category_id,
    category: p.CategoryName ?? p.category ?? "",
    brand_id: p.BrandID ?? p.brand_id,
    brand: p.BrandName ?? p.brand ?? "",
    material_id: p.MaterialID ?? p.material_id ?? null,
    image_url: p.ImageURL ?? p.image_url ?? "",
    description: p.Description ?? p.description ?? "",
    is_featured: p.IsFeatured ?? p.is_featured ?? false,
    active: (p.IsActive ?? p.active) !== false,
    colors: p.colors || [],
    sizes: p.sizes || [],
    variants: p.variants || [],
    total_stock: Number(p.total_stock ?? p.stock ?? 0) || 0,
    variant_count: Number(p.variant_count ?? 0) || 0,
  }));
  const previousInventory = new Map(db.inventory.map(v => [String(v.id), v]));
  let nextInventory = inventory.map((v) => ({
    id: v.ProductVariantID ?? v.id,
    product_id: v.ProductID ?? v.product_id,
    product_name: v.ProductName ?? v.product_name ?? "",
    size: v.Size ?? v.size ?? "",
    color: v.ColorName ?? v.color ?? "",
    color_hex: v.ColorHex ?? v.color_hex ?? "",
    sku: v.ChildSKU ?? v.sku ?? "",
    stock: Number(v.StockQuantity ?? v.stock ?? 0) || 0,
    version: v.Version ?? v.version,
    price: v.SalePrice ?? v.price,
    active: (v.IsActive ?? v.active) !== false,
    color_id:v.ColorID ?? v.color_id,
    size_id:v.SizeID ?? v.size_id,
    standard:v.SizeStandard ?? v.standard ?? "EU",
    price_adjustment: v.PriceAdjustment ?? v.price_adjustment ?? 0,
    image_url: v.image_url ?? v.ImageURL ?? "",
  })).map(v => {
    const previous = previousInventory.get(String(v.id));
    return previous && Number(previous.version || 0) > Number(v.version || 0)
      ? { ...v, stock: previous.stock, version: previous.version } : v;
  });
  if (!nextInventory.length) {
    const rebuilt = [];
    nextProducts.forEach((p) => {
      (p.variants || []).forEach((v) => {
        rebuilt.push({
          id: v.id ?? v.ProductVariantID,
          product_id: p.id,
          product_name: p.name,
          size: String(v.size ?? v.Size ?? ""),
          color: v.color ?? v.ColorName ?? "",
          color_hex: v.hex ?? v.color_hex ?? v.ColorHex ?? "",
          sku: v.sku ?? v.ChildSKU ?? "",
          stock: Number(v.stock ?? v.StockQuantity ?? 0) || 0,
          price:v.price ?? v.SalePrice,
          active:(v.active ?? v.IsActive) !== false,
          standard:v.standard ?? v.SizeStandard ?? 'EU',
          size_id:v.size_id ?? v.SizeID,
          color_id:v.color_id ?? v.ColorID,
          version:v.version ?? v.Version,
          price_adjustment: 0,
          image_url: p.image_url ?? p.ImageURL ?? "",
        });
      });
    });
    nextInventory = rebuilt;
  }
  const nextPromotions = variantDiscounts.map((v) => ({
    id: v.VariantDiscountID ?? v.id,
    code: v.PromotionCode ?? v.promotion_code ?? formatRecordCode("KM", v.VariantDiscountID ?? v.id),
    apply_scope: (v.ApplyScope ?? v.apply_scope) === "variant" ? "variant" : "color",
    variant_id: v.ProductVariantID ?? v.variant_id ?? v.product_variant_id,
    product_id: v.ProductID ?? v.product_id,
    color: v.ColorName ?? v.color ?? "",
    color_id:v.ColorID ?? v.color_id,
    color_hex: v.ColorHex ?? v.color_hex ?? "",
    size: v.Size ?? v.size ?? "",
    discount_type: v.DiscountType ?? v.discount_type ?? "Theo phần trăm",
    value: v.DiscountValue ?? v.value ?? v.percent ?? v.DiscountPercent ?? 0,
    percent: v.DiscountPercent ?? v.percent ?? 0,
    max_discount: v.MaxDiscountAmount ?? v.max_discount ?? 0,
    start_date: dateInputValue(v.StartDate ?? v.start_date),
    end_date: dateInputValue(v.EndDate ?? v.end_date),
    active: (v.IsActive ?? v.active) !== false,
  }));
  db.products = nextProducts;
  db.inventory = nextInventory;
  db.variantDiscounts = nextPromotions;
}

function mapDiscount(d) {
  return {
    id: d.CouponID ?? d.id,
    code: d.CouponCode ?? d.code,
    name: d.CouponName ?? d.name ?? "",
    discount_type: d.DiscountType ?? d.discount_type ?? "Phần trăm",
    value: d.DiscountValue ?? d.value ?? d.DiscountPercent ?? d.percent ?? 0,
    percent: d.DiscountPercent ?? d.percent ?? 0,
    min_order: d.MinOrderAmount ?? d.min_order ?? 0,
    max_discount: d.MaxDiscountAmount ?? d.max_discount ?? 0,
    quantity: Object.hasOwn(d,'UsageLimit')?d.UsageLimit:Object.hasOwn(d,'quantity')?d.quantity:d.limit ?? null,
    limit: d.UsageLimit ?? d.limit,
    used: d.UsedCount ?? d.used ?? 0,
    start_date: d.StartDate ?? d.start_date ?? null,
    expiry: d.ExpiryDate ?? d.expiry ?? null,
    description: d.Description ?? d.description ?? "",
    active: (d.IsActive ?? d.active) !== false,
  };
}

let discountsInFlight = null;

// Sau khi ghi, luôn đọc lại. Kết quả đồng bộ bắt đầu trước lúc lưu đã cũ.
export function refreshDiscounts({ afterWrite = false } = {}) {
  if (!afterWrite && discountsInFlight) return discountsInFlight;
  const request = api("/discounts", { cache: "no-store" })
    .then(rows => {
      if (discountsInFlight !== request || !Array.isArray(rows)) return null;
      db.discounts = rows.map(mapDiscount);
      return db.discounts;
    })
    .finally(() => {
      if (discountsInFlight === request) discountsInFlight = null;
    });
  discountsInFlight = request;
  return request;
}

async function loadCustomers() {
  const customers = await api("/customers");
  if (Array.isArray(customers)) db.customers = customers.map((c) => ({
    id: c.UserID ?? c.id,
    code: (c.IsWalkIn ?? c.is_walkin) ? "" : c.CustomerCode ?? c.customer_code ?? formatRecordCode("KH", c.UserID ?? c.id),
    name: c.FullName ?? c.name,
    phone: c.Phone ?? c.phone ?? "",
    email: c.Email ?? c.email ?? "",
    address: c.Address ?? c.address ?? "",
    spent: c.TotalSpent ?? c.spent ?? 0,
    order_count: c.OrderCount ?? c.order_count ?? 0,
    created_at: c.CreatedAt ?? c.created_at ?? null,
    source: c.Source ?? c.source ?? "",
    is_walkin: Boolean(c.IsWalkIn ?? c.is_walkin),
  }));
}

async function loadAdminLists() {
  const [categories, accounts, brands, colors, sizes, materials] = await Promise.all([
    api("/categories"), isEmployee.value ? Promise.resolve([]) : api("/accounts"),
    api("/brands"), api("/colors"), api("/sizes"), api("/materials"),
  ]);
  if (Array.isArray(categories)) db.categories = categories.map((c) => ({
    id: c.CategoryID ?? c.id,
    code: c.CategoryCode ?? c.code ?? formatRecordCode("BM", c.CategoryID ?? c.id),
    name: c.CategoryName ?? c.name,
    sport: c.Sport ?? c.sport ?? "",
    active: (c.IsActive ?? c.active) !== false,
  }));
  if (Array.isArray(accounts)) db.accounts = accounts.map((a) => ({
    id: a.UserID ?? a.id,
    code: a.AccountCode ?? a.account_code ?? formatRecordCode("TK", a.UserID ?? a.id),
    username:
      a.Username ?? a.username ?? (a.Email ?? a.email ?? "").split("@")[0],
    name: a.FullName ?? a.name ?? "",
    email: a.Email ?? a.email ?? "",
    avatar_url: a.AvatarURL ?? a.avatar_url ?? "",
    role_id: a.RoleID ?? a.role_id ?? 1,
    active: (a.IsActive ?? a.active) !== false,
  }));
  if (Array.isArray(brands)) db.brands = brands.map((b) => ({
    id: b.BrandID ?? b.id,
    code: b.BrandCode ?? b.code ?? formatRecordCode("TH", b.BrandID ?? b.id),
    name: b.BrandName ?? b.name,
    logo_url: b.LogoURL ?? b.logo_url ?? "",
    sort_order: b.SortOrder ?? b.sort_order ?? 0,
    active: (b.IsActive ?? b.active) !== false,
  }));
  if (Array.isArray(colors)) db.colors = colors.map((c) => ({
    id: c.ColorID ?? c.id,
    name: c.ColorName ?? c.name,
    hex: c.ColorHex ?? c.hex ?? "#000000",
    sort_order: c.SortOrder ?? c.sort_order ?? 0,
    active: (c.IsActive ?? c.active) !== false,
  }));
  if (Array.isArray(sizes)) db.sizes = sizes.map((s) => ({
    id: s.SizeID ?? s.id,
    name: s.SizeName ?? s.name,
    standard: s.SizeStandard ?? s.standard ?? "",
    sort_order: s.SortOrder ?? s.sort_order ?? 0,
    active: (s.IsActive ?? s.active) !== false,
  }));
  if (Array.isArray(materials)) db.materials = materials.map((m) => ({
    id: m.MaterialID ?? m.id,
    code: m.MaterialCode ?? m.code ?? formatRecordCode("CL", m.MaterialID ?? m.id),
    name: m.MaterialName ?? m.name,
    active: (m.IsActive ?? m.active) !== false,
  }));
  db.soles = [];
  db.cushionings = [];
  db.reviews = [];
}

async function loadAllData(isBackground) {
  if (!isBackground) isLoading.value = true;
  try {
    await Promise.all([loadAdminOrders(isBackground), fetchCatalog(), refreshDiscounts(), loadCustomers(), loadAdminLists()]);
  } catch (err) {
    console.error("[fetchAllData] Error mapping admin data:", err);
    notify(
      "Không tải được dữ liệu quản trị. Vui lòng kiểm tra phiên đăng nhập và máy chủ.",
      "error",
    );
  } finally {
    isLoading.value = false;
  }
}
