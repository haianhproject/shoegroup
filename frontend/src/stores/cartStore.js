// Mục đích: Quản lý giỏ hàng, số lượng, giá tiền và đồng bộ giỏ với tài khoản/API.
import { computed, reactive, ref, watch } from "vue";
import { currentUser } from "./authStore";
import { api } from "../services/apiClient";

// ============================================================
// STORAGE
// ============================================================

const STORAGE_KEY = "shoegroup_carts_v4";
const GUEST_CART_KEY = "__guest__";

// ============================================================
// LẤY ID TÀI KHOẢN
// ============================================================

const getUserId = (user) => {
  if (!user) return GUEST_CART_KEY;

  const id =
    user.id_account ??
    user.account_id ??
    user.id_user ??
    user.user_id ??
    user.id ??
    user.ID ??
    user.email ??
    user.username;

  if (id === undefined || id === null || String(id).trim() === "") {
    return GUEST_CART_KEY;
  }

  return `user_${String(id).trim()}`;
};

const sanitizeCartItem = (item) => {
  if (!item || typeof item !== "object") return null;
  const productId = Number(item.id_product ?? item.product_id ?? item.product?.id_product);
  const quantity = Number(item.quantity);
  const unitPrice = Number(item.unitPrice ?? item.price ?? item.product?.price);
  if (!Number.isSafeInteger(productId) || productId <= 0) return null;
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000000) return null;
  if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 1e12) return null;
  const variantRaw = item.variant_id;
  const variantId = variantRaw === null || variantRaw === undefined || String(variantRaw).trim() === ""
    ? null
    : Number(variantRaw);
  if (variantId !== null && (!Number.isSafeInteger(variantId) || variantId <= 0)) return null;
  const detailId = String(item.id_product_detail ?? `${productId}_${variantId ?? "default"}`).trim();
  if (!detailId || detailId.length > 300) return null;
  return { ...item, id_product: productId, variant_id: variantId, id_product_detail: detailId, quantity, unitPrice, stockReserved: false };
};

// ============================================================
// LOAD TẤT CẢ GIỎ
// ============================================================

const loadAllCarts = () => {
  if (typeof localStorage === "undefined") {
    return {};
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);

    if (!raw) {
      return {};
    }

    const data = JSON.parse(raw);

    if (
      !data ||
      typeof data !== "object" ||
      Array.isArray(data)
    ) {
      return {};
    }

    return data;
  } catch (error) {
    console.error("Không thể đọc giỏ hàng:", error);
    return {};
  }
};

// ============================================================
// SAVE TẤT CẢ GIỎ
// ============================================================

const saveAllCarts = (carts) => {
  if (typeof localStorage === "undefined") {
    return;
  }

  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(carts),
    );
  } catch (error) {
    console.error("Không thể lưu giỏ hàng:", error);
  }
};

// ============================================================
// LOAD GIỎ CỦA TÀI KHOẢN
// ============================================================

const loadCartForUser = (user) => {
  const carts = loadAllCarts();
  const userKey = getUserId(user);

  if (!Array.isArray(carts[userKey])) {
    return [];
  }

  return carts[userKey].map(sanitizeCartItem).filter(Boolean);
};

// ============================================================
// SAVE GIỎ CỦA TÀI KHOẢN
// ============================================================

const saveCartForUser = (userKey, items) => {
  const carts = loadAllCarts();

  carts[userKey] = JSON.parse(
    JSON.stringify(items || []),
  );

  saveAllCarts(carts);
};

// ============================================================
// USER HIỆN TẠI
// ============================================================

let activeUserKey = getUserId(currentUser.value);

// ============================================================
// CART STATE
// ============================================================

export const cartState = reactive({
  items: loadCartForUser(currentUser.value),
  isMiniCartOpen: false,
  isDrawerOpen: false,
});

export const isCheckingCartStock = ref(false);
let cartStockRefreshInFlight = null;

// ============================================================
// THEO DÕI ĐỔI TÀI KHOẢN
// ============================================================
//
// Ví dụ:
//
// Tài khoản A:
// cart = [giày A]
//
// Logout
//
// Tài khoản B:
// cart = [giày B]
//
// Hai tài khoản hoàn toàn riêng nhau.
// ============================================================

