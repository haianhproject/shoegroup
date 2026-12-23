// Mục đích: Khai báo toàn bộ route và kiểm soát quyền truy cập trang khách/admin.
import { createRouter, createWebHistory } from "vue-router";
import adminRoutes from "../views/admin/adminRoutes.js";
import { isAuthenticated, canUseStaffWorkspace, isEmployee } from "../stores/authStore";

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    // --- ROUTE KHACH HANG ---
    { path: "/", name: "home", component: () => import("../views/HomeDisplay.vue") },
    { path: "/products", name: "products", component: () => import("../views/ProductsView.vue") },
    // Các alias công khai này dùng cùng một trang danh sách Figma; giữ tương
    // thích với những liên kết cũ và với URL trong design system.
    { path: "/product", name: "product-list", component: () => import("../views/ProductsView.vue") },
    { path: "/category", name: "category", component: () => import("../views/ProductsView.vue") },
    { path: "/brand", name: "brand", component: () => import("../views/ProductsView.vue") },
    { path: "/search", name: "search", component: () => import("../views/ProductsView.vue") },
    { path: "/about", name: "about", component: () => import("../views/AboutView.vue") },
    { path: "/contact", name: "contact", component: () => import("../views/ContactView.vue") },
    { path: "/product/:id", name: "ProductDetail", component: () => import("../views/ProductDetail.vue") },
    { path: "/login", name: "login", component: () => import("../views/LoginView.vue") },
    { path: "/register", name: "register", component: () => import("../views/RegisterView.vue") },
    { path: "/cart", name: "UserCart", component: () => import("../views/UserCart.vue") },
    { path: "/checkout", name: "checkout", component: () => import("../views/CheckoutView.vue"), meta: { requiresAuth: true } },
    { path: "/order-success", name: "order-success", component: () => import("../views/OrderSuccessView.vue"), meta: { requiresAuth: true } },
    { path: "/forgot-password", name: "forgot-password", component: () => import("../views/ForgotPasswordView.vue") },
    { path: "/reset-password", name: "reset-password", component: () => import("../views/ResetPasswordView.vue") },
    { path: "/account", name: "account", component: () => import("../views/AccountView.vue"), meta: { requiresAuth: true } },
    { path: "/orders", name: "orders", component: () => import("../views/MyOrders.vue"), meta: { requiresAuth: true } },

    // --- ROUTE ADMIN ---
    ...adminRoutes,
    { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('../views/NotFoundView.vue') },
  ],
  scrollBehavior(to, from, savedPosition) {
    if (to.name === "account" || to.name === "orders") return { top: 0, left: 0, behavior: "instant" };
    if (savedPosition) return savedPosition;
    if (to.name === "order-success" && from.name === "checkout") return { top: 0, behavior: "instant" };
    if (to.hash === "#brands" && to.name === "products") {
      document.querySelector(".catalog-brands button")?.focus({ preventScroll: true });
      return { top: 0 };
    }
    if (to.path === from.path) return false;
    return { top: 0 };
  },
});

/* =====================================================================
   BAO MAT DIEU HUONG
   - Khu quan tri (/admin, /admin/panel/...) BAT BUOC dang nhap + quyen admin.
   - Guard chay cho MOI lan dieu huong (ke ca khi bam nut Back trinh duyet),
     nen sau khi dang xuat thi quay lai trang quan tri se bi day ve dang nhap.
   - Mot so trang khach hang (thanh toan, tai khoan, don hang) cung can dang nhap.
   ===================================================================== */
router.beforeEach((to) => {
  const path = to.path || "";
  const adminArea = path === "/admin" || path.startsWith("/admin/");

  if (adminArea) {
    if (!isAuthenticated.value) return { path: "/login", query: { redirect: path } };
    if (!canUseStaffWorkspace.value) return { path: "/" };
    if (isEmployee.value && !['/admin/panel/products','/admin/panel/payments','/admin/panel/pos'].includes(path))
      return { path: '/admin/panel/pos' };
    return true;
  }

  // Admin đã đăng nhập thì không được thao tác như khách hàng (đặt hàng, giỏ hàng...)
  // Kể cả trang chào mừng cũng không được quay về trang chủ khách.
  if (isAuthenticated.value && canUseStaffWorkspace.value) {
    // Chặn toàn bộ khu khách hàng khi đang là admin
    return { path: "/admin" };
  }

  if (to.meta && to.meta.requiresAuth && !isAuthenticated.value) {
    return { path: "/login", query: { redirect: to.fullPath } };
  }
  return true;
});

/* Tu dong tai lai khi trinh duyet khong tai duoc chunk (loi Vite hay gap khi dev):
   "Failed to fetch dynamically imported module" -> tranh man hinh trang. */
router.onError((error, to) => {
  const msg = (error && error.message) || "";
  const isChunkErr = /dynamically imported module|Importing a module script failed|Failed to fetch/i.test(msg);
  if (!isChunkErr) return;
  const key = "sg_chunk_reload_at";
  const now = Date.now();
  const last = Number(sessionStorage.getItem(key) || 0);
  if (now - last > 10000) {
    sessionStorage.setItem(key, String(now));
    if (to && to.fullPath) window.location.assign(to.fullPath);
    else window.location.reload();
  }
});

export default router;
