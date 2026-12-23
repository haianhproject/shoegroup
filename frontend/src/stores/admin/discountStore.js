// Mã giảm giá và ưu đãi biến thể.
import { ref, reactive, computed } from 'vue';
import { localDateBoundary, promotionDateInput, getProductName, isExpired } from './catalogStore';
import { notify, apiWrite, formatPrice, db } from './core';
import { fetchAllData, refreshDiscounts } from './data';
import { normalizeStatusText } from '@/stores/orderStore';


/* ---- MÃ KHUYẾN MÃI ---- */
export const discountTypes = ["Phần trăm", "Cố định"];
export const discountStatuses = ["Tất cả", "Đang diễn ra", "Đã kết thúc", "Ngưng hoạt động"];
export const discountSearch = ref("");
export const discountStatusFilter = ref("Tất cả");

const promotionPills = {
  running: { label: "Đang diễn ra", cls: "order-pill--complete" },
  ended: { label: "Đã kết thúc", cls: "order-pill--refund" },
  inactive: { label: "Ngưng hoạt động", cls: "order-pill--neutral" },
};

function promotionPill(active, start, expired, exhausted = false) {
  if (expired) return promotionPills.ended;
  if (!active) return promotionPills.inactive;
  if (exhausted) return promotionPills.ended;
  const startsAt = String(start || '').length > 10 ? new Date(start) : localDateBoundary(start);
  return startsAt && startsAt > new Date() ? promotionPills.inactive : promotionPills.running;
}

