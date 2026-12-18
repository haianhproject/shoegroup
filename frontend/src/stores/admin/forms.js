// Biểu mẫu quản trị dùng chung.
import { reactive, computed } from 'vue';
import { db, notify, apiWrite } from './core';
import { ROLE_OPTIONS } from './customerStore';
import { fetchAllData } from './data';


/* ---------------- GENERIC CRUD FORM ---------------- */
export const SPORTS = [
  "Chạy Bộ",
  "Bóng Rổ",
  "Bóng Đá",
  "Tennis",
  "Thời Trang",
  "Tập Luyện",
];

/* getColorName: giữ nguyên bảng màu tiếng Việt + heuristic RGB */
export function getColorName(hex) {
  if (!hex) return "";

  let value = String(hex).trim().toUpperCase();

  if (/^#[0-9A-F]{3}$/.test(value)) {
    value =
      "#" +
      value[1] + value[1] +
      value[2] + value[2] +
      value[3] + value[3];
  }

  if (!/^#[0-9A-F]{6}$/.test(value)) return "";

  const colors = {
    "#000000": "Đen",
    "#FFFFFF": "Trắng",
    "#FF0000": "Đỏ",
    "#00FF00": "Xanh lá",
    "#008000": "Xanh lá đậm",
    "#0000FF": "Xanh dương",
    "#FFFF00": "Vàng",
    "#FFA500": "Cam",
    "#800080": "Tím",
    "#FFC0CB": "Hồng",
    "#A52A2A": "Nâu",
    "#808080": "Xám",
    "#C0C0C0": "Bạc",
    "#FFD700": "Vàng kim",
    "#000080": "Xanh navy",
    "#40E0D0": "Xanh ngọc",
    "#964B00": "Nâu đậm",
    "#F5F5DC": "Be",
    "#F5F5F5": "Trắng khói",
    "#D3D3D3": "Xám nhạt",
    "#A9A9A9": "Xám đậm",
    "#ADD8E6": "Xanh dương nhạt",
    "#87CEEB": "Xanh da trời",
    "#90EE90": "Xanh lá nhạt",
    "#006400": "Xanh lá đậm",
    "#DC143C": "Đỏ thẫm",
    "#8B0000": "Đỏ đậm",
    "#FF69B4": "Hồng đậm",
    "#EE82EE": "Tím hồng",
    "#4B0082": "Chàm",
    "#D2691E": "Nâu cam",
    "#DEB887": "Nâu be",
    "#F0E68C": "Vàng kaki",
    "#808000": "Xanh ô liu",
    "#008080": "Xanh cổ vịt",
    "#00FFFF": "Xanh cyan",
    "#7FFFD4": "Xanh ngọc nhạt",
    "#F0F8FF": "Xanh trắng",
    "#FA8072": "Hồng san hô",
    "#FF7F50": "Cam san hô",
    "#E6E6FA": "Tím lavender",
    "#B0C4DE": "Xanh thép nhạt",
    "#708090": "Xám xanh",
    "#2F4F4F": "Xám xanh đậm",
    "#F4A460": "Nâu cát",
    "#CD853F": "Nâu đất",
    "#BC8F8F": "Hồng nâu",
    "#DA70D6": "Tím lan",
    "#BA55D3": "Tím đậm",
    "#6A5ACD": "Xanh tím",
    "#483D8B": "Xanh tím đậm",
    "#5F9EA0": "Xanh xám",
    "#4682B4": "Xanh thép",
    "#1E90FF": "Xanh dương sáng",
    "#4169E1": "Xanh hoàng gia",
    "#32CD32": "Xanh chanh",
    "#ADFF2F": "Xanh vàng",
    "#BDB76B": "Vàng ô liu",
    "#FF6347": "Đỏ cà chua",
    "#FFE4C4": "Be sáng",
    "#FFF8DC": "Kem",
  };

  if (colors[value]) return colors[value];

  const r = parseInt(value.slice(1, 3), 16);
  const g = parseInt(value.slice(3, 5), 16);
  const b = parseInt(value.slice(5, 7), 16);

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const brightness = (r + g + b) / 3;

  if (brightness >= 245) return "Trắng nhạt";
  if (brightness <= 25) return "Đen";
  if (delta <= 18) {
    if (brightness >= 190) return "Xám nhạt";
    if (brightness <= 75) return "Xám đậm";
    return "Xám";
  }

  if (r === max && g > 70 && b < 100) {
    return g > r * 0.65 ? "Cam" : "Đỏ";
  }
  if (r === max && g === max && b < max * 0.65) {
    return "Vàng";
  }
  if (r === max && g > b * 1.3 && g > 70) {
    return "Cam";
  }
  if (g === max && r < g * 0.75 && b < g * 0.75) {
    return "Xanh lá";
  }
  if (b === max && r < b * 0.75 && g < b * 0.85) {
    return "Xanh dương";
  }
  if (r > 100 && b > 100 && g < Math.min(r, b) * 0.8) {
    return "Tím";
  }
  if (r > 180 && g > 100 && b > 100) {
    return "Hồng";
  }
  if (r > g && g > b) return "Nâu";
  if (g > r && g > b) return "Xanh lá";
  if (b > r && b > g) return "Xanh dương";
  return "Màu tùy chỉnh";
}
export function handleColorHexChange(hex, commit = false) {
  if (formModal.type !== "colors") return;

  let normalizedHex = String(hex || "").trim().toUpperCase();
  if (commit && /^#[0-9A-F]{3}$/.test(normalizedHex)) normalizedHex='#'+[...normalizedHex.slice(1)].map(c=>c+c).join('');
  formModal.data.hex = normalizedHex;

  const colorName = getColorName(normalizedHex);
  if (colorName) formModal.data.name = colorName;
}
const fieldDefs = {
  categories: [
    { key: "name", label: "Tên danh mục *", required: true },
    {
      key: "sport",
      label: "Bộ môn thể thao *",
      type: "select",
      required: true,
    },
    { key: "active", label: "Hoạt động", type: "checkbox" },
  ],

  brands: [
    { key: "name", label: "Tên thương hiệu *", required: true },
    {
      key: "logo_url",
      label: "Logo thương hiệu (ảnh trong máy)",
      type: "image",
    },
    { key: "sort_order", label: "Thứ tự", type: "number" },
    { key: "active", label: "Hoạt động", type: "checkbox" },
  ],

  materials: [
    { key: "name", label: "Tên chất liệu *", required: true },
    { key: "active", label: "Hoạt động", type: "checkbox" },
  ],

  soles: [
    { key: "name", label: "Tên đế giày *", required: true },
    { key: "active", label: "Hoạt động", type: "checkbox" },
  ],

  cushionings: [
    { key: "name", label: "Tên đệm giày *", required: true },
    { key: "active", label: "Hoạt động", type: "checkbox" },
  ],

  colors: [
    { key: "name", label: "Tên màu *", required: true },
    {
      key: "hex",
      label: "Mã màu *",
      type: "color",
      required: true,
    },
    { key: "active", label: "Hoạt động", type: "checkbox" },
  ],

  sizes: [
    {
      key: "name",
      label: "Kích cỡ *",
      type: "text",
      inputmode: "decimal",
      required: true,
    },
    {
      key: "standard",
      label: "Hệ kích cỡ *",
      type: "select",
      required: true,
    },
    { key: "active", label: "Hoạt động", type: "checkbox" },
  ],

  discounts: [
    { key: "code", label: "Mã khuyến mại *", required: true },
    { key: "name", label: "Tên chương trình *", required: true },
    {
      key: "discount_type",
      label: "Kiểu giảm *",
      type: "select",
      required: true,
    },
    {
      key: "value",
      label: "Giá trị giảm *",
      type: "number",
      required: true,
    },
    { key: "min_order", label: "Đơn tối thiểu", type: "number" },
    { key: "max_discount", label: "Giảm tối đa", type: "number" },
    { key: "start_date", label: "Ngày bắt đầu", type: "date" },
    { key: "expiry", label: "Ngày hết hạn", type: "date" },
    {
      key: "quantity",
      label: "Giới hạn lượt (UsageLimit)",
      type: "number",
    },
    { key: "description", label: "Mô tả", type: "textarea" },
    { key: "active", label: "Hoạt động", type: "checkbox" },
  ],

  accounts: [
    {
      key: "username",
      label: "Email đăng nhập *",
      type: "email",
      required: true,
    },
    { key: "name", label: "Họ tên *", required: true },
    {
      key: "role_id",
      label: "Phân quyền *",
      type: "select",
      required: true,
    },
    {
      key: "password",
      label: "Mật khẩu (để trống nếu không đổi)",
      type: "password",
    },
    { key: "active", label: "Hoạt động", type: "checkbox" },
  ],
};

export const formModal = reactive({
  open: false,
  type: "",
  title: "",
  data: {},
  touched:{}, submitted:false, saving:false, serverErrors:{}, error:'', initial:'', discardConfirm:false,
});

// Tên chỉ tự đổi khi người dùng nhập/chọn HEX, không ghi đè tên đã lưu lúc mở form.

export function normalizeCatalogName(value) {
  return String(value ?? '').normalize('NFC').replace(/[\s\u200B]+/g,' ').trim();
}
export function catalogNameKey(value) {
  return normalizeCatalogName(value).replace(/ /g,'').toLowerCase();
}
export const formValidation = computed(()=>{
  const errors={},data=formModal.data,type=formModal.type;
  for(const field of formFields.value) if(field.required && !field.disabled && (data[field.key]==null || String(data[field.key]).trim()==='')) errors[field.key]='Vui lòng nhập '+field.label.replace(/\s*\*$/,'').toLowerCase()+'.';
  if(['categories','brands','materials','colors'].includes(type)) {
    const name=normalizeCatalogName(data.name),key=catalogNameKey(name),max=type==='colors'?50:100;
    if(!key) errors.name='Vui lòng nhập tên, không chỉ gồm khoảng trắng.';
    else if(name.length>max) errors.name=`Tên không được vượt quá ${max} ký tự.`;
    else {
      const duplicate=db[type].find(row=>String(row.id)!==String(data.id) && catalogNameKey(row.name)===key);
      if(duplicate) errors.name=`Tên này đã tồn tại (#${duplicate.id}${duplicate.active?'':', ngừng hoạt động'}). Hãy dùng bản ghi hiện có.`;
    }
  }
  if (type === "colors" && data.hex && !/^#[0-9A-Fa-f]{6}$/.test(String(data.hex).trim())) {
    errors.hex = "Mã màu phải có dạng #RRGGBB, ví dụ #FF0000.";
  }
  if(type==='sizes') {
    const standard=String(data.standard || '').trim().toUpperCase(),raw=String(data.name ?? '').trim().replace(',','.');
    const n=Number(raw);
    if(!['EU','US','UK'].includes(standard)) errors.standard='Chọn hệ kích cỡ EU, US hoặc UK.';
    if(raw && (!/^\d+(?:\.\d+)?$/.test(raw) || !Number.isFinite(n) || !Number.isInteger(n*2) || n<(standard==='EU'?14:0) || n>(standard==='EU'?60:22))) errors.name=standard==='EU'?'Kích cỡ EU phải từ 14 đến 60, bước 0,5.':'Kích cỡ US/UK phải từ 0 đến 22, bước 0,5.';
    if(raw && !errors.name) {
      const duplicate=db.sizes.find(s=>String(s.id)!==String(data.id) && s.standard===standard && Number(s.name)===n);
      if(duplicate) errors.name=`Kích cỡ ${standard} ${n} đã tồn tại (#${duplicate.id}${duplicate.active?'':', ngừng hoạt động'}). Hãy dùng bản ghi hiện có.`;
    }
  }
  if(type==='accounts') {
    if(data.username && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(data.username).trim())) errors.username='Địa chỉ email chưa hợp lệ.';
    if(data.password && String(data.password).length<6) errors.password='Mật khẩu phải có ít nhất 6 ký tự.';
  }
  if(type==='discounts' && !(Number(data.value)>0)) errors.value='Giá trị giảm phải lớn hơn 0.';
  return errors;
});
export function formFieldError(key) {
  return formModal.serverErrors[key] || ((formModal.submitted || formModal.touched[key])?formValidation.value[key]:'') || '';
}
export function touchFormField(key) {
  formModal.touched[key]=true;
  formModal.serverErrors={};formModal.error='';formModal.discardConfirm=false;
}
export function requestCloseForm() {
  if(formModal.saving) return;
  if(JSON.stringify(formModal.data)!==formModal.initial) formModal.discardConfirm=true;
  else formModal.open=false;
}
export const formFields = computed(() => {
  const defs = fieldDefs[formModal.type] || [];
  return defs.map((f) => {
    if(formModal.type==='accounts' && f.key==='password') return {...f,required:!formModal.data.id,label:formModal.data.id?f.label:'Mật khẩu *'};
    if(formModal.type==='sizes' && f.key==='standard') return {...f,options:['EU','US','UK'].map(s=>({value:s,label:s}))};
    if (f.key === "brand_id")
      return {
        ...f,
        options: db.brands.map((b) => ({ value: b.id, label: b.name })),
      };
    if (f.key === "sport")
      return {
        ...f,
        options: SPORTS.map((s) => ({ value: s, label: s })),
      };
    if (f.key === "discount_type")
      return {
        ...f,
        options: [
          { value: "Phần trăm", label: "Phần trăm (%)" },
          { value: "Cố định", label: "Số tiền cố định" },
        ],
      };
    if (f.key === "role_id")
      return {
        ...f,
        options: ROLE_OPTIONS.map((r) => ({ ...r })),
      };
    if (formModal.type === "accounts" && f.key === "username")
      return {
        ...f,
        disabled: !!formModal.data.id,
        label: formModal.data.id ? "Email đăng nhập (không thể thay đổi)" : f.label,
      };
    return f;
  });
});

const formTitles = {
  categories: "Danh Mục",
  brands: "Thương Hiệu",
  materials: "Chất Liệu",
  colors: "Màu Sắc",
  sizes: "Kích Thước",
  discounts: "Mã Khuyến Mại",
  accounts: "Tài Khoản",
};

export function openForm(type, item) {
  formModal.type = type;
  formModal.title = (item ? "Chỉnh Sửa " : "Thêm ") + (formTitles[type] || "");

  const base = {};

  (fieldDefs[type] || []).forEach((f) => {
    base[f.key] = f.type === "checkbox" ? true : "";
  });

  if (type === "accounts" && !item) base.role_id = 2;

  if (type === "sizes" && !item) {
    base.standard = "EU";
    base.sort_order = 0;
  }

  if (type === "colors" && !item) {
    base.hex = "#000000";
    base.name = getColorName(base.hex);
  }

  formModal.data = item
    ? { ...base, ...JSON.parse(JSON.stringify(item)) }
    : base;

  if (type === "colors" && !String(formModal.data.hex || "").trim()) {
    formModal.data.hex = "#000000";
  }
  if (type === "colors" && !String(formModal.data.name || "").trim()) {
    formModal.data.name = getColorName(formModal.data.hex);
  }

  Object.assign(formModal, {
    touched: {},
    submitted: false,
    saving: false,
    serverErrors: {},
    error: "",
    discardConfirm: false,
    initial: JSON.stringify(formModal.data),
  });

  formModal.open = true;
}

export async function saveForm() {
  if(formModal.saving) return;
  const type = formModal.type;
  const data = formModal.data;
  formModal.submitted=true;formModal.error='';formModal.serverErrors={};
  if(Object.keys(formValidation.value).length) return;
  const requiredFields = (fieldDefs[type] || []).filter((field) => field.required);
  for (const field of requiredFields) {
    if (type === "accounts" && data.id && field.key === "username") continue;
    const value = data[field.key];
    if (value === null || value === undefined || String(value).trim() === "") {
      notify("Vui lòng nhập " + field.label.replace(/\s*\*$/, ""), "error");
      return;
    }
  }
  if (type === "accounts") {
    const email = String(data.username || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      notify("Vui lòng nhập địa chỉ email hợp lệ.", "error");
      return;
    }
    if (!data.id && !(data.password && String(data.password).trim())) {
      notify("Vui lòng nhập mật khẩu cho tài khoản mới", "error");
      return;
    }
    if (data.password && String(data.password).length < 6) {
      notify("Mật khẩu phải có ít nhất 6 ký tự.", "error");
      return;
    }
  }
  if (type === "discounts") {
    if (!(Number(data.value) > 0)) {
      notify("Giá trị khuyến mại phải lớn hơn 0.", "error");
      return;
    }
  }
  const isEdit = !!data.id;
  const payload = { ...data };
  if(['categories','brands','materials','colors'].includes(type)) payload.name=normalizeCatalogName(data.name);
  if (type === "colors") {
    payload.hex = String(data.hex || "").trim().toUpperCase();
    delete payload.sort_order;
  }
  if(type==='sizes') { payload.name=String(Number(String(data.name).trim().replace(',','.')));payload.standard=String(data.standard).toUpperCase();delete payload.sort_order; }
  if (type === "accounts" && isEdit) {
    delete payload.username;
    delete payload.email;
  }
  formModal.saving=true;
  try {
  const res = isEdit
    ? await apiWrite("/" + type + "/" + data.id, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
    : await apiWrite("/" + type, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
  if (!res.ok) {
    const message=res.data?.message || 'Chưa lưu được dữ liệu. Vui lòng thử lại.';
    if((['categories','brands','materials','colors','sizes'].includes(type) && res.status===409) || res.data?.code==='INVALID_CATALOG_NAME' || (type==='sizes' && res.status===400)) formModal.serverErrors.name=message;
    else formModal.error=message;
    return;
  }
  formModal.open = false;
  notify(
    isEdit ? "Đã cập nhật thành công" : "Đã thêm mới thành công",
    "success",
  );
  fetchAllData();
  } finally { formModal.saving=false; }
}
