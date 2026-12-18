// In hóa đơn.
import { notify, formatProductCode, formatPrice, formatDate } from './core';
import { getTrackingCode, getOrderChannel } from './paymentStore';


/* ---- Xuất / In hóa đơn ---- */
function escHtml(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
export const SHOP_INFO = {
  name: "SHOEGROUP",
  tagline: "Cửa hàng giày",
};
export function printInvoice(o) {
  if (!o) {
    notify("Không có dữ liệu đơn hàng để in", "error");
    return;
  }
  const products = o.products || [];
  let subtotal = 0;
  const rows = products
    .map((p) => {
      const qty = Number(p.quantity) || 0;
      const price = Number(p.price) || 0;
      const line = qty * price;
      subtotal += line;
      const productCode = formatProductCode(p.product_id ?? p.ProductID);
      const sku = p.sku || p.SKUSnapshot;
      const references = [productCode && "Mã SP: " + productCode, sku && "SKU: " + sku].filter(Boolean);
      const sub =
        p.color || p.size
          ? "<div class='muted'>" +
            escHtml(p.color) +
            (p.size ? " · Cỡ " + escHtml(p.size) : "") +
            "</div>"
          : "";
      return (
        "<tr>" +
        "<td>" +
        escHtml(p.name) +
        (references.length ? "<div class='muted'>" + escHtml(references.join(" · ")) + "</div>" : "") +
        sub +
        "</td>" +
        "<td class='c'>" +
        qty +
        "</td>" +
        "<td class='r'>" +
        formatPrice(price) +
        "</td>" +
        "<td class='r'>" +
        formatPrice(line) +
        "</td>" +
        "</tr>"
      );
    })
    .join("");
  const grand = Number(o.total) || 0;
  subtotal = Number(o.subtotal ?? subtotal) || 0;
  const shipping = Number(o.shipping_fee ?? o.shippingFee ?? o.ShippingFee) || 0;
  const calculatedDiscount = Math.max(0, subtotal + shipping - grand);
  const discount = Math.max(0, Number(o.discount ?? o.discount_amount ?? o.DiscountAmount ?? calculatedDiscount) || 0);
  const code = getTrackingCode(o);
  const channel = getOrderChannel(o);
  const invoiceDate = channel === "Offline" ? o.payment_confirmed_at || o.received_confirmed_at : o.date;
  const invoiceDateLine = channel === "Online" || invoiceDate
    ? "<b>" + (channel === "Offline" ? "Hoàn tất lúc" : "Ngày:") + "</b> " + escHtml(formatDate(invoiceDate)) + "<br>"
    : "";
  const customerAddress = String(o.customer_address || "").trim();
  const addressLine = channel === "Online" && customerAddress
    ? "<br><b>Địa chỉ nhận hàng:</b> " + escHtml(customerAddress)
    : "";
  const style =
    "<style>" +
    "*{box-sizing:border-box;font-family:Arial,Helvetica,sans-serif;} " +
    "body{margin:0;padding:18px;color:#26323d;background:#f3f5f7;font-variant-numeric:tabular-nums;} " +
    ".inv{max-width:500px;margin:0 auto;padding:20px;background:white;border:1px solid #d7dce4;border-top:2px solid #53578a;} " +
    ".top{text-align:center;} " +
    ".brand{font-size:17px;font-weight:800;letter-spacing:.05em;} " +
    ".muted{color:#566371;font-size:11px;} " +
    "h1{font-size:22px;text-align:center;margin:7px 0 4px;} " +
    ".meta{border-block:1px solid #d7dce4;padding-block:9px;font-size:13px;line-height:1.6;margin:12px 0 0;overflow-wrap:anywhere;} " +
    "table{width:100%;border-collapse:collapse;margin-top:5px;font-size:13px;} " +
    "th,td{border-bottom:1px solid #d7dce4;padding:6px 4px;vertical-align:top;} " +
    "th{color:#566371;font-size:11px;text-align:left;} " +
    ".c{text-align:center;} .r{text-align:right;} " +
    "table .r{white-space:nowrap;} " +
    ".sum{margin-top:8px;font-size:13px;} " +
    ".sum td{border:none;padding:4px 0;} " +
    ".sum .grand{font-weight:750;font-size:17px;border-top:1px dashed #b8c1ce;} " +
    "@page{margin:12mm;} @media print{body{padding:0;background:#fff;}.inv{border:0;padding:0;}.noprint{display:none;}tr,.sum{break-inside:avoid;}} " +
    ".noprint{text-align:center;margin-top:14px;} " +
    ".btn{background:#53578a;color:#fff;border:none;padding:9px 18px;border-radius:6px;cursor:pointer;font-size:13px;} " +
    "</style>";
  const html =
    "<!doctype html><html lang='vi'><head><meta charset='utf-8'><title>Hóa đơn " +
    escHtml(code) +
    "</title>" +
    style +
    "</head><body><div class='inv'>" +
    "<div class='top'><div><div class='brand'>" +
    escHtml(SHOP_INFO.name) +
    "</div><div class='muted'>" +
    escHtml(SHOP_INFO.tagline) +
    "</div></div></div>" +
    "<h1>Hóa đơn bán hàng</h1>" +
    "<div class='muted' style='text-align:center'>#" +
    escHtml(code) +
    "</div>" +
    "<div class='meta'><div><b>Khách hàng:</b> " +
    escHtml(o.customer_name || "Khách lẻ") +
    "<br><b>SĐT:</b> " +
    escHtml(o.customer_phone || "—") +
    addressLine +
    "</div><div>" +
    invoiceDateLine +
    "<b>Thanh toán:</b> " +
    escHtml(o.payment_method || "—") +
    "<br><b>Nhân viên:</b> " + escHtml(o.handled_by || '—') +
    "</div></div>" +
    "<table><thead><tr><th>Sản phẩm</th><th class='c'>SL</th><th class='r'>Đơn giá</th><th class='r'>Thành tiền</th></tr></thead><tbody>" +
    (rows ||
      "<tr><td colspan='4' class='c muted'>Không có sản phẩm</td></tr>") +
    "</tbody></table>" +
    "<table class='sum'><tbody>" +
    "<tr><td>Tổng tiền hàng</td><td class='r'>" +
    formatPrice(subtotal) +
    "</td></tr>" +
    (discount > 0 ? "<tr><td>Giảm giá</td><td class='r'>−" + formatPrice(discount) + "</td></tr>" : "") +
    (channel === "Online" || shipping > 0 ? "<tr><td>Phí giao hàng</td><td class='r'>" + formatPrice(shipping) + "</td></tr>" : "") +
    "<tr class='grand'><td>Tổng thanh toán</td><td class='r'>" +
    formatPrice(grand) +
    "</td></tr>" +
    (o.cash_given==null?"":"<tr><td>Tiền khách đưa</td><td class='r'>"+formatPrice(o.cash_given)+"</td></tr><tr><td>Trả lại khách</td><td class='r'>"+formatPrice(Number(o.cash_given)-grand)+"</td></tr>") +
    "</tbody></table>" +
    "<div class='noprint'><button class='btn' onclick='window.print()'>In / Lưu PDF</button></div>" +
    "</div></body></html>";
  const win = window.open("", "_blank", "width=560,height=720");
  if (!win) {
    notify(
      "Trình duyệt đang chặn cửa sổ in. Vui lòng cho phép popup.",
      "error",
    );
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => {
    try {
      win.print();
    } catch (e) {}
  }, 500);
  notify("Đã mở hóa đơn " + code, "success");
}
