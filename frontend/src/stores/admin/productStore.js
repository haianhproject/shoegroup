// Tìm kiếm, chỉnh sửa và lưu sản phẩm.
import { ref, reactive, computed, watch } from 'vue';
import { productStockTotal, productVariants } from './inventoryStore';
import { LOW_STOCK_THRESHOLD, db, formatProductCode, notify, plainText, apiWrite, confirmModal } from './core';
import { normalizeStatusText } from '@/stores/orderStore';
import { formModal } from './forms';
import { fetchAllData } from './data';


/* ---------------- PRODUCTS ---------------- */
export const productSearch = ref("");
export const filterCategory = ref("");
export const filterProductState = ref("");
export const productNameLimit = 100;
export const productFormOpen = ref(false);
export const productSaving = ref(false);
export const productDirty = ref(false);
export const productValidationAttempted = ref(false);
export const productTouched = reactive({});
export function productFieldError(key) {
  if(!productValidationAttempted.value && !productTouched[key]) return '';
  if(key==='name' && !productForm.name.trim()) return 'Vui lòng nhập tên sản phẩm.';
  if(key==='name' && productForm.name.trim().length > productNameLimit) return `Tên sản phẩm tối đa ${productNameLimit} ký tự.`;
  if(key==='category_id' && !(Number(productForm.category_id)>0)) return 'Vui lòng chọn danh mục.';
  return '';
}
export function variantFieldError(variant,key) {
  if(key==='size') return variant.size_error || '';
  if(!productValidationAttempted.value && !variant.touched?.[key]) return '';
  const raw=variant[key],n=Number(raw);
  if(key==='price' && (!Number.isFinite(n) || n<=0 || n>1e12)) return 'Nhập giá bán lớn hơn 0, tối đa 1.000 tỷ đồng.';
  if(key==='stock' && (raw==='' || raw==null || !Number.isSafeInteger(n) || n<0 || n>1e6)) return 'Tồn kho phải là số nguyên từ 0 đến 1.000.000.';
  return '';
}

const productStateOrder = { available: 0, low: 0, out: 1, inactive: 2 };

function productState(product) {
  if (product.active === false) return 'inactive';
  const stock = productStockTotal(product.id);
  if (stock <= 0) return 'out';
  return stock <= LOW_STOCK_THRESHOLD ? 'low' : 'available';
}

export function needsCatalogSetup(product) {
  return product.active !== false && !productVariants(product.id)
    .some(variant => variant.active !== false && Number(variant.price) > 0);
}