watch(
  currentUser,
  (newUser) => {
    const newUserKey = getUserId(newUser);

    if (newUserKey === activeUserKey) {
      return;
    }

    // Lưu giỏ tài khoản cũ
    saveCartForUser(
      activeUserKey,
      cartState.items,
    );

    // Chuyển sang tài khoản mới
    activeUserKey = newUserKey;

    const newCart = loadCartForUser(newUser);

    cartState.items.splice(
      0,
      cartState.items.length,
      ...newCart,
    );

    cartState.isMiniCartOpen = false;
    cartState.isDrawerOpen = false;
  },
);

// ============================================================
// TỰ ĐỘNG LƯU GIỎ
// ============================================================

watch(
  () => cartState.items,
  (items) => {
    saveCartForUser(
      activeUserKey,
      items,
    );
  },
  {
    deep: true,
  },
);

// ============================================================
// FORMAT TIỀN
// ============================================================

export const formatCurrency = (value) => {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
};

// ============================================================
// CART ITEMS
// ============================================================

export const cartItems = computed(() => {
  const items = cartState.items.map((item, index) => ({
    item,
    index,
    subtotal:
      Number(item.unitPrice || 0) *
      Number(item.quantity || 0),
  }));
  // Giữ sản phẩm còn mua được ở đầu giỏ; biến thể vừa hết/không đủ kho
  // được đẩy xuống cuối để khách dễ nhận biết và xử lý trước khi thanh toán.
  items.sort((a, b) => {
    const unavailableA = a.item.isOutOfStock || a.item.hasInsufficientStock ? 1 : 0;
    const unavailableB = b.item.isOutOfStock || b.item.hasInsufficientStock ? 1 : 0;
    return unavailableA - unavailableB || a.index - b.index;
  });
  return items.map(({ item, subtotal }) => ({ ...item, subtotal }));
});

// ============================================================
// CART COUNT
// ============================================================

export const cartCount = computed(() => {
  return cartState.items.reduce(
    (total, item) =>
      total + Number(item.quantity || 0),
    0,
  );
});

// ============================================================
// SUBTOTAL
// ============================================================

export const cartSubtotal = computed(() => {
  return cartItems.value.reduce(
    (total, item) =>
      total + Number(item.subtotal || 0),
    0,
  );
});

// ============================================================
// SHIPPING
// ============================================================

export const cartShippingFee = computed(() => {
  return cartCount.value > 0
    ? 30000
    : 0;
});

// ============================================================
// TOTAL
// ============================================================

export const cartTotal = computed(() => {
  return (
    cartSubtotal.value +
    cartShippingFee.value
  );
});

// ============================================================
// KIEM TRA TON KHO THAT
// ============================================================

const normalizeVariantText = (value) =>
  String(value ?? "").trim().toLocaleLowerCase("vi-VN");

const isEnabled = (value) =>
  !(value === false || value === 0 || value === "0");

export const cartUnavailableItems = computed(() =>
  cartState.items.filter(
    (item) => item.isOutOfStock === true || item.hasInsufficientStock === true,
  ),
);

export const cartHasUnavailableItems = computed(
  () => cartUnavailableItems.value.length > 0,
);

