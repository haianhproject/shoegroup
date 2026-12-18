// Khách hàng, báo cáo nhân viên và tài khoản.
import { apiWrite, notify, db, api } from './core';
import { fetchAllData, mapOrder } from './data';
import { ref, computed, reactive } from 'vue';
import { normalizeStatusText } from '@/stores/orderStore';
import { recognizedOrderRevenue } from '@/services/revenue';


/* ---------------- CUSTOMERS (CRM) ---------------- */
export async function toggleVariantDiscount(vd,event) {
  if(event) event.target.checked=vd.active;
  const result=await apiWrite('/variantDiscounts/'+vd.id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({active:!vd.active})});
  if(!result.ok) notify(result.data?.message || 'Không cập nhật được khuyến mại.','error');
  else { vd.active=!vd.active; if(event) event.target.checked=vd.active; }
  await fetchAllData();
}
export const customerSearch = ref("");
export const filteredCustomers = computed(() => {
  const q = normalizeStatusText(customerSearch.value);
  return db.customers.filter(
    (c) =>
      !q ||
      normalizeStatusText(c.code).includes(q) ||
      normalizeStatusText(c.name).includes(q) ||
      (c.email || "").toLowerCase().includes(q) ||
      (c.phone || "").includes(q),
  );
});
export const customerModal = reactive({
  open: false,
  customer: null,
  orders: [],
});
export async function viewCustomerDetails(cus) {
  customerModal.customer = cus;
  const walkIn = cus.is_walkin || String(cus.id).startsWith("walkin:");
  customerModal.orders = db.orders.filter(o => walkIn
    ? o.user_id == null && !!cus.phone && o.customer_phone === cus.phone
    : String(o.user_id) === String(cus.id));
  customerModal.open = true;
  if (walkIn) return;
  const remote = await api("/customers/" + cus.id + "/orders");
  if (customerModal.open && customerModal.customer?.id === cus.id && Array.isArray(remote))
    customerModal.orders = remote.map(mapOrder);
}
export function closeCustomerDetails() {
  customerModal.open = false;
}

/* ---------------- STAFF REPORT ---------------- */
export const staffStats = computed(() => {
  const map = {};
  db.orders.forEach((o) => {
    const who = o.handled_by;
    if (!who) return;
    map[who] = map[who] || { name: who, total: 0, done: 0, revenue: 0 };
    map[who].total++;
    if (o.status === "Đã giao hàng thành công") {
      map[who].done++;
    }
    map[who].revenue += recognizedOrderRevenue(o);
  });
  return Object.values(map).sort((a, b) => b.revenue - a.revenue);
});

/* ---------------- ACCOUNTS ---------------- */
export const accountSearch = ref("");
export const filteredAccounts = computed(() => {
  const q = accountSearch.value.trim().toLowerCase();
  return db.accounts.filter(
    (a) =>
      !q ||
      (a.username || "").toLowerCase().includes(q) ||
      (a.name || "").toLowerCase().includes(q) ||
      (a.email || "").toLowerCase().includes(q),
  );
});
export const ROLE_OPTIONS = [
  { value: 1, label: "Quản trị viên" },
  { value: 2, label: "Khách hàng" },
  { value: 3, label: "Nhân viên" },
];
export function roleName(roleId) {
  const found = ROLE_OPTIONS.find((r) => String(r.value) === String(roleId));
  return found ? found.label : "Khác";
}
export function getRoleBadgeClass(roleId) {
  return (
    {
      1: "bg-dark text-white",
      2: "bg-secondary-subtle text-secondary",
      3: "bg-info-subtle text-info-emphasis",
    }[roleId] || "bg-light text-secondary"
  );
}