export const filteredProducts = computed(() => {
  const query = normalizeStatusText(productSearch.value);
  const skuMatches = query ? new Set(db.inventory.filter(v => normalizeStatusText(v.sku).includes(query))
    .map(v => String(v.product_id))) : null;
  return db.products
    .filter(p => (!query || normalizeStatusText(p.name).includes(query)
      || normalizeStatusText(p.code || formatProductCode(p.id)).includes(query) || skuMatches?.has(String(p.id)))
      && (!filterCategory.value || String(p.category_id) === String(filterCategory.value)))
    .map(product => ({ product, state: productState(product) }))
    .filter(({ state, product }) => filterProductState.value === 'unpublished'
      ? needsCatalogSetup(product)
      : !filterProductState.value || state === filterProductState.value)
    .sort((a, b) => productStateOrder[a.state] - productStateOrder[b.state]
      || Number(b.product.id) - Number(a.product.id))
    .map(({ product }) => product);
});
function emptyProduct() {
  return {
    id: null,
    name: "",
    description: "",
    category_id: "",
    brand_id: "",
    material_id: "",
    price: 0,
    image_url: "",
    is_featured: false,
    active: true,
    default_stock: 0,
    colors: [],
    sizes: [],
    variants: [],
  };
}
export const productForm = reactive(emptyProduct());
export const colorDraft = ref("");
export const sizeDraft = ref("");
export const colorImageDraft = ref("");
export const SHOE_SIZES = [
  "36", "37", "38", "39", "40", "41", "42", "43", "44", "45", "46",
];
export const productFormVariantCount = computed(() =>
  (productForm.colors || []).reduce(
    (n, c) => n + (Array.isArray(c.variants) ? c.variants.length : 0),
    0,
  ),
);
export const productFormStockTotal = computed(() =>
  (productForm.colors || []).reduce(
    (sum, c) =>
      sum +
      (Array.isArray(c.variants)
        ? c.variants.reduce((s, v) => s + (Number(v.stock) || 0), 0)
        : 0),
    0,
  ),
);
export const productFormColorCount = computed(
  () => (productForm.colors || []).length,
);
export function colorStockTotal(c) {
  return Array.isArray(c && c.variants)
    ? c.variants.reduce((s, v) => s + (Number(v.stock) || 0), 0)
    : 0;
}
export function openProductForm(p) {
  productFormOpen.value=false;
  colorDraft.value = "";
  colorImageDraft.value = "";
  productValidationAttempted.value=false;
  for(const key of Object.keys(productTouched)) delete productTouched[key];
  Object.assign(productForm, emptyProduct());
  if (p) {
    Object.assign(productForm, JSON.parse(JSON.stringify(p)));
    const loadedVariants = productVariants(p.id).length ? productVariants(p.id) : productForm.variants || [];
    let colors = Array.isArray(productForm.colors) ? [...productForm.colors] : [];

    const colorNames = new Set(colors.map((c) => c.name));
    for (const v of loadedVariants) {
      if (v.color && !colorNames.has(v.color)) {
        colorNames.add(v.color);
        colors.push({
          name: v.color,
          hex: v.hex || v.color_hex || colorHex(v.color),
          image: v.image || "",
        });
      }
    }

    productForm.colors = colors.map((c) => {
      const colorName = String(c.name || c.color_name || c.ColorName || "").trim();
      const sourceColorId = c.id ?? c.color_id ?? c.ColorID;
      const catalogColor = db.colors.find(
        (item) =>
          (sourceColorId != null && String(item.id) === String(sourceColorId)) ||
          String(item.name || "").trim().toLocaleLowerCase("vi") ===
            colorName.toLocaleLowerCase("vi"),
      );

      return {
        id: catalogColor?.id ?? sourceColorId,
        name: colorName || catalogColor?.name || "",
        hex: c.hex || catalogColor?.hex || colorHex(colorName),
        image: c.image || "",
        variants: loadedVariants
          .filter((v) => String(v.color) === colorName)
          .map((v) => ({
            id: v.id,
            size: String(v.size),
            stock: Number(v.stock) || 0,
            version: v.version,
            size_id: v.size_id,
            standard: v.standard || "EU",
            sku: v.sku || "",
            price: Number(v.price ?? productForm.price),
            active: v.active !== false,
          })),
      };
    });
    productForm.sizes =
      productForm.sizes && productForm.sizes.length
        ? productForm.sizes
        : Array.from(new Set(loadedVariants.map((v) => String(v.size))));
    productForm.default_stock = 0;
    productForm.variants = productForm.variants || [];
  }
  for(const color of productForm.colors) color.addition=emptyVariantAddition(color.variants);
  productFormOpen.value = true;
  productDirty.value=false;
}
watch(productForm,()=>{if(productFormOpen.value) productDirty.value=true;},{deep:true,flush:'sync'});
export function closeProductForm() {
  productFormOpen.value = false;
}
export const availableVariantSizes = computed(() => db.sizes.filter(s=>s.active).slice().sort((a,b)=>a.standard.localeCompare(b.standard)||Number(a.name)-Number(b.name)));
function emptyVariantAddition(variants=[]) {
  const prices=[...new Set(variants.map(v=>Number(v.price)))];
  return {standard:variants[0]?.standard || 'EU',size_ids:[],price:prices.length===1 && Number.isFinite(prices[0]) && prices[0]>0?prices[0]:'',stock:0,attempted:false,touched:{},selection_error:''};
}
export function variantAddition(color) {
  return color.addition ||= emptyVariantAddition(color.variants);
}
export function availableSizesForColor(color) {
  return availableVariantSizes.value.filter(size=>size.standard===variantAddition(color).standard && !(color.variants || []).some(v=>
    String(v.size_id)===String(size.id) || ((v.standard || 'EU')===size.standard && Number(v.size)===Number(size.name))));
}
export function variantAdditionFieldError(color,key) {
  const addition=variantAddition(color);
  if(key==='sizes' && addition.selection_error) return addition.selection_error;
  if(!addition.attempted && !addition.touched[key]) return '';
  if(key==='sizes') return addition.size_ids.length?'':'Vui lòng chọn ít nhất một kích cỡ chưa có.';
  return variantFieldError({[key]:addition[key],touched:{[key]:true}},key);
}
export function addPendingVariants(index) {
  const color=productForm.colors[index];if(!color) return false;
  const addition=variantAddition(color);addition.attempted=true;addition.selection_error='';
  if(['sizes','price','stock'].some(key=>variantAdditionFieldError(color,key))) return false;
  const available=availableSizesForColor(color),ids=[...new Set(addition.size_ids.map(String))];
  const sizes=ids.map(id=>available.find(s=>String(s.id)===id));
  if(sizes.some(s=>!s)) {
    addition.size_ids=addition.size_ids.filter(id=>available.some(s=>String(s.id)===String(id)));
    addition.selection_error='Kích cỡ đã có hoặc không còn hoạt động. Vui lòng chọn lại.';return false;
  }
  if(!Array.isArray(color.variants)) color.variants=[];
  color.variants.push(...sizes.map(size=>({size_id:size.id,size:size.name,standard:size.standard,price:Number(addition.price),stock:Number(addition.stock),active:productForm.active!==false})));
  addition.size_ids=[];addition.attempted=false;addition.touched={};
  return true;
}
export function removeDraftVariant(index,variant) {
  const color=productForm.colors[index];
  if(!color || variant.id) return false;
  const row=color.variants?.indexOf(variant);
  if(row==null || row<0) return false;
  color.variants.splice(row,1);return true;
}
function hasPendingVariantAdditions() {
  let pending=false;
  for(const color of productForm.colors) if(variantAddition(color).size_ids.length) {
    color.addition.selection_error='Bấm “Thêm biến thể” để đưa các kích cỡ đã chọn vào bản nháp.';pending=true;
  }
  return pending;
}
export function changeVariantSize(index,variant,sizeId,event) {
  const c=productForm.colors[index],s=availableVariantSizes.value.find(s=>String(s.id)===String(sizeId));
  if(!s || c.variants.some(v=>v!==variant && String(v.size_id)===String(s.id))) {
    if(event) event.target.value=variant.size_id;
    variant.size_error='Kích cỡ đã có trong màu này hoặc ngừng hoạt động.';return;
  }
  variant.size_error='';
  Object.assign(variant,{size_id:s.id,size:s.name,standard:s.standard});
}
export function setColorActive(index,active) {
  if(active && !productForm.active) return;
  for(const v of productForm.colors[index]?.variants || []) v.active=active;
}
export function changeColor(index, newColorId) {
  const c = productForm.colors[index];
  if (!c) return;
  const target = db.colors.find((x) => String(x.id) === String(newColorId));
  if (!target) return;
  const exists = productForm.colors.some((x, i) => i !== index && x.name === target.name);
  if (exists) {
    notify("Màu " + target.name + " đã có trong danh sách màu của sản phẩm này", "warning");
    return;
  }
  c.id = target.id;
  c.name = target.name;
  c.hex = target.hex;
  notify("Đã đổi sang màu " + target.name, "info");
}
export function addColor() {
  const c = db.colors.find((x) => String(x.id) === String(colorDraft.value));
  if (!c) {
    notify("Vui lòng chọn màu", "error");
    return;
  }
  if (productForm.colors.some((x) => x.name === c.name)) {
    notify("Màu này đã được thêm", "error");
    return;
  }
  productForm.colors.push({
    id: c.id,
    name: c.name,
    hex: c.hex,
    image: colorImageDraft.value || "",
    variants: [],
    addition: emptyVariantAddition(),
  });
  if (productForm.colors.length === 1 && colorImageDraft.value) {
    productForm.image_url = colorImageDraft.value;
  }
  colorDraft.value = "";
  colorImageDraft.value = "";
}

function readImageFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve("");
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
function pickImageFile(e) {
  const file = e && e.target && e.target.files && e.target.files[0];
  if (!file) return null;
  if (!/^image\//.test(file.type)) {
    notify("Vui lòng chọn tệp ảnh hợp lệ", "error");
    return null;
  }
  if (file.size > 3 * 1024 * 1024) {
    notify("Ảnh quá lớn (tối đa 3MB)", "error");
    return null;
  }
  return file;
}
export async function onProductImageFile(e) {
  const file = pickImageFile(e);
  if (!file) return;
  productForm.image_url = await readImageFile(file);
  notify("Đã tải ảnh sản phẩm từ thiết bị", "success");
}
export function setColorImage(index, image) {
  const color = productForm.colors[index];
  if (!color) return;
  color.image = String(image ?? "");
  if (index === 0) productForm.image_url = color.image;
}
export async function onColorImageFile(e, index) {
  const file = pickImageFile(e);
  const color = productForm.colors[index];
  if (!file || !color) return;
  const image = await readImageFile(file);
  const currentIndex = productForm.colors.indexOf(color);
  if (currentIndex < 0) return;
  setColorImage(currentIndex, image);
  notify("Đã tải ảnh cho màu " + color.name, "success");
}
export async function onColorDraftImageFile(e) {
  const file = pickImageFile(e);
  if (!file) return;
  colorImageDraft.value = await readImageFile(file);
  notify("Đã tải ảnh cho màu mới", "success");
}
export async function onFormImageFile(e, key) {
  const file = pickImageFile(e);
  if (!file) return;
  formModal.data[key] = await readImageFile(file);
  notify("Đã tải ảnh từ thiết bị", "success");
}
export function removeColor(i) {
  const c=productForm.colors[i];
  if((c?.variants || []).some(v=>v.id)) { for(const v of c.variants) v.active=false; }
  else {
    productForm.colors.splice(i, 1);
  }
}
export function addSize() {
  const s = db.sizes.find((x) => String(x.id) === String(sizeDraft.value));
  if (!s) return;
  if (!productForm.sizes.includes(s.name)) productForm.sizes.push(s.name);
  sizeDraft.value = "";
}
export function removeSize(i) {
  productForm.sizes.splice(i, 1);
}
export function toggleSize(size) {
  const s = String(size);
  const idx = productForm.sizes.findIndex((x) => String(x) === s);
  if (idx >= 0) productForm.sizes.splice(idx, 1);
  else productForm.sizes.push(s);
}
export function hasSize(size) {
  return productForm.sizes.some((x) => String(x) === String(size));
}
export function buildVariantSku(name, color, size) {
  const part = (value) => plainText(value).toUpperCase().replace(/[^A-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return `${part(name || "SP").slice(0, 4)}-${part(color).slice(0, 42)}-${part(size).slice(0, 10)}`;
}
export function generateVariants() {
  const list = [];
  const colors = productForm.colors.length
    ? productForm.colors
    : [{ name: "Mặc định", hex: "#000000" }];
  const sizes = productForm.sizes.length ? productForm.sizes : ["FREE"];
  colors.forEach((c) =>
    sizes.forEach((s) => {
      const found = productForm.variants.find(
        (v) => v.color === c.name && v.size === s,
      );
      list.push(
        found || {
          color: c.name,
          hex: c.hex,
          size: s,
          sku: buildVariantSku(productForm.name, c.name, s),
          stock: 0,
        },
      );
    }),
  );
  productForm.variants = list;
}
export function addVariant() {
  productForm.variants.push({ color: "", size: "", sku: "", stock: 0 });
}
export function colorHex(name) {
  const c = db.colors.find((x) => x.name === name);
  return c ? c.hex : "#cccccc";
}
export function getMaterialName(id) {
  const m = db.materials.find((x) => String(x.id) === String(id));
  return m ? m.name : "—";
}
export async function saveProduct() {
  if(productSaving.value) return;
  if(hasPendingVariantAdditions()) return;
  if (!productForm.name.trim()) {
    notify("Vui lòng nhập tên sản phẩm", "error");
    return;
  }
  if(!Number.isSafeInteger(Number(productForm.category_id)) || Number(productForm.category_id)<=0) {
    notify("Vui lòng chọn danh mục sản phẩm.","error"); return;
  }
  const isEdit = !!productForm.id;
  const payload = JSON.parse(JSON.stringify(productForm));
  payload.sale_price = 0;
  const flatVariants = [];
  (productForm.colors || []).forEach((c) => {
    (c.variants || []).forEach((sv) => {
      const stock = sv.stock === '' || sv.stock == null ? NaN : Number(sv.stock);
      flatVariants.push({
        id: sv.id,
        version: sv.version,
        color_id:c.id,
        size_id:sv.size_id,
        standard:sv.standard || "EU",
        price:Number(sv.price ?? productForm.price),
        active:sv.active!==false,
        color: c.name,
        hex: colorHex(c.name),
        size: String(sv.size),
        sku: sv.sku || "",
        stock,
      });
    });
  });
  payload.variants = flatVariants;
  payload.colors=productForm.colors.map(({id,name,hex,image})=>({id,name,hex,image}));
  delete payload.price;
  if(flatVariants.some(v=>!Number.isFinite(v.price)||v.price<=0||!Number.isSafeInteger(v.stock)||v.stock<0)) {
    notify("Mỗi biến thể cần giá bán lớn hơn 0 và tồn kho nguyên không âm.","error"); return;
  }
  payload.sizes = Array.from(new Set(flatVariants.map((v) => String(v.size))));
  if (!flatVariants.length) {
    notify(
      "Sản phẩm chưa có biến thể nào. Hãy thêm màu và chọn size + số lượng trước khi lưu.",
      "error",
    );
    return;
  }
  if (flatVariants.every((v) => Number(v.stock) === 0)) {
    notify(
      "Lưu ý: tất cả biến thể đang có số lượng = 0 (sản phẩm sẽ báo hết hàng).",
      "warning",
    );
  }
  productSaving.value=true;
  try {
  const res = isEdit
    ? await apiWrite("/products/" + productForm.id, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
    : await apiWrite("/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
  if (!res.ok) {
    notify(
      res.data?.message || "Lưu sản phẩm thất bại (mã " +
        res.status +
        "). Kiểm tra kết nối máy chủ / cơ sở dữ liệu.",
      "error",
    );
    return;
  }
  notify(isEdit ? "Đã cập nhật sản phẩm" : "Đã thêm sản phẩm mới", "success");
  productFormOpen.value = false;
  fetchAllData();
  } finally { productSaving.value=false; }
}
export function requestSaveProduct() {
  productValidationAttempted.value=true;
  if(hasPendingVariantAdditions()) return;
  if(['name','category_id'].some(key=>productFieldError(key))) return;
  if(!Number.isSafeInteger(Number(productForm.category_id)) || Number(productForm.category_id)<=0) {
    notify("Vui lòng chọn danh mục sản phẩm.","error"); return;
  }
  const variants=productForm.colors.flatMap(c=>c.variants || []);
  if(!productForm.name.trim() || !variants.length || variants.some(v=>variantFieldError(v,'price') || variantFieldError(v,'stock') || variantFieldError(v,'size'))) {
    notify('Nhập tên sản phẩm, giá và tồn kho hợp lệ trước khi lưu.','error'); return;
  }
  Object.assign(confirmModal,{open:true,mode:'save-product',title:'Xác nhận lưu sản phẩm',message:productForm.active?'Lưu thông tin và các biến thể của sản phẩm này?':'Lưu sản phẩm ở trạng thái ngừng hoạt động và ngừng toàn bộ biến thể?',confirmLabel:'Lưu',danger:false});
}

/* ---- Modal chi tiết sản phẩm ---- */
export const productDetailModal = reactive({ open: false, product: null });
export function openProductDetail(p) {
  productDetailModal.product = p;
  productDetailModal.open = true;
}
export function closeProductDetail() {
  productDetailModal.open = false;
  productDetailModal.product = null;
}
