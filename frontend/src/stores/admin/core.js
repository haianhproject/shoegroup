// Trạng thái chung, giao tiếp API và định dạng.
import { API_BASE_URL, getToken } from '@/services/apiClient';
import { ref, reactive, computed } from 'vue';
import { currentUser } from '@/stores/authStore';


export const API = API_BASE_URL;
export const LOW_STOCK_THRESHOLD = 10;

/* ---------------- STATE ---------------- */
export const isNavOpen = ref(true);
export const isLoading = ref(true);

export const db = reactive({
  orders: [],
  products: [],
  categories: [],
  discounts: [],
  customers: [],
  accounts: [],
  brands: [],
  inventory: [],
  variantDiscounts: [],
  colors: [],
  sizes: [],
  materials: [],
  soles: [],
  cushionings: [],
  reviews: [],
});

/* ---------------- TOASTS (thay thế alert) ---------------- */
export const toasts = ref([]);
let toastSeq = 0;
let toastTimer;
const TOAST_DURATION = 5000;
export function notify(message, type = "info") {
  const id = ++toastSeq;
  const text = String(message == null ? "" : message);
  clearTimeout(toastTimer);
  toasts.value = [{ id, message: text, type }];
  toastTimer = setTimeout(() => dismissToast(id), TOAST_DURATION);
}
export function dismissToast(id) {
  toasts.value = toasts.value.filter((t) => t.id !== id);
}

/* ---------------- API (graceful) ---------------- */
export const apiErrors = ref([]);

function withAuthHeaders(headers = {}) {
  const token = getToken();
  return {
    ...headers,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export const ADMIN_READ_TIMEOUT_MS = 15_000;

export async function api(path, options) {
  const controller = new AbortController();
  let timedOut = false;
  const abortFromCaller = () => controller.abort(options?.signal?.reason);
  if (options?.signal?.aborted) abortFromCaller();
  else options?.signal?.addEventListener('abort', abortFromCaller, { once: true });
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, ADMIN_READ_TIMEOUT_MS);
  try {
    const res = await fetch(API + path, {
      ...options,
      signal: controller.signal,
      headers: withAuthHeaders(options?.headers),
    });
    if (!res.ok) {
      let detail = "";
      try {
        const body = await res.json();
        detail = body && (body.message || body.error) ? " - " + (body.message || body.error) : "";
      } catch (e) {}
      throw new Error("HTTP " + res.status + detail);
    }
    const ct = res.headers.get("content-type") || "";
    apiErrors.value = apiErrors.value.filter((x) => x.path !== path);
    return ct.includes("application/json") ? await res.json() : null;
  } catch (e) {
    const message = timedOut
      ? "Máy chủ phản hồi quá lâu. Vui lòng thử đồng bộ lại."
      : e.message;
    console.error("API lỗi:", path, message);
    apiErrors.value = [
      ...apiErrors.value.filter((x) => x.path !== path),
      { path, message },
    ];
    return null;
  } finally {
    clearTimeout(timeout);
    options?.signal?.removeEventListener('abort', abortFromCaller);
  }
}

export async function apiWrite(path, options) {
  try {
    const res = await fetch(API + path, {
      ...options,
      headers: withAuthHeaders(options?.headers),
    });
    let data = null;
    const ct = res.headers.get("content-type") || "";
    if (ct.includes("application/json")) {
      try {
        data = await res.json();
      } catch (e) {
        data = null;
      }
    }
    return { ok: res.ok, status: res.status, data };
  } catch (e) {
    console.warn("API lỗi:", path, e.message);
    return { ok: false, status: 0, data: null, error: e.message };
  }
}

const ADMIN_EVENTS_PATH = "/admin/events";
const ADMIN_EVENTS_RECONNECT_MIN_MS = 1000;
const ADMIN_EVENTS_RECONNECT_MAX_MS = 30000;

function dispatchAdminEventBlock(block, state, onEvent) {
  let eventType = "message";
  const dataLines = [];

  for (const line of block.split("\n")) {
    if (!line || line.startsWith(":")) continue;
    const separator = line.indexOf(":");
    const field = separator === -1 ? line : line.slice(0, separator);
    let value = separator === -1 ? "" : line.slice(separator + 1);
    if (value.startsWith(" ")) value = value.slice(1);

    if (field === "event") eventType = value || "message";
    else if (field === "data") dataLines.push(value);
    else if (field === "id" && !value.includes("\0")) state.lastEventId = value;
    else if (field === "retry") {
      const retry = Number(value);
      if (Number.isFinite(retry) && retry >= 0) {
        state.reconnectDelay = Math.min(
          ADMIN_EVENTS_RECONNECT_MAX_MS,
          Math.max(ADMIN_EVENTS_RECONNECT_MIN_MS, retry),
        );
      }
    }
  }

  if (!dataLines.length && eventType === "message") return;
  const rawData = dataLines.join("\n");
  let data = rawData;
  if (rawData) {
    try { data = JSON.parse(rawData); } catch (_) {}
  }
  if (eventType === "message" && data && typeof data === "object" && data.type) {
    eventType = String(data.type);
  }

  try {
    onEvent({ type: eventType, data, id: state.lastEventId || null });
  } catch (error) {
    console.error("[admin-events] Event handler failed:", error);
  }
}

async function consumeAdminEventStream(response, state, onEvent) {
  const reader = response.body?.getReader?.();
  if (!reader) throw new Error("Trinh duyet khong ho tro doc luong su kien quan tri.");

  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    buffer = buffer.replace(/\r\n/g, "\n");
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      dispatchAdminEventBlock(block, state, onEvent);
      boundary = buffer.indexOf("\n\n");
    }
  }

  buffer += decoder.decode();
  buffer = buffer.replace(/\r\n|\r/g, "\n");
  if (buffer.trim()) dispatchAdminEventBlock(buffer, state, onEvent);
}

