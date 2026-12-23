// Giữ nguyên đường dẫn import cho các trang quản trị. Mỗi module chỉ tạo trạng thái một lần.
export {
  API, LOW_STOCK_THRESHOLD, isNavOpen, isLoading, db, toasts, notify, dismissToast,
  apiErrors, api, apiWrite, subscribeAdminEvents, formatPrice, formatDate,
  getDisplayName, formatProductCode, confirmModal
} from '../../stores/admin/core';
export {
  handleLogout, activePosOrder, posCartBusy, posCartReady, posPendingCarts, posCartId,
  applyPosStockUpdates, loadPosCart, resetPosOrder, switchPosCart, addPendingPosCart,
  closePendingPosCart, posInvoiceModal, posInvoiceCompletedAt, closePosInvoice,
  openLastPosInvoice, printPosInvoice, posSearch, posSizeFilter, posColorFilter,
  posCatalogVariants, posSizeOptions, posColorOptions, posVariants, groupPosProducts, addToCart,
  removeCartItem, posCartItemMax, validateCartItemQty, posSubtotal, posCouponList,
  posDiscountAmount, posGrandTotal, usePosExactCash, posChange, applyPosCoupon,
  clearPosCoupon, posCustomerSearch, posCustomerSaving, selectedPosCustomer,
  posCustomerReady, setPosCustomerType, posCustomerResults, pickPosCustomer,
  savePosCustomerPhone, posSubmitting, posConfirmModal, checkoutPos, confirmPosCheckout
} from '../../stores/admin/posStore';
export {
  isPaymentSettled, pendingOrdersCount, lowStockCount, incompleteOrdersCount,
  outOfStockProductsCount, activeProductCount, categoryCount, brandCount, materialCount,
  colorCount, sizeCount, discountCount, customerCount, productVariants,
  productPriceLabel, productVariantCount, productStockTotal
} from '../../stores/admin/inventoryStore';
export {
  rangeOptions, dateRange, customRange, invalidDateRange, setRange, ordersInRange,
  statAccounts, statProducts, statOrders, localDateKey, revenueDate,
  revenueOrdersInRange, statRevenue, shippingRevenue, revenueRangeLabel, exportReport, validOrdersInRange,
  avgOrderValue, buildOrderStatusData, buildPaymentMethodData, paymentRevenueSummary,
  revenuePeriod, revenueByPeriod, topProductsPeriod, topProductsDate, topProductsMonth,
  topProductsYear, topProductsList, inventoryByColor, lowStockList, topCustomerByOrders,
  topCustomerBySpending, ratingStats, trendMode, setTrendMode, buildTrendData
} from '../../stores/admin/dashboard';
export {
  orderStatuses, orderStatusFilter, filteredOrders, countByStatus, getStatusBadgeClass,
  getPaymentBadgeClass, getNextAction, processOrderFlow, getDeliveryFailureOptions,
  getOrderActions, runOrderAction, cancelReasons, cancelModal,
  openCancelModal, submitCancelOrder, timelineModal, openOrderTimeline
} from '../../stores/admin/orderStore';
export {
  paymentChannel, paymentSearch, getOrderChannel, orderTimestamp, sortOrdersNewestFirst,
  paymentChannelOrders, paymentTotalCount, countOrdersByChannel, getPaymentMethodPill,
  canonicalAdminOrderStatus, getOrderStatusPill, getOrderResolutionReason,
  getTrackingCode, getShipperCode, orderDetail, openOrderDetail, closeOrderDetail,
  buildOrderHistory
} from '../../stores/admin/paymentStore';
export {
  SHOP_INFO, printInvoice
} from '../../stores/admin/receipt';
export {
  productSearch, filterCategory, filterProductState, productNameLimit, productFormOpen,
  productSaving, productDirty, productValidationAttempted, productTouched,
  productFieldError, variantFieldError, filteredProducts, productForm, colorDraft,
  sizeDraft, colorImageDraft, SHOE_SIZES, productFormVariantCount, productFormStockTotal,
  productFormColorCount, colorStockTotal, openProductForm, closeProductForm,
  availableVariantSizes, variantAddition, availableSizesForColor,
  variantAdditionFieldError, addPendingVariants, removeDraftVariant, changeVariantSize,
  setColorActive, changeColor, addColor, onProductImageFile, setColorImage,
  onColorImageFile, onColorDraftImageFile, onFormImageFile, removeColor, addSize,
  removeSize, toggleSize, hasSize, buildVariantSku, generateVariants, addVariant,
  colorHex, getMaterialName, saveProduct, requestSaveProduct, productDetailModal,
  openProductDetail, closeProductDetail
} from '../../stores/admin/productStore';
export {
  categorySearch, filteredCategories, activeCategories, categoriesBySport, getProductCount,
  brandSearch, brandStatusFilter, filteredBrands, getBrandProductCount, getBrandName,
  filteredColors, sizeSearch, sizeStandardFilter, sizeStatusFilter, filteredSizes,
  toggleCatalogStatus, toggleVariantStatus, filteredMaterials, getMaterialProductCount,
  filteredSoles, getSoleName, filteredCushionings, getCushioningName, filteredDiscounts,
  formatDateOnly, promotionDateInput, formatPromotionDate, isExpired, getProductName
} from '../../stores/admin/catalogStore';
export {
  discountTypes, discountStatuses, discountSearch, discountStatusFilter, getDiscountStatus,
  couponFinished, discountDetail, openDiscountDetail, toggleDiscountStatus,
  formatDiscountValue, filteredDiscountsList, discountModal, openDiscountForm,
  closeDiscountForm, saveDiscount, variantDiscountTypes, variantDiscountScopes,
  variantDiscountSearch, variantStatusFilter, variantColorOptions, variantSizeOptions,
  variantDiscountOptionsForScope, getVariantInfo, formatVariantDiscountValue,
  getVariantDiscountStatus, variantAlreadyDiscounted, filteredVariantDiscounts,
  variantDiscountModal, openVariantDiscountForm, closeVariantDiscountForm,
  openVariantDiscountDetail, resetVariantDiscountSelection, saveVariantDiscount
} from '../../stores/admin/discountStore';
export {
  toggleVariantDiscount, customerSearch, filteredCustomers, customerModal,
  viewCustomerDetails, closeCustomerDetails, staffStats, accountSearch, filteredAccounts,
  ROLE_OPTIONS, roleName, getRoleBadgeClass
} from '../../stores/admin/customerStore';
export {
  SPORTS, getColorName, handleColorHexChange, formModal, normalizeCatalogName,
  catalogNameKey, formValidation, formFieldError, touchFormField, requestCloseForm,
  formFields, openForm, saveForm
} from '../../stores/admin/forms';
export {
  deleteItem, toggleAccountLock, isProductSoftDeleted, restoreItem, doRestoreItem,
  deleteProduct, toggleProductStatus, executeConfirm
} from '../../stores/admin/confirm';
export {
  mapOrder, mergeOrders, ordersLoadError, refreshOrders, fetchAllData,
  fetchCatalog, catalogReady, catalogLoading, catalogError
} from '../../stores/admin/data';
