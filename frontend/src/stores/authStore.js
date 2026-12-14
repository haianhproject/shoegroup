// Mục đích: Quản lý đăng nhập, đăng ký, hồ sơ, JWT và trạng thái người dùng hiện tại.
import { computed, reactive } from "vue";
/* [TOI UU] Lay dia chi API tu .env + luu token JWT */
import { api, setToken, clearToken } from "../services/apiClient";

/* =====================================================================
   authStore - có cơ chế bảo mật cookie / phiên theo trình duyệt
   -------------------------------------------------------------------
   Yêu cầu: "cùng trình duyệt sẽ lưu tài khoản, khác trình duyệt
   (Chrome -> Cốc Cốc) sẽ KHÔNG lưu tài khoản".

   Cách làm: phiên đăng nhập được "gắn" (bind) vào một chữký
   trình duyệt (browser signature) sinh ra từ userAgent + platform +
   ngôn ngữ... Mỗi trình duyệt có localStorage/cookie riêng nên
   dữ liệu không bao giờ chia sẻ sang trình duyệt khác; ngoài ra ta
   còn kiểm tra chữ ký để từ chối phiên bị sao chép thủ công.
   ===================================================================== */

const STORAGE_KEY = "shoegroup_current_user";
const SIG_COOKIE = "sg_bsig";
const SESSION_COOKIE = "sg_session";

/* ---------- Cookie helpers ---------- */
const setCookie = (name, value, days = 30) => {
  if (typeof document === "undefined") return;
  const expires = new Date(Date.now() + days * 864e5).toUTCString();
  // SameSite=Lax + path=/ : chỉ gửi trong cùng trình duyệt / cùng site
  document.cookie = `${name}=${encodeURIComponent(value)}; expires=${expires}; path=/; SameSite=Lax`;
};
const getCookie = (name) => {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
  return match ? decodeURIComponent(match[1]) : null;
};
const deleteCookie = (name) => {
  if (typeof document === "undefined") return;
  document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
};

/* ---------- Browser signature ---------- */
const computeBrowserSignature = () => {
  if (typeof navigator === "undefined") return "srv";
  const raw = [
    navigator.userAgent,
    navigator.platform,
    navigator.language,
    navigator.hardwareConcurrency,
    (navigator.vendor || ""),
  ].join("|");
  // Hash 32-bit đơn giản
  let h = 0;
  for (let i = 0; i < raw.length; i++) {
    h = (Math.imul(31, h) + raw.charCodeAt(i)) | 0;
  }
  return "b" + (h >>> 0).toString(36);
};

const currentSignature = computeBrowserSignature();

/* ---------- Load session (chỉ khi chữ ký trùng) ---------- */
const loadCurrentUser = () => {
  if (typeof localStorage === "undefined") return null;

  const savedSig = getCookie(SIG_COOKIE);
  const hasSession = getCookie(SESSION_COOKIE);

  // Nếu chữ ký trình duyệt không khớp (ví dụ dữ liệu bị chuyển sang
  // trình duyệt khác) thì không khôi phục phiên đăng nhập.
  if (!savedSig || !hasSession || savedSig !== currentSignature) {
    localStorage.removeItem(STORAGE_KEY);
    return null;
  }

  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
  } catch {
    return null;
  }
};