const refreshCartStockFromServer = async () => {
  if (!cartState.items.length) {
    return {
      ok: true,
      outOfStock: [],
      insufficient: [],
      newlyUnavailable: [],
    };
  }

  const refreshUserKey = activeUserKey;
  const requestedItems = new Map(
    cartState.items.map((item) => [String(item.id_product_detail), item]),
  );
  isCheckingCartStock.value = true;
  try {
    const lines = [...requestedItems.values()];
    const products = [];
    const ids = [...new Set(lines.map(item =>
      Number(item.id_product ?? item.product?.id_product ?? item.product_id)
    ).filter(id => Number.isSafeInteger(id) && id > 0))];
    for (let start = 0; start < ids.length; start += 80) {
      const batch = ids.slice(start, start + 80);
      const variants = lines.filter(item => batch.includes(Number(item.id_product ?? item.product?.id_product ?? item.product_id)))
        .map(item => Number(item.variant_id));
      // Older carts have no variant ID. Request all sizes of the affected products for exact lookup.
      const exact = variants.length <= 100 && variants.every(id => Number.isSafeInteger(id) && id > 0);
      const rows = await api.get("/v2/products/stock?ids=" + batch.join(",") +
        (exact ? "&variantIds=" + variants.join(",") : ""));
      if (!Array.isArray(rows)) throw new Error("Dữ liệu tồn kho không hợp lệ.");
      products.push(...rows);
    }
    // Tai khoan co the dang xuat/dang nhap trong luc request dang chay.
    // Khong duoc ap ket qua cua gio cu sang gio cua tai khoan moi.
    if (activeUserKey !== refreshUserKey) {
      return {
        ok: false,
        cancelled: true,
        message: "Gio hang da thay doi trong luc kiem tra ton kho.",
        outOfStock: [],
        insufficient: [],
        newlyUnavailable: [],
      };
    }

    const productsById = new Map(
      products.map((product) => [
        String(product.id ?? product.ProductID),
        product,
      ]),
    );
    const outOfStock = [];
    const insufficient = [];
    const newlyUnavailable = [];
    const priceChanged = [];
    const checkedAt = Date.now();

    for (const item of cartState.items) {
      if (requestedItems.get(String(item.id_product_detail)) !== item) continue;
      const productId =
        item.id_product ?? item.product?.id_product ?? item.product_id;
      const product = productsById.get(String(productId));
      const productActive = product && isEnabled(product.active ?? product.IsActive);
      const variants = Array.isArray(product?.variants) ? product.variants : [];
      const variantId = item.variant_id;
      let variant = null;

      if (variantId !== null && variantId !== undefined && String(variantId) !== "") {
        // Variant ID la dinh danh chinh. Khong tu doi sang SKU khac neu ID cu mat.
        variant = variants.find(
          (candidate) => String(candidate.id ?? candidate.ProductVariantID) === String(variantId),
        );
      } else {
        const wantedSize = normalizeVariantText(
          item.size?.size_name ?? item.size,
        );
        const wantedColor = normalizeVariantText(
          item.color?.color_label ?? item.color?.color_name ?? item.color,
        );
        const matches = variants.filter(
          (candidate) =>
            normalizeVariantText(candidate.size ?? candidate.Size) === wantedSize &&
            normalizeVariantText(candidate.color ?? candidate.ColorName) === wantedColor &&
            (!item.size?.standard || candidate.standard === item.size.standard),
        );
        // Old lines without a standard must not silently switch between EU, UK and US.
        if (matches.length === 1) variant = matches[0];
      }

      const variantActive = variant && isEnabled(variant.active ?? variant.IsActive);
      const stock = Math.max(0, Number(variant?.stock ?? variant?.StockQuantity) || 0);
      const isOutOfStock = !productActive || !variantActive || stock <= 0;
      const hasInsufficientStock =
        !isOutOfStock && Number(item.quantity || 0) > stock;
      const nextStatus = isOutOfStock
        ? "out_of_stock"
        : hasInsufficientStock
          ? "insufficient"
          : "available";
      const previousStatus = item.stockAvailability || "available";

      item.stockQuantity = stock;
      item.isOutOfStock = isOutOfStock;
      item.hasInsufficientStock = hasInsufficientStock;
      item.stockAvailability = nextStatus;
      item.stockCheckedAt = checkedAt;

      // Keep the last known price and image if the selected SKU disappeared.
      if (productActive && variantActive) {
        const basePrice = Number(variant.price ?? product.price ?? product.BasePrice);
        const salePrice = Number(variant.sale_price || 0);
        const currentPrice = salePrice > 0 && salePrice < basePrice ? salePrice : basePrice;
        if (Number.isFinite(currentPrice) && currentPrice > 0 && item.unitPrice !== currentPrice) {
          priceChanged.push({ id: item.id_product_detail, previousPrice: item.unitPrice, currentPrice });
          item.unitPrice = currentPrice;
        }
        if (variant.size != null) {
          item.size = { size_name: String(variant.size), standard: variant.standard || item.size?.standard };
        }
        const colorName = variant.color || item.color?.color_label || item.color?.color_name;
        const color = (product.colors || []).find(c =>
          normalizeVariantText(c.name || c.ColorName) === normalizeVariantText(colorName));
        const image = color?.image || color?.ImageURL || variant.image || product.image_url || item.color?.image;
        if (colorName) {
          item.color = {
            color_name: colorName, color_label: colorName, image,
            color_hex: color?.hex || variant.hex || item.color?.color_hex,
          };
        }
        if (item.product) {
          if (product.name) item.product.product_name = product.name;
          if (image) item.product.image_url = image;
          item.product.price = item.unitPrice;
        }
      }

      if (isOutOfStock) outOfStock.push(item);
      if (hasInsufficientStock) insufficient.push(item);
      if (
        previousStatus === "available" &&
        (nextStatus === "out_of_stock" || nextStatus === "insufficient")
      ) {
        newlyUnavailable.push(item);
      }
    }

    // Lưu giỏ hàng đã đồng bộ vào bộ nhớ
    saveCartForUser(activeUserKey, cartState.items);

    return { ok: true, outOfStock, insufficient, newlyUnavailable, priceChanged };
  } catch (error) {
    return {
      ok: false,
      message: error?.message || "Khong the kiem tra ton kho luc nay.",
      outOfStock: [],
      insufficient: [],
      newlyUnavailable: [],
    };
  } finally {
    isCheckingCartStock.value = false;
  }
};

