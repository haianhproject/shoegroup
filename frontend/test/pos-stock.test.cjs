// Mục đích: Kiểm thử frontend POS giữ/hoàn tồn, phiên bản giỏ và trường hợp hết hàng.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const vue = require('vue');
const { transformSync } = require('esbuild');
const { parse } = require('@vue/compiler-sfc');
const orderCodes = { exports: {} };
vm.runInNewContext(transformSync(fs.readFileSync(path.resolve(__dirname, '../src/services/orderCode.js'), 'utf8'), { format: 'cjs' }).code, {
  module: orderCodes, exports: orderCodes.exports,
});
const orderQueue = { exports: {} };
vm.runInNewContext(transformSync(fs.readFileSync(path.resolve(__dirname, '../src/services/orderQueue.js'), 'utf8'), { format: 'cjs' }).code, {
  module: orderQueue, exports: orderQueue.exports,
});

function store(fetch, sessionStorage = {getItem(){return null},setItem(){}}, globals = {}) {
  const module = { exports: {} };
  const mocks = {
    vue,
    '@/services/checkoutAttempt': { getCheckoutAttempt: () => ({ key: 'pos-test-key' }), clearCheckoutAttempt() {} },
    '@/services/revenue': { recognizedOrderRevenue: () => 0 },
    '@/services/posCustomer': { validatePosCustomer: () => ({ ok: true, name: 'Khách thử', phone: '0901234567' }) },
    '@/services/orderCode': orderCodes.exports,
    '@/services/orderQueue': orderQueue.exports,
    '@/stores/authStore': { currentUser: vue.ref({ id: 1, name: 'Quầy' }), logout() {} },
    '@/services/apiClient': { API_BASE_URL: '/api', getToken: () => 'test' },
    '@/stores/orderStore': { normalizeStatusText: value => String(value || '') },
  };
  vm.runInNewContext(require('./adminFixture.cjs'), {
    module, exports: module.exports, require: name => { if (!(name in mocks)) throw Error(name); return mocks[name]; },
    console, fetch, AbortController, sessionStorage, crypto: require('node:crypto').webcrypto, setTimeout() {}, clearTimeout() {}, ...globals,
  });
  const state = module.exports;
  state.db.products = [{ id: 1, name: 'Giày', price: 300000, active: true }];
  state.db.inventory = [{ id: 11, product_id: 1, product_name: 'Giày', color: 'Đen', size: '40', stock: 3, version: 0 }];
  return state;
}
const json = (body, status = 200) => ({ ok: status === 200, status, headers: { get: () => 'application/json' }, json: async () => body });
const snapshot = (quantity = 0, revision = 0) => ({ success: true, revision, items: quantity ? [{
  variant_id: 11, product_id: 1, quantity, name: 'Giày', color: 'Đen', size: '40', base_price: 300000,
  stock: 3 - quantity, version: revision,
}] : [], stockUpdates: [{ id: 11, stock: 3 - quantity, version: revision }] });

const emptyPos = () => ({...snapshot(), cart_id:null, carts:[]});

test('one hundred blank tabs and resets never write to the API, the last blank stays open', async () => {
  const calls=[];
  const state=store(async (url,opts)=>{calls.push([url,opts?.method]);return json(emptyPos());});
  await state.loadPosCart();
  const original=state.posCartId.value;
  for(let n=0;n<100;n++) {
    await state.addPendingPosCart();
    assert.equal(state.posPendingCarts.value.map(tab=>tab.code).join(','),'1,2');
    await state.resetPosOrder();
    assert.equal(await state.closePendingPosCart(state.posCartId.value),true);
  }
  assert.equal(state.posCartId.value,original);
  assert.equal(await state.closePendingPosCart(original),false);
  assert.equal(calls.length,1);
  assert.equal(calls[0][0],'/api/pos/cart');
});