export function subscribeAdminEvents(onEvent, options = {}) {
  if (typeof onEvent !== "function") {
    throw new TypeError("subscribeAdminEvents requires an event handler.");
  }

  const fetchImpl = options.fetch || globalThis.fetch;
  if (typeof fetchImpl !== "function") return () => {};

  const state = {
    lastEventId: "",
    reconnectDelay: ADMIN_EVENTS_RECONNECT_MIN_MS,
  };
  let stopped = false;
  let reconnectTimer = null;
  let activeController = null;

  const scheduleReconnect = () => {
    if (stopped || reconnectTimer) return;
    const delay = state.reconnectDelay;
    state.reconnectDelay = Math.min(
      ADMIN_EVENTS_RECONNECT_MAX_MS,
      Math.max(ADMIN_EVENTS_RECONNECT_MIN_MS, delay * 2),
    );
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  };

  const connect = async () => {
    if (stopped) return;
    const controller = new AbortController();
    activeController = controller;
    let mayReconnect = true;
    try {
      const headers = withAuthHeaders({ Accept: "text/event-stream" });
      if (state.lastEventId) headers["Last-Event-ID"] = state.lastEventId;
      const response = await fetchImpl(API + ADMIN_EVENTS_PATH, {
        method: "GET",
        headers,
        cache: "no-store",
        signal: controller.signal,
      });
      if (response.status === 204 || response.status === 401 || response.status === 403) {
        mayReconnect = false;
      }
      if (!response.ok) {
        throw new Error("Admin event stream HTTP " + response.status);
      }
      state.reconnectDelay = ADMIN_EVENTS_RECONNECT_MIN_MS;
      await consumeAdminEventStream(response, state, onEvent);
    } catch (error) {
      if (!stopped && error?.name !== "AbortError") {
        console.warn("[admin-events] Mat ket noi, se dung polling va thu ket noi lai:", error.message);
      }
    } finally {
      if (activeController === controller) activeController = null;
      if (!stopped && mayReconnect) scheduleReconnect();
    }
  };

  connect();
  return () => {
    stopped = true;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    activeController?.abort();
    activeController = null;
  };
}

/* ---------------- FORMATTERS ---------------- */
export function formatPrice(n) {
  const val = Number(n) || 0;
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(val);
}
export function formatDate(d) {
  if (!d) return "—";
  const date = new Date(d);
  if (isNaN(date)) return String(d);
  return date.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/* ---------------- USER ---------------- */
export const getDisplayName = computed(() => {
  const u = currentUser && currentUser.value;
  return (
    (u && (u.name || u.full_name || u.fullName || u.username || u.email)) || "Nhân viên"
  );
});

export function plainText(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\u0111/g, "d")
    .replace(/\u0110/g, "D")
    .toLowerCase()
    .trim();
}

export function formatRecordCode(prefix, id) {
  const digits = String(id ?? "");
  return /^[1-9]\d{0,9}$/.test(digits) ? prefix + digits.padStart(4, "0") : "";
}
export const formatProductCode = (id) => formatRecordCode("SP", id);

export function dateInputValue(value) {
  if (!value) return "";
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(String(value));
  return match ? match[1] : "";
}

/* ---------------- DELETE CONFIRM ---------------- */
export const confirmModal = reactive({
  open: false,
  title: "",
  message: "",
  type: "",
  id: null,
  mode: "generic",
  danger: false,
  confirmLabel: "Xác nhận",
  payload: null,
});