export const refreshCartAvailability = () => {
  if (cartStockRefreshInFlight?.owner === activeUserKey) return cartStockRefreshInFlight.promise;
  const refresh = { owner: activeUserKey };
  refresh.promise = refreshCartStockFromServer().finally(() => {
    if (cartStockRefreshInFlight === refresh) cartStockRefreshInFlight = null;
  });
  cartStockRefreshInFlight = refresh;
  return refresh.promise;
};

// ============================================================
// ADD TO CART
// ============================================================

export const addToCart = async (payload) => {
  const {
    product,
    quantity = 1,
    size = {},
    color = {},
    variantId = null,
    stockQuantity = null,
  } = payload || {};

  // ----------------------------------------------------------
  // KIỂM TRA PRODUCT
  // ----------------------------------------------------------

  if (!product) {
    return {
      ok: false,
      message: "Sản phẩm không hợp lệ.",
    };
  }

  // ----------------------------------------------------------
  // PRODUCT ID
  // ----------------------------------------------------------

  const productId =
    product.id_product ??
    product.id ??
    product.ProductID;
  const normalizedProductId = Number(productId);
  if (!Number.isSafeInteger(normalizedProductId) || normalizedProductId <= 0) {
    return { ok: false, message: "Mã sản phẩm không hợp lệ." };
  }

  // ----------------------------------------------------------
  // PRODUCT NAME
  // ----------------------------------------------------------

  const productName =
    product.product_name ??
    product.name ??
    product.ProductName ??
    "Sản phẩm";

  // ----------------------------------------------------------
  // PRICE
  // ----------------------------------------------------------

  const basePrice = Number(
    product.price ??
    product.BasePrice ??
    0,
  );

  const salePrice = Number(
    product.sale_price ??
    product.SalePrice ??
    0,
  );
  if (!Number.isFinite(basePrice) || basePrice < 0 || !Number.isFinite(salePrice) || salePrice < 0 || (salePrice > 0 && salePrice > basePrice)) {
    return { ok: false, message: "Giá sản phẩm không hợp lệ." };
  }

  const productPrice =
    salePrice > 0
      ? salePrice
      : basePrice;

  // ----------------------------------------------------------
  // IMAGE
  // ----------------------------------------------------------

  const productImage =
    color.image ??
    color.image_url ??
    product.image_url ??
    product.ImageURL ??
    product.image ??
    "";

  // ----------------------------------------------------------
  // SIZE
  // ----------------------------------------------------------

  const sizeName =
    size.size_name ??
    size.SizeName ??
    size.name ??
    size.size ??
    "42";

  // ----------------------------------------------------------
  // COLOR
  // ----------------------------------------------------------

  const colorName =
    color.color_label ??
    color.color_name ??
    color.ColorName ??
    color.name ??
    "Tiêu chuẩn";

  const colorHex =
    color.color_hex ??
    color.hex ??
    "";

  // ----------------------------------------------------------
  // VARIANT ID
  // ----------------------------------------------------------

  const normalizedVariantId =
    variantId ??
    payload.variant_id ??
    product.variant_id ??
    product.id_variant ??
    null;
  const numericVariantId = normalizedVariantId === null || normalizedVariantId === undefined || String(normalizedVariantId).trim() === ""
    ? null
    : Number(normalizedVariantId);
  if (numericVariantId !== null && (!Number.isSafeInteger(numericVariantId) || numericVariantId <= 0)) {
    return { ok: false, message: "Mã biến thể không hợp lệ." };
  }

  // ----------------------------------------------------------
  // ATTRIBUTES
  // ----------------------------------------------------------

  const attributes = {
    material_name:
      product.material_name ??
      product.MaterialName ??
      "",

    sole_name:
      product.sole_name ??
      product.SoleName ??
      "",

    cushioning_name:
      product.cushioning_name ??
      product.CushioningName ??
      "",

    brand_name:
      product.brand_name ??
      product.BrandName ??
      "",

    category_name:
      product.category_name ??
      product.category ??
      "",

    sport:
      product.sport ??
      product.Sport ??
      "",

  };

  // ==========================================================
  // TỒN KHO
  // ==========================================================
  //
  // stockQuantity là ảnh chụp giới hạn để phản hồi nhanh trên giao diện.
  // Giỏ hàng không giữ và không trừ tồn; server sẽ kiểm tra lại khi đặt đơn
  // và chỉ trừ thật khi quản lý xác nhận đơn.
  // ==========================================================

  const hasFreshStock =
    (stockQuantity !== null && stockQuantity !== undefined) ||
    (product.stock_quantity !== null && product.stock_quantity !== undefined) ||
    (product.total_stock !== null && product.total_stock !== undefined);

  let stock = Number(
    stockQuantity ??
      product.stock_quantity ??
      product.total_stock ??
      0,
  );

  if (!Number.isFinite(stock) || stock < 0) {
    stock = 0;
  }

  // ==========================================================
  // QUANTITY
  // ==========================================================

  const requestedQuantity =
    Number(quantity);

  if (
    !Number.isFinite(
      requestedQuantity,
    ) ||
    !Number.isInteger(requestedQuantity) ||
    requestedQuantity < 1
  ) {
    return {
      ok: false,
      message: "Số lượng không hợp lệ.",
    };
  }

  // ==========================================================
  // ID CHI TIẾT GIỎ
  // ==========================================================
  //
  // Có variant ID:
  //
  // 10_variant_101
  // 10_variant_102
  //
  // => 2 biến thể khác nhau.
  //
  // Không có variant ID:
  //
  // product + size + color
  //
  // ==========================================================

  const detailId =
    numericVariantId !== null
      ? `${normalizedProductId}_variant_${numericVariantId}`
      : `${normalizedProductId}_${String(sizeName)}_${String(colorName)}`;

  // ==========================================================
  // TÌM ITEM ĐÃ CÓ
  // ==========================================================

  const existingItem =
    cartState.items.find(
      (item) =>
        item.id_product_detail ===
        detailId,
    );

  // ==========================================================
  // ITEM ĐÃ CÓ
  // ==========================================================

  if (existingItem) {
    const currentQuantity =
      Number(existingItem.quantity || 0);

    const newQuantity =
      currentQuantity +
      requestedQuantity;

    // Nếu API không gửi stock mới,
    // dùng stock đã lưu trong cart.
    const currentStock = hasFreshStock
      ? stock
      : Number(existingItem.stockQuantity ?? 0);

    if (newQuantity > currentStock) {
      return {
        ok: false,
        message:
          `Biến thể này chỉ còn ${currentStock} sản phẩm trong kho.`,
      };
    }

    existingItem.quantity =
      newQuantity;

    existingItem.variant_id = numericVariantId;
    existingItem.stockReserved = false;
    existingItem.stockQuantity = currentStock;

    existingItem.isOutOfStock = false;
    existingItem.hasInsufficientStock = false;
    existingItem.stockAvailability = "available";
    existingItem.stockCheckedAt = Date.now();
    existingItem.size = { size_name: String(sizeName), standard: size.standard || existingItem.size?.standard };
    existingItem.color = {
      color_label: colorName, color_name: colorName, color_hex: colorHex, image: productImage,
    };

    existingItem.unitPrice =
      productPrice;

    existingItem.product = {
      ...existingItem.product,

      product_name:
        productName,

      price:
        productPrice,

      image_url:
        productImage,

      ...attributes,
    };

    return {
      ok: true,
      message:
        "Đã cập nhật số lượng.",
    };
  }

  // ==========================================================
  // ITEM MỚI
  // ==========================================================

  if (requestedQuantity > stock) {
    return {
      ok: false,
      message:
        stock <= 0
          ? `Size ${sizeName} - ${colorName} đã hết hàng.`
          : `Biến thể này chỉ còn ${stock} sản phẩm trong kho.`,
    };
  }

  // ==========================================================
  // THÊM CART ITEM
  // ==========================================================

  cartState.items.unshift({
    // ID duy nhất của dòng giỏ
    id_product_detail:
      detailId,

    // Product
    id_product:
      normalizedProductId,

    // Variant thật
    variant_id:
      numericVariantId,

    // Product snapshot
    product: {
      id_product:
        normalizedProductId,

      product_name:
        productName,

      price:
        productPrice,

      image_url:
        productImage,

      ...attributes,
    },

    // Size
    size: {
      standard: size.standard,
      size_name:
        String(sizeName),
    },

    // Color
    color: {
      image: productImage,
      color_label:
        colorName,

      color_name:
        colorName,

      color_hex:
        colorHex,
    },

    // Attributes
    attributes,

    // Quantity trong cart
    quantity:
      requestedQuantity,

    // Giá tại thời điểm thêm
    unitPrice:
      productPrice,

    // ========================================================
    // Lưu lượng kho hiện tại để giới hạn số lượng trong giỏ.
    // ========================================================

    stockQuantity:
      stock,

    stockReserved: false,

    isOutOfStock: false,
    hasInsufficientStock: false,
    stockAvailability: "available",
    stockCheckedAt: Date.now(),
  });

  return {
    ok: true,
    message:
      "Đã thêm vào giỏ hàng.",
  };
};

