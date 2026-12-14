// Mục đích: Giữ mã idempotency của lần thanh toán để tránh tạo trùng đơn khi thử lại.
// Keep the same key through network failure/reload. Only the server decides
// whether this checkout committed; losing its response must not create an order twice.
const STORAGE_KEY = 'shoegroup_checkout_attempt_v1';
let inMemoryAttempt = null;
let confirmedOrder = null;

export const rememberCheckoutConfirmation = order => { confirmedOrder = order; };

export const takeCheckoutConfirmation = (userId, orderId) => {
  const order = confirmedOrder;
  confirmedOrder = null;
  return String(order?.userId) === String(userId) && order?.id === orderId ? order : null;
};

export const getCheckoutAttempt = (payload) => {
  const fingerprint = JSON.stringify(payload);
  let previous = inMemoryAttempt;
  try { previous = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null') || previous; } catch { /* storage may be unavailable */ }
  if (previous?.fingerprint === fingerprint && previous.key) return previous;
  const key = typeof crypto?.randomUUID === 'function'
    ? crypto.randomUUID()
    : `checkout-${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  inMemoryAttempt = { key, fingerprint };
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(inMemoryAttempt)); } catch { /* retain the in-memory key */ }
  return inMemoryAttempt;
};

export const clearCheckoutAttempt = (key) => {
  if (key && inMemoryAttempt?.key !== key) return;
  inMemoryAttempt = null;
  try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* optional persistence */ }
};