test('first item promotes only its draft, keeps the customer, and a refresh leaves other drafts alone', async () => {
  const storage=new Map();
  const ss={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
  let saved, writes=0;
  const fetch=async (url,opts)=>{
    if(opts?.method==='PUT'){
      writes++;
      assert.match(url,/^\/api\/pos\/cart\/drafts\/[a-f0-9-]{36}\/items\/11$/);
      assert.deepEqual(JSON.parse(opts.body),{cart_id:null,revision:0,quantity:1});
      saved={...snapshot(1,1),cart_id:71,carts:[{id:71,code:'CQ0071',item_count:1,revision:1,draft_key:url.split('/')[5]}]};
    }
    return json(saved ?? emptyPos());
  };
  const s=store(fetch,ss);
  await s.loadPosCart();
  const first=s.posCartId.value;
  s.activePosOrder.value.customer_name='Khách A';
  await s.addPendingPosCart();
  Object.assign(s.activePosOrder.value,{customer_name:'Khách B',cash_given:500000});
  await s.addToCart(s.posVariants.value[0],1);
  assert.equal(writes,1);
  assert.equal(s.posCartId.value,71);
  assert.equal(s.posPendingCarts.value.map(t=>t.code).join(','),'1,CQ0071');
  assert.equal(s.activePosOrder.value.customer_name,'Khách B');
  assert.equal(s.activePosOrder.value.cash_given,500000);
  await s.switchPosCart(first);
  await s.loadPosCart();
  assert.equal(s.activePosOrder.value.customer_name,'Khách A');
  assert.equal(s.activePosOrder.value.cart.length,0);
  const reload=store(fetch,ss);
  await reload.loadPosCart();
  assert.equal(reload.posCartId.value,first);
  assert.equal(reload.activePosOrder.value.customer_name,'Khách A');
  await reload.closePendingPosCart(first);
  assert.equal(reload.activePosOrder.value.customer_name,'Khách B');
  assert.equal(reload.activePosOrder.value.cart.length,1);
  assert.equal(reload.activePosOrder.value.cash_given,500000);
});

test('lost first reservation response recovers its own cart instead of the oldest invoice',async()=>{
  const older={id:42,revision:1,item_count:1};
  let created, writes=0;
  const s=store(async(url,opts)=>{
    if(url==='/api/inventory')return json([]);
    if(opts?.method==='PUT'){
      writes++;
      created={id:43,revision:1,item_count:1,draft_key:url.split('/')[5]};
      throw Error('response lost');
    }
    const id=url.endsWith('cart_id=43') ? 43 : 42;
    return json({...snapshot(id===43 ? 2 : 1,1),cart_id:id,carts:created?[older,created]:[older]});
  });
  await s.loadPosCart();await s.addPendingPosCart();
  s.activePosOrder.value.customer_name='Khách B';
  await s.addToCart(s.posVariants.value[0],2);
  assert.equal(writes,1);
  assert.equal(s.posCartId.value,43);
  assert.equal(s.posPendingCarts.value.length,2);
  assert.equal(s.activePosOrder.value.customer_name,'Khách B');
  assert.equal(s.activePosOrder.value.cart[0].quantity,2);
});

test('closing the last reserved cart restores stock and returns to an unsaved tab',async()=>{
  const s=store(async(url,opts)=>opts?.method==='DELETE'?
    json({...emptyPos(),stockUpdates:[{id:11,stock:3,version:2}]}):
    json({...snapshot(1,1),cart_id:7,carts:[{id:7,item_count:1,revision:1}]}));
  await s.loadPosCart();
  s.activePosOrder.value.customer_name='Khách A';
  await s.closePendingPosCart(7);
  assert.equal(s.posPendingCarts.value.length,1);
  assert.equal(s.posPendingCarts.value[0].local,true);
  assert.equal(s.activePosOrder.value.customer_name,'');
  assert.equal(s.activePosOrder.value.cart.length,0);
  assert.equal(s.db.inventory[0].stock,3);
});

test('POS combines size/color/search, preserves size standards, and moves sold-out variants last', () => {
  const state = store(async () => json([]));
  state.db.inventory = [
    { id: 11, product_id: 1, product_name: 'Giày', color: 'Đen', standard: 'EU', size: '40', sku: 'EU40-DEN', stock: 0 },
    { id: 12, product_id: 1, product_name: 'Giày', color: 'Trắng', standard: 'EU', size: '40', sku: 'EU40-TRANG', stock: 3 },
    { id: 13, product_id: 1, product_name: 'Giày', color: 'Đen', standard: 'US', size: '40', sku: 'US40-DEN', stock: 1 },
    { id: 14, product_id: 1, product_name: 'Giày', color: 'Đen', standard: 'EU', size: '40', sku: 'EU40-DEN2', stock: 2 },
    { id: 15, product_id: 1, color: 'Đỏ', size: '50', active: false, stock: 10 },
  ];
  assert.equal(state.posVariants.value.map(v => v.id).join(','), '12,13,14,11');
  assert.equal(state.posSizeOptions.value.map(v => v.value).join(','), 'EU|40,US|40');
  state.posColorFilter.value = 'Đen'; state.posSizeFilter.value = 'EU|40';
  assert.equal(state.posVariants.value.map(v => v.id).join(','), '14,11');
  state.posSearch.value = 'den2';
  assert.equal(state.posVariants.value[0].id, 14);
  assert.equal(state.posColorOptions.value.length, 2);
  state.db.inventory.find(v => v.id === 14).stock = 0;
  state.posSearch.value = '';
  assert.equal(state.posVariants.value.every(v => v.stock === 0), true);
});

test('POS groups a model without merging variant prices, stocks or size standards', () => {
  const state = store(async () => json([]));
  state.db.inventory = [
    { id: 11, product_id: 1, color: 'Đỏ', standard: 'EU', size: '40', stock: 0 },
    { id: 12, product_id: 1, color: 'Đỏ', standard: 'US', size: '40', stock: 2, price: 550000 },
    { id: 13, product_id: 1, color: 'Đen', standard: 'EU', size: '41', stock: 4, price: 400000 },
  ];
  state.db.products.push({ id: 2, name: 'Giày chưa có cỡ', active: true });
  const groups = () => state.groupPosProducts(state.posVariants.value, { 1: 12 });
  assert.equal(groups().length, 2);
  assert.equal(groups()[1].variant.no_variant, true);
  assert.equal(groups()[0].choices.length, 2);
  assert.equal(groups()[0].sizes.map(v => v.id).join(','), '11,12');
  assert.equal(groups()[0].variant.price, 550000);
  assert.equal(groups()[0].variant.stock, 2);
  state.db.inventory[1].stock = 0;
  assert.equal(groups()[0].variant.id, 12);
  assert.equal(groups()[0].variant.stock, 0);
  state.posColorFilter.value = 'Đen';
  assert.equal(groups()[0].variant.id, 13);
  assert.equal(groups()[0].sizes.length, 1);
  assert.equal(groups()[0].variant.price, 400000);
});

test('POS search matches product code and accent-free terms on the same variant only', () => {
  const state = store(async () => json([]));
  state.db.inventory.push({ id: 12, product_id: 1, color: 'Đỏ', size: '41', stock: 2 });
  state.posSearch.value = 'giay   do 40';
  assert.equal(state.posVariants.value.length, 0);
  state.posSearch.value = 'sp0001 do 41';
  assert.equal(state.posVariants.value[0].id, 12);
  state.db.products[0].code = 'SG-RETRO';
  state.posSearch.value = 'sg-retro den';
  assert.equal(state.posVariants.value[0].id, 11);
});

test('POS waits for server reservation and blocks a double add; available stock is not subtracted twice', async () => {
  let complete, writes = 0;
  const state = store(async (url, options) => {
    if (options?.method === 'PUT') { writes++; return new Promise(resolve => { complete = resolve; }); }
    return json(snapshot());
  });
  await state.loadPosCart();
  const variant = state.posVariants.value[0];
  const pending = state.addToCart(variant, 2);
  await state.addToCart(variant, 2);
  assert.equal(writes, 1);
  assert.equal(state.activePosOrder.value.cart.length, 0);
  assert.equal(state.posCartBusy.value, true);
  complete(json(snapshot(2, 1)));
  await pending;
  assert.equal(state.activePosOrder.value.cart[0].quantity, 2);
  assert.equal(state.posVariants.value[0].stock, 1);
  assert.equal(state.posCartItemMax(state.activePosOrder.value.cart[0]), 3);
});

test('POS rejects invalid adds and caps cart edits at held quantity plus available stock', async () => {
  let write;
  const state = store(async (url, options) => {
    if (options?.method === 'PUT') { write = JSON.parse(options.body); return json(snapshot(write.quantity, 2)); }
    return json(snapshot(2, 1));
  });
  await state.loadPosCart();
  for (const quantity of [0, -1, 1.5, NaN, 2]) await state.addToCart(state.posVariants.value[0], quantity);
  assert.equal(write, undefined);
  await state.validateCartItemQty(state.activePosOrder.value.cart[0], 99);
  assert.equal(write.quantity, 3);
  assert.equal(state.activePosOrder.value.cart[0].quantity, 3);
  assert.equal(state.posVariants.value[0].stock, 0);
});

test('lost mutation response reloads the committed cart instead of reverting or reserving twice', async () => {
  let writes = 0, reads = 0;
  const state = store(async (url, options) => {
    if (options?.method === 'PUT') { writes++; throw Error('response lost'); }
    if (url === '/api/inventory') return json([{ id: 11, stock: 1, version: 1 }]);
    return json(++reads === 1 ? snapshot() : snapshot(2, 1));
  });
  await state.loadPosCart();
  assert.equal(await state.addToCart(state.posVariants.value[0], 2), false);
  assert.equal(writes, 1);
  assert.equal(state.activePosOrder.value.cart[0].quantity, 2);
  assert.equal(state.posVariants.value[0].stock, 1);
});

test('failed reset keeps held cart; successful reset restores stock and clears customer form', async () => {
  let reject = true;
  const state = store(async (url, options) => {
    if (options?.method === 'DELETE') return reject ? json({ message: 'conflict' }, 409) : json(snapshot(0, 2));
    if (url === '/api/inventory') return json([{ id: 11, stock: 1, version: 1 }]);
    return json(snapshot(2, 1));
  });
  await state.loadPosCart();
  state.activePosOrder.value.customer_name = 'Khách thử';
  await state.resetPosOrder();
  assert.equal(state.activePosOrder.value.cart[0].quantity, 2);
  assert.equal(state.activePosOrder.value.customer_name, 'Khách thử');
  reject = false;
  await state.resetPosOrder();
  assert.equal(state.activePosOrder.value.cart.length, 0);
  assert.equal(state.activePosOrder.value.customer_name, '');
  assert.equal(state.posVariants.value[0].stock, 3);
});

test('POS checkout sends the reservation revision and never deducts local stock again', async () => {
  let payload, completed = false, printedInvoice;
  const createdAt = '2026-12-09T14:59:59.900';
  const paymentConfirmedAt = '2026-12-09T15:00:00.003';
  const state = store(async (url, options) => {
    if (url === '/api/orders') {
      payload = JSON.parse(options.body);
      completed = true;
      return json({ orderId: 88, totalAmount: 600000, createdAt, paymentConfirmedAt, customerProfilePhone: '0901234567' });
    }
    return json(completed ? { success: true, revision: 2, items: [] } : snapshot(2, 1));
  }, undefined, { window: { open: () => ({
    document: { open() {}, write(html) { printedInvoice = html; }, close() {} },
    focus() {},
  }) } });
  await state.loadPosCart();
  state.db.customers = [{ id: 2, name: 'Khách thử', phone: '' }];
  state.setPosCustomerType('Có tài khoản');
  state.pickPosCustomer(state.db.customers[0]);
  state.activePosOrder.value.customer_phone = '0901234567';
  state.activePosOrder.value.created_at = '2026-12-09T13:00:00';
  state.activePosOrder.value.cash_given = 700000;
  await state.checkoutPos();
  assert.equal(payload,undefined);assert.equal(state.posConfirmModal.open,true);
  await state.confirmPosCheckout();
  assert.equal(payload.pos_cart_revision, 1);
  assert.equal(payload.user_id, 2);
  assert.equal(state.db.customers[0].phone, '0901234567');
  assert.equal(payload.products[0].quantity, 2);
  assert.equal(state.db.inventory[0].stock, 1);
  assert.equal(state.activePosOrder.value.cart.length, 0);
  assert.equal(state.posInvoiceModal.orderId, 88);
  assert.equal(state.posInvoiceModal.change,100000);
  assert.equal(state.posInvoiceModal.completed_at, paymentConfirmedAt);
  assert.equal(state.db.orders[0].date, createdAt);
  assert.equal(state.db.orders[0].payment_confirmed_at, paymentConfirmedAt);
  state.closePosInvoice();
  state.openLastPosInvoice();
  assert.equal(state.posInvoiceModal.completed_at, paymentConfirmedAt);
  state.printPosInvoice();
  assert.ok(printedInvoice.includes('Hoàn tất lúc</b> ' + state.formatDate(paymentConfirmedAt)));
  assert.ok(!printedInvoice.includes(state.formatDate(createdAt)));
});

test('POS saves a missing account phone without checking out, and keeps guests unlinked', async () => {
  const calls = [];
  const state = store(async (url, options) => {
    calls.push({ url, method: options.method, ...JSON.parse(options.body) });
    return json({ success: true, phone: '0901234567' });
  });
  state.db.customers = [
    { id: '2', name: 'Khách thử', phone: '' },
    { id: 'walkin:0901111111', name: 'Khách thử', phone: '0901111111', is_walkin: true },
  ];
  state.setPosCustomerType('Có tài khoản');
  state.posCustomerSearch.value = 'Khách thử';
  assert.equal(state.posCustomerResults.value.length, 1);
  state.pickPosCustomer(state.posCustomerResults.value[0]);
  state.activePosOrder.value.customer_phone = '0901234567';

  const saving = state.savePosCustomerPhone();
  assert.equal(state.posCustomerSaving.value, true);
  assert.equal(await state.savePosCustomerPhone(), false);
  assert.equal(await saving, true);
  assert.deepEqual(calls, [{ url: '/api/pos/customers/2/phone', method: 'PUT', phone: '0901234567' }]);
  assert.equal(state.selectedPosCustomer.value.phone, '0901234567');
  assert.equal(state.posCustomerSaving.value, false);

  state.setPosCustomerType('Khách lẻ');
  assert.equal(state.activePosOrder.value.customer_id, null);
  assert.equal(state.activePosOrder.value.customer_phone, '');
  assert.equal(state.selectedPosCustomer.value, null);
  assert.equal(await state.savePosCustomerPhone(), false);
});

test('legacy POS checkout reads a recorded payment time when the response only contains the order date', async () => {
  const createdAt = '2026-12-09T14:59:59.900';
  const paymentConfirmedAt = '2026-12-09T15:00:00.003';
  const state = store(async (url, options) => {
    if (url !== '/api/orders') return json(snapshot(1, 1));
    if (options?.method === 'POST') return json({ orderId: 90, totalAmount: 300000, createdAt });
    return json([{ id: 90, created_at: createdAt, payment_confirmed_at: paymentConfirmedAt }]);
  });
  await state.loadPosCart();
  await state.checkoutPos();
  await state.confirmPosCheckout();
  await state.refreshOrders();
  assert.equal(state.posInvoiceCompletedAt.value, paymentConfirmedAt);
});

test('one transfer confirmation saves one order and opens its invoice without a QR request', async () => {
  const requests = [];
  let finishOrder;
  const recordedAt = '2026-12-14T18:12:00';
  const state = store((url, options) => {
    requests.push(url);
    if (url !== '/api/orders') return json(snapshot(requests.length === 1 ? 1 : 0, 1));
    assert.equal(options.method, 'POST');
    assert.equal(options.headers['Idempotency-Key'], 'pos-test-key');
    const order = JSON.parse(options.body);
    assert.equal(order.payment_method, 'Chuyển khoản');
    assert.equal(order.cash_given, null);
    return new Promise(resolve => { finishOrder = resolve; });
  });
  await state.loadPosCart();
  state.activePosOrder.value.payment_method = 'Chuyển khoản';
  state.checkoutPos();
  assert.equal(state.posConfirmModal.open, true);
  assert.equal(state.posInvoiceModal.open, false);

  const saving = state.confirmPosCheckout();
  assert.equal(await state.confirmPosCheckout(), false);
  assert.equal(state.posInvoiceModal.open, false);
  finishOrder(json({
    orderId: 91, orderCode: 'SGVN2612140091M2', totalAmount: 275000,
    subtotalAmount: 300000, discountAmount: 25000, paymentConfirmedAt: recordedAt,
  }));
  assert.equal(await saving, true);
  assert.equal(state.posInvoiceModal.open, true);
  assert.equal(state.posInvoiceModal.payment_method, 'Chuyển khoản');
  assert.equal(state.posInvoiceModal.discount, 25000);
  assert.equal(state.posInvoiceModal.total, 275000);
  assert.equal(state.posInvoiceModal.completed_at, recordedAt);
  assert.deepEqual(requests, ['/api/pos/cart', '/api/orders', '/api/pos/cart']);
});

test('older stock events cannot overwrite a newer reservation response', () => {
  const state = store(() => {});
  state.applyPosStockUpdates([{ id: 11, stock: 0, version: 4 }]);
  state.applyPosStockUpdates([{ id: 11, stock: 2, version: 3 }]);
  assert.equal(state.posVariants.value[0].stock, 0);
});

test('POS rejects insufficient or invalid cash and confirmation cancel does not create an order',async()=>{
  let writes=0;
  const state=store(async(url,options)=>{if(options?.method==='POST') writes++;return json(snapshot(2,1));});
  await state.loadPosCart();
  for(const cash of ['',null,-1,599999,Infinity,700000.5]) {
    state.activePosOrder.value.cash_given=cash;await state.checkoutPos();assert.equal(state.posConfirmModal.open,false);
  }
  state.activePosOrder.value.cash_given=700000;await state.checkoutPos();
  assert.equal(state.posConfirmModal.open,true);assert.equal(writes,0);
  state.posConfirmModal.open=false;await state.confirmPosCheckout();assert.equal(writes,0);
});

test('POS keeps each pending invoice customer and cash draft through switching and reload',async()=>{
  const values=new Map(),ss={getItem:k=>values.get(k) || null,setItem:(k,v)=>values.set(k,v)};
  let first=true;
  const fetch=async url=>json({...snapshot(),cart_id:first?1:Number(new URL(url,'http://localhost').searchParams.get('cart_id') || 2),carts:[{id:1},{id:2}]});
  const state=store(fetch,ss);await state.loadPosCart();first=false;
  Object.assign(state.activePosOrder.value,{customer_name:'Khách A',cash_given:500000});await vue.nextTick();
  await state.switchPosCart(2);Object.assign(state.activePosOrder.value,{customer_name:'Khách B',cash_given:900000});await vue.nextTick();
  await state.switchPosCart(1);assert.equal(state.activePosOrder.value.customer_name,'Khách A');assert.equal(state.activePosOrder.value.cash_given,500000);
  await vue.nextTick();const reload=store(fetch,ss);await reload.loadPosCart();assert.equal(reload.activePosOrder.value.customer_name,'Khách B');assert.equal(reload.activePosOrder.value.cash_given,900000);
});

test('cash defaults to the total, follows quantities/coupons, and preserves a cashier override', async () => {
  let quantity=2, revision=1;
  const state=store(async (url, options) => {
    if(options?.method==='PUT') { quantity=JSON.parse(options.body).quantity;revision++; }
    return json(snapshot(quantity,revision));
  });
  await state.loadPosCart();
  assert.equal(state.activePosOrder.value.cash_given,600000);
  assert.equal(state.posChange.value,0);
  await state.validateCartItemQty(state.activePosOrder.value.cart[0],3);
  assert.equal(state.activePosOrder.value.cash_given,900000);
  state.db.discounts=[{id:1,code:'TEN',active:true,discount_type:'Phần trăm',value:10}];
  state.activePosOrder.value.coupon_code='TEN';
  assert.equal(state.posGrandTotal.value,810000);assert.equal(state.activePosOrder.value.cash_given,810000);
  state.activePosOrder.value.cash_given=1000000;
  await state.validateCartItemQty(state.activePosOrder.value.cart[0],2);
  assert.equal(state.activePosOrder.value.cash_given,1000000);assert.equal(state.posChange.value,460000);
  state.usePosExactCash();assert.equal(state.activePosOrder.value.cash_given,540000);
  state.clearPosCoupon();assert.equal(state.activePosOrder.value.cash_given,600000);
});

test('POS accepts a typed coupon, rejects ineligible codes and clears the discount on demand', async () => {
  let quantity = 2;
  const state = store(async (_url, options) => {
    if (options?.method === 'PUT') quantity = JSON.parse(options.body).quantity;
    return json(snapshot(quantity, 1));
  });
  state.db.discounts = [
    { id: 1, code: 'TEN', active: true, discount_type: 'Phần trăm', value: 10, min_order: 500000 },
    { id: 2, code: 'LARGE', active: true, discount_type: 'Cố định', value: 100000, min_order: 800000 },
    { id: 3, code: 'INACTIVE', active: false },
  ];
  await state.loadPosCart();
  assert.equal(state.applyPosCoupon(' ten '), '');
  assert.equal(state.activePosOrder.value.coupon_code, 'TEN');
  assert.equal(state.posGrandTotal.value, 540000);
  assert.match(state.applyPosCoupon('LARGE'), /Đơn từ/);
  assert.match(state.applyPosCoupon('INACTIVE'), /không khả dụng/);
  assert.equal(state.activePosOrder.value.coupon_code, 'TEN');
  await state.validateCartItemQty(state.activePosOrder.value.cart[0], 1);
  await state.checkoutPos();
  assert.equal(state.posConfirmModal.open, false);
  state.clearPosCoupon();
  assert.equal(state.posGrandTotal.value, 300000);
  assert.equal(state.activePosOrder.value.cash_given, 300000);
  await state.checkoutPos();
  assert.equal(state.posConfirmModal.open, true);
});

test('POS cash due is payable in whole đồng when the discounted total has a fractional part', async () => {
  let submitted;
  const state = store(async (url, options) => {
    if (url === '/api/orders') {
      submitted = JSON.parse(options.body);
      return json({ orderId: 89, totalAmount: 99000.8, paymentConfirmedAt: '2026-12-09T15:00:00' });
    }
    const cart = snapshot(1, 1);
    cart.items[0].base_price = 110000.8;
    return json(cart);
  });
  state.db.discounts = [{ id: 1, code: 'TEN', active: true, discount_type: 'Phần trăm', value: 10 }];
  await state.loadPosCart();
  assert.equal(state.applyPosCoupon('TEN'), '');
  assert.equal(state.posGrandTotal.value, 99000.8);
  assert.equal(state.activePosOrder.value.cash_given, 99001);
  await state.checkoutPos();
  assert.equal(state.posConfirmModal.open, true);
  await state.confirmPosCheckout();
  assert.equal(submitted.total, 99000.8);
  assert.equal(submitted.cash_given, 99001);
});

test('automatic and manually edited cash stay independent across invoice switches', async () => {
  const state=store(async url => {
    const id=Number(new URL(url,'http://localhost').searchParams.get('cart_id') || 10);
    return json({...snapshot(id===10?1:2,1),cart_id:id,carts:[{id:10,revision:1},{id:11,revision:1}]});
  });
  await state.loadPosCart();assert.equal(state.activePosOrder.value.cash_given,300000);
  await state.switchPosCart(11);assert.equal(state.activePosOrder.value.cash_given,600000);
  state.activePosOrder.value.cash_given=700000;
  await state.switchPosCart(10);assert.equal(state.activePosOrder.value.cash_given,300000);
  await state.switchPosCart(11);assert.equal(state.activePosOrder.value.cash_given,700000);
});

test('closing an inactive invoice uses its revision and keeps the selected customer/cash draft', async () => {
  let payload, writes=0;
  const state=store(async (url, options) => {
    if(options?.method==='DELETE') { payload=JSON.parse(options.body);writes++;return json({...snapshot(1,4),cart_id:10,carts:[{id:10,revision:4}],stockUpdates:[{id:11,stock:2,version:5}]}); }
    return json({...snapshot(1,4),cart_id:10,carts:[{id:10,revision:4},{id:11,revision:7,item_count:1}]});
  });
  await state.loadPosCart();Object.assign(state.activePosOrder.value,{customer_name:'Khách A',cash_given:500000});
  assert.equal(await state.closePendingPosCart(11),true);
  assert.equal(writes,1);assert.equal(payload.revision,7);assert.equal(payload.current_cart_id,10);
  assert.equal(state.posCartId.value,10);assert.equal(state.activePosOrder.value.customer_name,'Khách A');
  assert.equal(state.activePosOrder.value.cash_given,500000);assert.equal(state.db.inventory[0].stock,2);
  assert.equal(await state.closePendingPosCart(11),false);assert.equal(writes,1);
});

test('a lost close response reloads the remaining invoice and stock without repeating the deletion', async () => {
  let reads=0,writes=0;
  const state=store(async (url, options) => {
    if(options?.method==='DELETE') { writes++;throw Error('response lost'); }
    if(url==='/api/inventory')return json([{id:11,stock:3,version:3}]);
    reads++;
    if(reads===1)return json({...snapshot(1,2),cart_id:10,carts:[{id:10,revision:2}]});
    if(url.includes('cart_id=10'))return json({message:'Hóa đơn đã đóng'},409);
    return json({...snapshot(0,0),cart_id:11,carts:[{id:11,revision:0}]});
  });
  await state.loadPosCart();
  assert.equal(await state.closePendingPosCart(10),false);
  assert.equal(writes,1);assert.equal(state.posCartId.value,11);assert.equal(state.activePosOrder.value.cart.length,0);
  assert.equal(state.activePosOrder.value.cash_given,0);assert.equal(state.db.inventory[0].stock,3);
  assert.equal(state.posCartBusy.value,false);assert.equal(state.posCartReady.value,true);
});

test('payment list has aligned header/cell counts and customer details remain in order detail', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../src/views/admin/pages/PaymentsPage.vue'), 'utf8');
  const template = parse(source).descriptor.template.content;
  const table = template.slice(template.indexOf('<table'), template.indexOf('</table>'));
  assert.equal((table.match(/<th\s/g) || []).length, 5);
  assert.equal((table.match(/<td(?:\s|>)/g) || []).length, 5);
  assert.match(table, /<th[^>]*>Mã đơn hàng<\/th>/);
  assert.doesNotMatch(table, /<th[^>]*>\s*STT\s*</);
  assert.doesNotMatch(table, /<th[^>]*>\s*Thanh toán\s*</);
  assert.doesNotMatch(table, /ord\.customer_phone|order-customer-name/);
  assert.match(template, /<OrderDetail\b[^>]*:order="orderDetail\.order"/);
  const detail = fs.readFileSync(path.resolve(__dirname, '../src/views/admin/components/OrderDetail.vue'), 'utf8');
  const detailTemplate = parse(detail).descriptor.template.content;
  assert.match(detailTemplate, /order\.customer_name/);
  assert.match(detailTemplate, /order\.customer_phone/);
});