// ============================================================
// INCREASE
// ============================================================

export const increaseQuantity = async (
  detailId,
) => {
  const item =
    cartState.items.find(
      (i) =>
        i.id_product_detail ===
        detailId,
    );

  if (!item) {
    return {
      ok: false,
      message:
        "Không tìm thấy sản phẩm trong giỏ.",
    };
  }

  if (item.isOutOfStock) {
    return {
      ok: false,
      message: "Sản phẩm này đã hết hàng. Vui lòng chọn sản phẩm khác.",
    };
  }

  const stock =
    Number(
      item.stockQuantity || 0,
    );

  const quantity =
    Number(
      item.quantity || 0,
    );

  if (quantity + 1 > stock) {
    return {
      ok: false,
      message:
        `Biến thể này chỉ còn ${stock} sản phẩm trong kho.`,
    };
  }

  item.quantity = quantity + 1;

  return {
    ok: true,
    message:
      "Đã tăng số lượng.",
  };
};

// ============================================================
// DECREASE
// ============================================================

export const decreaseQuantity = async (
  detailId,
) => {
  const item =
    cartState.items.find(
      (i) =>
        i.id_product_detail ===
        detailId,
    );

  if (!item) {
    return {
      ok: false,
      message:
        "Không tìm thấy sản phẩm trong giỏ.",
    };
  }

  const quantity =
    Number(
      item.quantity || 0,
    );

  if (quantity <= 1) {
    return {
      ok: false,
      message:
        "Số lượng tối thiểu là 1.",
    };
  }

  item.quantity = quantity - 1;

  const stock = Number(item.stockQuantity || 0);
  item.hasInsufficientStock =
    !item.isOutOfStock && quantity - 1 > stock;
  item.stockAvailability = item.isOutOfStock
    ? "out_of_stock"
    : item.hasInsufficientStock
      ? "insufficient"
      : "available";

  return {
    ok: true,
    message:
      "Đã giảm số lượng.",
  };
};