const saveCurrentUser = (user) => {
  // [TOI UU] Dong bo token JWT voi phien dang nhap
  try {
    if (user && user.token) setToken(user.token);
    if (!user) clearToken();
  } catch (e) { /* bo qua */ }
  if (typeof localStorage === "undefined") return;
  if (!user) {
    localStorage.removeItem(STORAGE_KEY);
    deleteCookie(SESSION_COOKIE);
    deleteCookie(SIG_COOKIE);
    return;
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
  // Gắn phiên vào đúng trình duyệt hiện tại
  setCookie(SIG_COOKIE, currentSignature, 30);
  setCookie(SESSION_COOKIE, "1", 30);
};

export const authState = reactive({
  currentUser: loadCurrentUser(),
});

export const currentUser = computed(() => authState.currentUser);
export const isAuthenticated = computed(() => !!authState.currentUser);
export const getCurrentUser = () => authState.currentUser;

export const login = async ({ email, password }) => {
  try {
    const data = await api.post("/login", { email, password });
    if (data.success) {
      authState.currentUser = data.user;
      saveCurrentUser(data.user);
      return { ok: true, message: "\u0110\u0103ng nh\u1eadp th\u00e0nh c\u00f4ng.", user: data.user };
    }
    return { ok: false, message: data.message || "\u0110\u0103ng nh\u1eadp th\u1ea5t b\u1ea1i." };
  } catch (error) {
    return { ok: false, message: error?.message || "Kh\u00f4ng th\u1ec3 k\u1ebft n\u1ed1i \u0111\u1ebfn m\u00e1y ch\u1ee7." };
  }
};

export const register = async ({ fullName, email, password }) => {
  try {
    const data = await api.post("/register", { fullName, email, password });
    if (data.success) {
      authState.currentUser = data.user;
      saveCurrentUser(data.user);
      return { ok: true, message: "\u0110\u0103ng k\u00fd th\u00e0nh c\u00f4ng.", user: data.user };
    }
    return { ok: false, message: data.message || "\u0110\u0103ng k\u00fd th\u1ea5t b\u1ea1i." };
  } catch (error) {
    return { ok: false, message: error?.message || "Kh\u00f4ng th\u1ec3 k\u1ebft n\u1ed1i \u0111\u1ebfn m\u00e1y ch\u1ee7." };
  }
};

export const logout = () => {
  authState.currentUser = null;
  saveCurrentUser(null);
};

export const refreshProfilePhone = async ({ signal } = {}) => {
  const user = authState.currentUser;
  const id = user?.id_user ?? user?.id ?? user?.UserID;
  if (!id || signal?.aborted) return;
  const profile = await api.get("/accounts/me/phone", { signal });
  if (signal?.aborted || authState.currentUser !== user || String(profile?.id_user) !== String(id)) return;
  if (typeof profile?.phone === "string") user.phone = profile.phone;
};

export const updateProfile = async (data) => {
  try {
    if (!data?.id) return { ok: false, message: "Khong xac dinh duoc tai khoan." };
    // Dung api client de tu gan JWT. Khong gui role_id tu man hinh khach;
    // backend chan thay doi quyen va truoc day khien luu ho so bi 403.
    const response = await api.put(`/accounts/${data.id}`, {
      name: data.full_name,
      ...(data.phone !== undefined ? { phone: data.phone } : {}),
      ...(data.avatar_url !== undefined ? { avatar_url: data.avatar_url } : {}),
      ...(data.address !== undefined ? { address: data.address } : {}),
    });
    // Backend tra ve lai ban ghi vua cap nhat (bao gom avatar_url). Giu cac
    // truong phien dang nhap khac nhu token/role neu API chi tra ve mot phan.
    authState.currentUser = {
      ...authState.currentUser,
      ...data,
      ...(response?.user || {}),
    };
    delete authState.currentUser.id;
    saveCurrentUser(authState.currentUser);
    return { ok: true, user: authState.currentUser };
  } catch (error) {
    return { ok: false, message: error?.message || "Loi ket noi may chu." };
  }
};

/* Yêu cầu đặt lại mật khẩu (gửi email) */
export const requestPasswordReset = async (email) => {
  try {
    const data = await api.post("/auth/forgot-password", { email });
    return { ok: !!data.success, message: data.message };
  } catch (error) {
    return { ok: false, message: error?.message || "Kh\u00f4ng th\u1ec3 k\u1ebft n\u1ed1i \u0111\u1ebfn m\u00e1y ch\u1ee7." };
  }
};

/* Đặt lại mật khẩu bằng token nhận từ email */
export const resetPassword = async ({ token, newPassword }) => {
  try {
    const data = await api.post("/auth/reset-password", { token, newPassword });
    return {
      ok: !!data.success,
      message:
        data.message ||
        (data.success
          ? "Đặt lại mật khẩu thành công."
          : "Token không hợp lệ hoặc đã hết hạn."),
    };
  } catch (error) {
    return { ok: false, message: error?.message || "Không thể kết nối đến máy chủ." };
  }
};


/* ===== PHÂN QUYỀN QUẢN LÝ SẢN PHẨM ===== */

// Chuẩn hóa vai trò tài khoản
export const getUserRole = () => {
  const user = authState.currentUser;
  return String(
    user?.role_name ??
    user?.roleName ??
    user?.role ??
    ""
  ).trim().toLowerCase();
};

// Chỉ Admin được thêm, sửa, khôi phục sản phẩm
export const canManageProducts = computed(() => {
  const user = authState.currentUser;

  if (!user) return false;

  const role = getUserRole();
  const roleId = Number(user.role_id ?? user.RoleID);

  return (
    role === "admin" ||
    role === "quản trị viên" ||
    roleId === 1
  );
});

// Nhân viên chỉ được xem sản phẩm
export const isEmployee = computed(() => {
  const role = getUserRole();
  const user = authState.currentUser;

  const roleId = Number(user?.role_id ?? user?.RoleID);

  return (
    role === "nhân viên" ||
    role === "employee" ||
    role === "staff" ||
    roleId === 3
  );
});

export const canUseStaffWorkspace = computed(() => canManageProducts.value || isEmployee.value);
