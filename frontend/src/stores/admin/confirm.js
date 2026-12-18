// Xác nhận thay đổi trạng thái và khôi phục.
import { confirmModal, apiWrite, notify, db } from './core';
import { fetchAllData } from './data';
import { saveProduct } from './productStore';


export function deleteItem(type, id, name) {
  confirmModal.type = type;
  confirmModal.id = id;
  confirmModal.mode = "deactivate";
  confirmModal.danger = false;
  confirmModal.payload = null;
  confirmModal.confirmLabel = "Chuyển trạng thái";
  confirmModal.title = "Ngừng hoạt động bản ghi?";
  confirmModal.message =
    'Chuyển "' + (name || "#" + id) +
    '" sang trạng thái Ngừng hoạt động? Dữ liệu vẫn được giữ lại và có thể khôi phục sau.';
  confirmModal.open = true;
}

export function toggleAccountLock(account) {
  confirmModal.type = "accounts";
  confirmModal.id = account.id;
  confirmModal.payload = { active: account.active === false };
  if (account.active !== false) {
    confirmModal.mode = "account-lock";
    confirmModal.danger = false;
    confirmModal.confirmLabel = "Khóa tài khoản";
    confirmModal.title = "Khóa tài khoản?";
    confirmModal.message =
      'Khóa "' + (account.name || account.username || "#" + account.id) +
      '"? Tài khoản sẽ không thể đăng nhập cho đến khi được mở khóa.';
  } else {
    confirmModal.mode = "account-unlock";
    confirmModal.danger = false;
    confirmModal.confirmLabel = "Mở khóa tài khoản";
    confirmModal.title = "Mở khóa tài khoản?";
    confirmModal.message =
      'Mở khóa "' + (account.name || account.username || "#" + account.id) +
      '"? Tài khoản sẽ có thể đăng nhập lại.';
  }
  confirmModal.open = true;
}

export function isProductSoftDeleted(p) {
  return !!(p && p.active === false);
}

export async function restoreItem(type, item) {
  confirmModal.type = type;
  confirmModal.id = item.id;
  confirmModal.mode = "restore";
  confirmModal.danger = false;
  confirmModal.confirmLabel = "Khôi phục";
  confirmModal.title = "Khôi phục bản ghi?";
  confirmModal.message =
    'Khôi phục "' +
    (item.name || item.code || "#" + item.id) +
    '" về trạng thái đang hoạt động?';
  confirmModal.payload = JSON.parse(JSON.stringify(item));
  confirmModal.open = true;
}

export async function doRestoreItem(type, item) {
  if (type === "products") {
    const res = await apiWrite("/products/" + item.id + "/restore", {
      method: "PUT",
    });
    if (!res.ok) {
      notify("Bật hoạt động sản phẩm thất bại", "error");
      return;
    }
    notify("Đã bật hoạt động sản phẩm", "success");
    fetchAllData();
    return;
  }

  const data = { ...item, active: true };
  const res = await apiWrite("/" + type + "/" + item.id, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

  if (!res.ok) {
    notify("Khôi phục thất bại", "error");
    return;
  }
  notify("Đã khôi phục thành công", "success");
  fetchAllData();
}

export function deleteProduct(p) {
  confirmModal.type = "products";
  confirmModal.id = p.id;
  confirmModal.mode = "deactivate";
  confirmModal.danger = false;
  confirmModal.payload = null;
  confirmModal.confirmLabel = "Ngừng hoạt động";
  confirmModal.title = "Ngừng hoạt động sản phẩm?";
  confirmModal.message =
    'Chuyển sản phẩm "' + (p.name || "#" + p.id) +
    '" sang trạng thái Ngừng hoạt động? Dữ liệu sản phẩm, biến thể và lịch sử đơn hàng sẽ được giữ nguyên.';
  confirmModal.open = true;
}
export function toggleProductStatus(p,event) {
  if(event) event.target.checked=p.active;
  if(!p.active) {
    restoreItem('products',p);
    confirmModal.title='Bật hoạt động sản phẩm'; confirmModal.confirmLabel='Bật hoạt động';
    confirmModal.message='Bật sản phẩm này? Các biến thể sẽ giữ trạng thái hiện tại để bạn chọn bật riêng.';
  } else {
    Object.assign(confirmModal,{open:true,type:'products',id:p.id,mode:'product-status',danger:false,confirmLabel:'Ngừng hoạt động',title:'Ngừng hoạt động '+p.name,message:'Bạn có muốn ngừng hoạt động toàn bộ biến thể của sản phẩm này không?'});
  }
}
export async function executeConfirm() {
  if(confirmModal.mode==='save-product') { confirmModal.open=false; await saveProduct(); return; }
  if (confirmModal.mode === "restore") {
    const item = confirmModal.payload || { id: confirmModal.id };
    const type = confirmModal.type;
    confirmModal.open = false;
    confirmModal.payload = null;
    await doRestoreItem(type, item);
    return;
  }
  if (confirmModal.mode === "account-lock" || confirmModal.mode === "account-unlock") {
    const mode = confirmModal.mode;
    const res = await apiWrite("/accounts/" + confirmModal.id, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(confirmModal.payload),
    });
    if (!res.ok) {
      notify(res.data?.message || "Không thể cập nhật trạng thái tài khoản.", "error");
      return;
    }
    confirmModal.open = false;
    confirmModal.payload = null;
    notify(mode === "account-lock" ? "Đã khóa tài khoản" : "Đã mở khóa tài khoản", "success");
    fetchAllData();
    return;
  }
  const type = confirmModal.type;
  const id = confirmModal.id;
  const currentList = db[type] || [];
  const currentItem = currentList.find((item) => String(item.id) === String(id));
  if (!currentItem && type !== "variantDiscounts") {
    notify("Không tìm thấy dữ liệu cần cập nhật. Vui lòng tải lại trang.", "error");
    return;
  }
  const payload = ["variantDiscounts","discounts","products"].includes(type)
    ? { active: false }
    : { ...currentItem, active: false };
  const res = await apiWrite("/" + type + "/" + id + (type==='products'?'/status':''), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    notify(
      res.data?.message ||
        ("Không thể cập nhật trạng thái (máy chủ " +
          (res.status || "không phản hồi") +
          "). Kiểm tra API /" + type + "."),
      "error",
    );
    return;
  }
  confirmModal.open = false;
  confirmModal.payload = null;
  notify("Đã chuyển sang trạng thái Ngừng hoạt động. Dữ liệu vẫn được giữ lại.", "success");
  fetchAllData();
}