// ============================================================
// REMOVE
// ============================================================

export const removeFromCart = async (
  detailId,
) => {
  const index =
    cartState.items.findIndex(
      (item) =>
        item.id_product_detail ===
        detailId,
    );

  if (index !== -1) {
    cartState.items.splice(
      index,
      1,
    );
  }
  return { ok: true };
};

// ============================================================
// CLEAR CART
// ============================================================

export const clearCart = async () => {
  cartState.items.splice(
    0,
    cartState.items.length,
  );
  return { ok: true };
};

// ============================================================
// MINI CART
// ============================================================

export const showMiniCart = () => {
  cartState.isMiniCartOpen =
    true;
};

export const hideMiniCart = () => {
  cartState.isMiniCartOpen =
    false;
};

export const toggleMiniCart = () => {
  cartState.isMiniCartOpen =
    !cartState.isMiniCartOpen;
};

// ============================================================
// DRAWER CART (slide-over, không làm mất trang nền)
// ============================================================

export const showDrawer = () => {
  cartState.isDrawerOpen = true;
  cartState.isMiniCartOpen = false;
};

export const hideDrawer = () => {
  cartState.isDrawerOpen = false;
};

export const toggleDrawer = () => {
  if (cartState.isDrawerOpen) hideDrawer();
  else showDrawer();
};