export function getDiscountStatus(d) {
  const exhausted = d.quantity != null && Number(d.used) >= Number(d.quantity);
  return promotionPill(d.active, d.start_date, couponFinished(d), exhausted);
}
export function couponFinished(d) {
  const expiry=localDateBoundary(d.expiry,true);
  const date=String(d.expiry || '').length>10?new Date(d.expiry):expiry;
  return !!date && Number.isFinite(date.getTime()) && date<new Date();
}
export const discountDetail = reactive({open:false,item:null});
export function openDiscountDetail(item) { discountDetail.item=item; discountDetail.open=true; }
export async function toggleDiscountStatus(d,event) {
  if(event) event.target.checked=d.active;
  if(couponFinished(d)) { notify("Mã giảm giá đã kết thúc, không được sửa.","error"); return; }
  const active = !d.active;
  const res=await apiWrite('/discounts/'+d.id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({active})});
  if(!res.ok) { notify(res.data?.message || 'Không đổi được trạng thái.','error'); return; }
  const current = db.discounts.find(item => item.id === d.id);
  if (current) current.active = active;
  if (event) event.target.checked = active;
  await refreshDiscounts({ afterWrite: true });
}
export function formatDiscountValue(d) {
  return d.discount_type === "Cố định"
    ? formatPrice(d.value)
    : (Number(d.value) || 0) + "%";
}
export const filteredDiscountsList = computed(() => {
  const q = discountSearch.value.trim().toLowerCase();
  return db.discounts.filter((d) => {
    const okQ =
      !q ||
      (d.code || "").toLowerCase().includes(q) ||
      (d.name || "").toLowerCase().includes(q);
    const okS =
      discountStatusFilter.value === "Tất cả" ||
      getDiscountStatus(d).label === discountStatusFilter.value;
    return okQ && okS;
  });
});
function emptyDiscount() {
  return {
    id: null,
    code: "",
    name: "",
    discount_type: "Phần trăm",
    value: 0,
    min_order: 0,
    max_discount: 0,
    quantity: 1,
    start_date: "",
    expiry: "",
    description: "",
    active: true,
  };
}
export const discountModal = reactive({ open: false, saving: false, error: '', data: emptyDiscount() });
function promotionError(state,message) { state.error=message; notify(message,'error'); }
export function openDiscountForm(item) {
  if (discountModal.saving) return;
  if(item && couponFinished(item)) { notify("Mã giảm giá đã kết thúc, không được sửa.","error"); return; }
  discountModal.error='';
  Object.assign(discountModal.data, emptyDiscount());
  if (item) Object.assign(discountModal.data, JSON.parse(JSON.stringify(item)));
  discountModal.data.start_date=promotionDateInput(discountModal.data.start_date);
  discountModal.data.expiry=promotionDateInput(discountModal.data.expiry,true);
  discountModal.open = true;
}
export function closeDiscountForm() {
  if (!discountModal.saving) discountModal.open = false;
}
export async function saveDiscount() {
  if (discountModal.saving) return;
  discountModal.error='';
  const d = discountModal.data;
  if(d.id && couponFinished(db.discounts.find(x=>x.id===d.id) || d)) { promotionError(discountModal,"Mã giảm giá đã kết thúc, không được sửa."); return; }
  const code = String(d.code || "").trim().toUpperCase();
  const name = String(d.name || "").trim();
  const val = Number(d.value);
  const minOrder = Number(d.min_order || 0);
  const maxDiscount = Number(d.max_discount || 0);
  const usageLimit = d.quantity==null?null:Number(d.quantity);
  if (!/^[A-Z0-9][A-Z0-9_-]{1,49}$/.test(code)) {
    promotionError(discountModal,"Mã khuyến mại phải gồm 2-50 ký tự chữ/số/-/_");
    return;
  }
  if (!name || name.length > 200 || !Number.isFinite(val) || val <= 0 || (d.discount_type === "Phần trăm" && val > 100)) {
    promotionError(discountModal,"Tên hoặc giá trị mã khuyến mại không hợp lệ");
    return;
  }
  if (![minOrder, maxDiscount].every((n) => Number.isFinite(n) && n >= 0) || (usageLimit!=null && (!Number.isSafeInteger(usageLimit) || usageLimit < 0))) {
    promotionError(discountModal,"Điều kiện mã khuyến mại không hợp lệ");
    return;
  }
  if (!discountTypes.includes(d.discount_type)) { promotionError(discountModal,"Vui lòng chọn loại giảm giá hợp lệ."); return; }
  const startsAt=new Date(d.start_date), endsAt=new Date(d.expiry);
  if (!d.start_date || !d.expiry || !Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || endsAt < startsAt) {
    promotionError(discountModal,"Vui lòng chọn thời gian hợp lệ; ngày kết thúc không được trước ngày bắt đầu."); return;
  }
  const payload = {
    CouponCode: code,
    CouponName: name,
    DiscountType: d.discount_type,
    DiscountValue: val,
    DiscountPercent: d.discount_type === "Phần trăm" ? val : 0,
    MinOrderAmount: minOrder,
    MaxDiscountAmount: maxDiscount,
    UsageLimit: usageLimit,
    StartDate: d.start_date || null,
    ExpiryDate: d.expiry || null,
    Description: d.description || "",
    IsActive: !!d.active,
  };
  const isEdit = !!d.id;
  discountModal.saving = true;
  try {
    const res = await apiWrite(isEdit ? "/discounts/" + d.id : "/discounts", {
      method: isEdit ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      promotionError(discountModal,
        res.data?.message || "Lưu mã giảm giá thất bại (máy chủ " +
          (res.status || "không phản hồi") +
          "). Kiểm tra API /discounts.",
      );
      return;
    }
    const discounts = await refreshDiscounts({ afterWrite: true });
    discountModal.open = false;
    const saved = discounts?.find(item => item.code === code && (!isEdit || item.id === d.id));
    if (!saved) {
      notify(`Đã lưu mã ${code} nhưng chưa cập nhật được danh sách. Hãy tải lại, không cần lưu lại mã.`, "warning");
      return;
    }
    if (!isEdit && !filteredDiscountsList.value.some(item => item.id === saved.id)) {
      discountSearch.value = "";
      discountStatusFilter.value = "Tất cả";
    }
    notify(isEdit ? "Đã cập nhật mã khuyến mại" : "Đã thêm mã khuyến mại", "success");
  } finally { discountModal.saving = false; }
}

/* ---- GIẢM GIÁ BIẾN THỂ ---- */
export const variantDiscountTypes = ["Theo phần trăm", "Cố định"];
export const variantDiscountScopes = [
  { value: "variant", label: "Theo màu + size cụ thể" },
  { value: "color", label: "Theo màu (mọi size)" },
];
export const variantDiscountSearch = ref("");
export const variantStatusFilter = ref("Tất cả");

function productImage(pid) {
  const p = db.products.find((x) => String(x.id) === String(pid));
  return p ? p.image_url || "" : "";
}

export const variantColorOptions = computed(() => {
  const map = {};
  db.inventory.forEach((v) => {
    if(v.active===false) return;
    const key = v.product_id + "|" + (v.color || "");
    const variantBasePrice = Number(v.price ?? ((Number(db.products.find((p) => String(p.id) === String(v.product_id))?.price) || 0) + (Number(v.price_adjustment) || 0)));
    if (!map[key]) {
      map[key] = {
        variant_id: v.id,
        color_id:v.color_id,
        product_id: v.product_id,
        product_name: v.product_name || getProductName(v.product_id),
        color: v.color || "Mặc định",
        raw_color: v.color || "",
        color_hex: v.color_hex || "#d1d5db",
        sku: v.sku || "",
        stock: 0,
        base_price: variantBasePrice,
      };
    }
    map[key].stock += Number(v.stock) || 0;
    map[key].base_price = Math.min(map[key].base_price, variantBasePrice);
  });
  return Object.values(map);
});

export const variantSizeOptions = computed(() => db.inventory.filter(v=>v.active!==false).map((v) => {
  const basePrice = Number(v.price ?? ((Number(db.products.find((p) => String(p.id) === String(v.product_id))?.price) || 0) + (Number(v.price_adjustment) || 0)));
  return {
    variant_id: v.id,
    color_id:v.color_id,
    product_id: v.product_id,
    product_name: v.product_name || getProductName(v.product_id),
    color: v.color || "Mặc định",
    raw_color: v.color || "",
    color_hex: v.color_hex || "#d1d5db",
    size: v.size ? (v.standard || 'EU')+' '+v.size : "Mặc định",
    sku: v.sku || "",
    stock: Number(v.stock) || 0,
    base_price: basePrice,
  };
}));

export function variantDiscountOptionsForScope(scope) {
  return scope === "variant" ? variantSizeOptions.value : variantColorOptions.value;
}

export function getVariantInfo(vd) {
  const scope = vd.apply_scope === "variant" ? "variant" : "color";
  const byId = db.inventory.find((v) => String(v.id) === String(vd.variant_id));
  if (byId)
    return {
      product_name: byId.product_name || getProductName(byId.product_id),
      color: byId.color || "Mặc định",
      color_hex: byId.color_hex || "#d1d5db",
      sku: byId.sku || "",
      size: scope === "variant" ? (byId.size ? (byId.standard || 'EU')+' '+byId.size : vd.size || "Mặc định") : "",
      scope_label: scope === "variant" ? "Đúng size" : "Mọi size",
      image: productImage(byId.product_id),
    };
  return {
    product_name: getProductName(vd.product_id),
    color: vd.color || "Mặc định",
    color_hex: vd.color_hex || "#d1d5db",
    sku: "",
    size: scope === "variant" ? (vd.size || "Mặc định") : "",
    scope_label: scope === "variant" ? "Đúng size" : "Mọi size",
    image: productImage(vd.product_id),
  };
}
export function formatVariantDiscountValue(vd) {
  if (vd.discount_type === "Cố định") return "Giá bán " + formatPrice(vd.value);
  return (Number(vd.value) || 0) + "%";
}
export function getVariantDiscountStatus(vd) {
  return promotionPill(vd.active, vd.start_date, isExpired(vd.end_date));
}
export function variantAlreadyDiscounted(variantId, currentId = null, startDate = null, endDate = null, scope = "color") {
  if (!variantId) return false;
  const requestedScope = scope === "variant" ? "variant" : "color";
  const option = variantDiscountOptionsForScope(requestedScope)
    .find((item) => String(item.variant_id) === String(variantId));
  if (!option) return false;
  const requestedStart = localDateBoundary(startDate) || new Date();
  const requestedEnd = localDateBoundary(endDate, true);
  return db.variantDiscounts.some(
    (v) => {
      if (String(v.id) === String(currentId) || !v.active) return false;
      if (String(v.product_id) !== String(option.product_id)) return false;
      const existingScope = v.apply_scope === "variant" ? "variant" : "color";
      const sameColor = String(v.color || "") === String(option.raw_color || "");
      const conflicts = requestedScope === "color"
        ? sameColor
        : (existingScope === "color" ? sameColor : String(v.variant_id) === String(option.variant_id));
      if (!conflicts) return false;
      const existingStart = localDateBoundary(v.start_date);
      const existingEnd = localDateBoundary(v.end_date, true);
      return (!existingEnd || existingEnd >= requestedStart) &&
        (!requestedEnd || !existingStart || existingStart <= requestedEnd);
    },
  );
}
export const filteredVariantDiscounts = computed(() => {
  const q = normalizeStatusText(variantDiscountSearch.value);
  return db.variantDiscounts.filter((vd) => {
    const info = getVariantInfo(vd);
    const okQ =
      !q ||
      [vd.code, info.product_name, info.color, info.size].some(value => normalizeStatusText(value).includes(q));
    const okS =
      variantStatusFilter.value === "Tất cả" ||
      getVariantDiscountStatus(vd).label === variantStatusFilter.value;
    return okQ && okS;
  });
});
function emptyVariantDiscount() {
  return {
    id: null,
    code: "",
    apply_scope: "color",
    variant_id: "",
    product_id: "",
    color: "",
    color_hex: "",
    discount_type: "Theo phần trăm",
    value: 0,
    start_date: "",
    end_date: "",
    active: true,
  };
}
export const variantDiscountModal = reactive({
  open: false,
  saving: false,
  mode: 'edit',
  error: '',
  data: emptyVariantDiscount(),
});
export function openVariantDiscountForm(item, mode = 'edit') {
  if (variantDiscountModal.saving) return;
  if (item && mode !== 'view' && isExpired(item.end_date)) { notify('Khuyến mại đã hết hạn, chỉ được xem chi tiết.','error'); return; }
  variantDiscountModal.mode = mode;
  variantDiscountModal.error = '';
  Object.assign(variantDiscountModal.data, emptyVariantDiscount());
  if (item)
    Object.assign(variantDiscountModal.data, JSON.parse(JSON.stringify(item)));
  if(item?.apply_scope==='color' && !item.variant_id) {
    const option=variantColorOptions.value.find(v=>String(v.product_id)===String(item.product_id)&&String(v.color_id)===String(item.color_id));
    variantDiscountModal.data.variant_id=option?.variant_id || '';
  }
  variantDiscountModal.open = true;
}
export function closeVariantDiscountForm() {
  if (!variantDiscountModal.saving) variantDiscountModal.open = false;
}
export function openVariantDiscountDetail(item) { openVariantDiscountForm(item, 'view'); }
export function resetVariantDiscountSelection() {
  variantDiscountModal.data.variant_id = "";
  variantDiscountModal.data.product_id = "";
  variantDiscountModal.data.color = "";
  variantDiscountModal.data.color_hex = "";
}
export async function saveVariantDiscount() {
  if (variantDiscountModal.saving || variantDiscountModal.mode === 'view') return;
  variantDiscountModal.error='';
  const d = variantDiscountModal.data;
  const variantId = Number(d.variant_id);
  const scope = d.apply_scope === "variant" ? "variant" : "color";
  const info = variantDiscountOptionsForScope(scope).find(
    (o) => String(o.variant_id) === String(d.variant_id),
  );
  const productId = Number(info ? info.product_id : d.product_id);
  const val = Number(d.value);
  if (!Number.isSafeInteger(variantId) || variantId <= 0 || !Number.isSafeInteger(productId) || productId <= 0) {
    promotionError(variantDiscountModal,scope === "variant" ? "Vui lòng chọn màu và size sản phẩm" : "Vui lòng chọn màu sản phẩm");
    return;
  }
  if (!Number.isFinite(val) || val <= 0 || (d.discount_type === "Theo phần trăm" && (!Number.isSafeInteger(val) || val >= 100))) {
    promotionError(variantDiscountModal,"Giá trị giảm không hợp lệ");
    return;
  }
  if (d.start_date && d.end_date && d.end_date < d.start_date) {
    promotionError(variantDiscountModal,"Ngày kết thúc không được trước ngày bắt đầu");
    return;
  }
  if (d.discount_type === "Cố định" && val >= Number(info?.base_price || 0)) {
    promotionError(variantDiscountModal,"Giá bán mới phải nhỏ hơn giá gốc trong phạm vi đã chọn");
    return;
  }
  if (d.active && variantAlreadyDiscounted(d.variant_id, d.id, d.start_date, d.end_date, scope)) {
    promotionError(variantDiscountModal,"Phạm vi này đã có chương trình khuyến mại trùng thời gian");
    return;
  }
  const payload = {
    ProductVariantID: variantId,
    ProductID: productId,
    ApplyScope: scope,
    ColorID: info?.color_id ?? d.color_id,
    DiscountType: d.discount_type,
    DiscountValue: val,
    MaxDiscountAmount: 0,
    StartDate: d.start_date || null,
    EndDate: d.end_date || null,
    IsActive: !!d.active,
  };
  const isEdit = !!d.id;
  variantDiscountModal.saving = true;
  try {
    const res = await apiWrite(isEdit ? "/variantDiscounts/" + d.id : "/variantDiscounts", {
      method: isEdit ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const msg = res.data && (res.data.message || res.data.error)
        ? (res.data.message || res.data.error)
        : "Có lỗi xảy ra khi lưu giảm giá.";
      promotionError(variantDiscountModal,msg);
      return;
    }
    variantDiscountModal.open = false;
    notify(
      isEdit ? "Đã cập nhật khuyến mại sản phẩm" : "Đã thêm khuyến mại sản phẩm",
      "success",
    );
    await fetchAllData(true);
  } finally {
    variantDiscountModal.saving = false;
  }
}
