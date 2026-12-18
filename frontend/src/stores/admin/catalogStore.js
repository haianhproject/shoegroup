// Danh mục, thuộc tính và thời gian khuyến mãi.
import { ref, computed } from 'vue';
import { db, apiWrite, notify } from './core';
import { normalizeStatusText } from '@/stores/orderStore';
import { fetchAllData } from './data';


/* ---------------- CATALOG HELPERS ---------------- */
export const categorySearch = ref("");
export const filteredCategories = computed(() =>
  [...db.categories].sort((a, b) => Number(a.id ?? a.ID ?? 0) - Number(b.id ?? b.ID ?? 0)),
);
export const activeCategories = computed(() =>
  db.categories.filter((c) => c.active),
);
export const categoriesBySport = computed(() => {
  const groups = {};
  db.categories.forEach((c) => {
    const key = c.sport || "Chưa phân loại";
    (groups[key] = groups[key] || []).push(c);
  });
  return Object.keys(groups).map((sport) => ({ sport, items: groups[sport] }));
});
export function getProductCount(catId) {
  return db.products.filter((p) => String(p.category_id) === String(catId))
    .length;
}
export const brandSearch = ref("");
export const brandStatusFilter = ref("");
export const filteredBrands = computed(() => {
  const query = normalizeStatusText(brandSearch.value);
  return db.brands.filter(b =>
    (!query || normalizeStatusText(b.name).includes(query) || normalizeStatusText(b.code).includes(query)) &&
    (!brandStatusFilter.value || b.active === (brandStatusFilter.value === "active"))
  ).slice().sort((a,b) => Number(a.id) - Number(b.id));
});
export function getBrandProductCount(id) {
  return db.products.filter((p) => String(p.brand_id) === String(id)).length;
}
export function getBrandName(id) {
  const b = db.brands.find((x) => String(x.id) === String(id));
  return b ? b.name : "—";
}
export const filteredColors = computed(() => db.colors.slice().sort((a,b)=>Number(a.id)-Number(b.id)));
export const sizeSearch = ref("");
export const sizeStandardFilter = ref("");
export const sizeStatusFilter = ref("");
export const filteredSizes = computed(() => {
  const query = normalizeStatusText(sizeSearch.value);
  return db.sizes.filter(s =>
    normalizeStatusText(`${s.standard || ""} ${s.name}`).includes(query)
    && (!sizeStandardFilter.value || s.standard === sizeStandardFilter.value)
    && (!sizeStatusFilter.value || s.active === (sizeStatusFilter.value === "active"))
  ).sort((a, b) => Number(a.id) - Number(b.id));
});
export async function toggleCatalogStatus(type,item,event) {
  if(event) event.target.checked=item.active;
  const result=await apiWrite('/'+type+'/'+item.id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...item,active:!item.active})});
  if(!result.ok) { notify(result.data?.message || 'Không cập nhật được trạng thái.','error'); return; }
  item.active=!item.active;
  if(event) event.target.checked=item.active;
}
export async function toggleVariantStatus(productId,v,event) {
  if(event) event.target.checked=v.active;
  const result=await apiWrite('/products/'+productId+'/variants/'+v.id+'/status',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({active:!v.active,version:v.version})});
  if(!result.ok) notify(result.data?.message || 'Không cập nhật được biến thể.','error');
  else { v.active=!v.active; if(event) event.target.checked=v.active; }
  await fetchAllData();
}
export const filteredMaterials = computed(() => db.materials.slice().sort((a,b)=>Number(a.id)-Number(b.id)));
export function getMaterialProductCount(id) {
  return db.products.filter((p) => String(p.material_id) === String(id)).length;
}
export const filteredSoles = computed(() => db.soles);
export function getSoleName(id) {
  const s = db.soles.find((x) => String(x.id) === String(id));
  return s ? s.name : "—";
}
export const filteredCushionings = computed(() => db.cushionings);
export function getCushioningName(id) {
  const c = db.cushionings.find((x) => String(x.id) === String(id));
  return c ? c.name : "—";
}
export const filteredDiscounts = computed(() => db.discounts);
export function localDateBoundary(value, endOfDay = false) {
  if (!value) return null;
  const raw = String(value).trim();
  const parts = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  const date = parts
    ? new Date(
        Number(parts[1]),
        Number(parts[2]) - 1,
        Number(parts[3]),
        endOfDay ? 23 : 0,
        endOfDay ? 59 : 0,
        endOfDay ? 59 : 0,
        endOfDay ? 999 : 0,
      )
    : new Date(raw);
  return Number.isFinite(date.getTime()) ? date : null;
}
export function formatDateOnly(d) {
  if (!d) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d));
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  const date = new Date(d);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString("vi-VN") : String(d);
}

export function promotionDateInput(value, endOfDay = false) {
  if (!value) return '';
  const raw=String(value).trim();
  // Cùng mốc cuối ngày với DiscountService và độ chính xác DATETIME của SQL Server.
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw+(endOfDay?'T23:59:59.997':'T00:00:00');
  const date=new Date(raw);
  if (!Number.isFinite(date.getTime())) return '';
  const pad=n=>String(n).padStart(2,'0');
  return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`+(date.getMilliseconds()?'.'+String(date.getMilliseconds()).padStart(3,'0'):'');
}
export function formatPromotionDate(value, endOfDay = false) {
  const raw=promotionDateInput(value,endOfDay);
  return raw ? new Date(raw).toLocaleString('vi-VN',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}) : '—';
}

export function isExpired(date) {
  const boundary = localDateBoundary(date, true);
  return boundary ? boundary < new Date() : false;
}
export function getProductName(id) {
  const p = db.products.find((x) => String(x.id) === String(id));
  return p ? p.name : "—";
}
