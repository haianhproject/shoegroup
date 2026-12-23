// Mục đích: Kiểm thử luồng frontend, quyền truy cập, giá tiền, đơn hàng và tương thích API.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { transformSync } = require('esbuild');
const vue = require('vue');
const { parse } = require('@vue/compiler-sfc');

const root = path.resolve(__dirname, '..');
const storage = () => {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key) };
};

test('inspection rejects fractional, negative, empty and over-received quantities', () => {
  const { validateInspection } = load('src/services/afterSales.js', { './apiClient': { api: {} } });
  const line = { expected_quantity: 3, good_quantity: 1, damaged_quantity: 1 };
  assert.equal(validateInspection([line]), true);
  assert.equal(validateInspection([line], true), false);
  assert.equal(validateInspection([{ ...line, good_quantity: 2 }], true), true);
  for (const change of [{ good_quantity: 1.5 }, { damaged_quantity: -1 }, { good_quantity: 3 }, { good_quantity: 0, damaged_quantity: 0 }]) assert.equal(validateInspection([{ ...line, ...change }]), false);
});

test('remaining order value handles cancelled full refunds without double-subtracting product returns', () => {
  const {remainingOrderValue}=load('src/services/afterSales.js',{'./apiClient':{api:{}}});
  assert.equal(remainingOrderValue({total:375000,refunded_amount:375000}),0);
  assert.equal(remainingOrderValue({total:900000,return_adjustment_amount:270000,refunded_amount:270000}),630000);
  assert.equal(remainingOrderValue({total:900000,return_adjustment_amount:540000,refunded_amount:270000,pending_refund_amount:270000}),360000);
});

test('customer reload keeps the recorded methods when an order has several refunds', () => {
  const orders = load('src/stores/orderStore.js', {
    './authStore': { getCurrentUser: () => ({ id_user: 4 }) },
    '../services/apiClient': { API_BASE_URL: 'http://localhost:5000/api' },
  });
  const { refundMethodsLabel, refundStatusLabel } = load('src/services/afterSales.js', { './apiClient': { api: {} } });
  const order = { id: 119, user_id: 4, status: 'Đã giao hàng thành công', total: 475000, products: [] };
  orders.reconcileOrdersFromServer([order]);
  assert.equal(orders.orderState.orders[0].completedRefunds.length, 0);

  const refunds = [
    { id: 3, refund_method: 'CASH', amount: 100000 },
    { id: 2, refund_method: 'BANK', amount: 120000 },
    { id: 1, refund_method: 'BANK', amount: 150000 },
  ];
  orders.reconcileOrdersFromServer([{ ...order, refunded_amount: 370000, completed_refunds: refunds }]);
  const updated = orders.orderState.orders[0];
  assert.equal(updated.refundedAmount, 370000);
  assert.deepEqual(updated.completedRefunds, refunds);
  assert.equal(refundMethodsLabel(updated.completedRefunds), 'Tiền mặt · Chuyển khoản');
  assert.equal(refundMethodsLabel([{ refund_method: 'UNKNOWN' }]), 'Chưa ghi nhận hình thức');
  assert.equal(refundStatusLabel('CASH'), 'Đã hoàn bằng tiền mặt');
  assert.equal(refundStatusLabel('BANK'), 'Đã hoàn qua chuyển khoản');
});

test('manual return submission blocks a double click and keeps its idempotency key on failure', async () => {
  const dto = { order_id: 7, items: [{ order_detail_id: 1, quantity: 3, returned_quantity: 0, remaining_quantity: 3, net_line_total: 810000 }], remaining_refundable_amount: 810000, can_request: true };
  let finish, fail = false, calls = 0;
  const page = load('src/components/OrderReturnForm.vue', {
    'lucide-vue-next': {}, '../services/afterSales': { afterSalesApi: { register: () => { calls++; return fail ? Promise.reject(new Error('Đơn đang được xử lý ở phiên khác')) : new Promise(resolve => finish = resolve); } } },
  }, { defineProps: () => ({}), defineEmits: () => () => {} }, ['order', 'form', 'seed', 'save', 'busy', 'error', 'refund']);
  page.seed(dto); page.form.reason = 'Cần đổi kích cỡ'; page.form.lines[0].quantity = 1;
  const pending = page.save(); await page.save();
  assert.equal(calls, 1); assert.equal(page.busy.value, true); assert.equal(page.refund.value, 270000);
  finish({ success: true }); await pending;
  assert.equal(page.busy.value, false); assert.equal(page.order.value.can_request, false);
  fail = true; page.seed(dto); page.form.reason = 'Giữ lại nội dung này'; page.form.lines[0].quantity = 1; const key=page.form.key; await page.save();
  assert.equal(page.busy.value, false); assert.equal(page.form.reason, 'Giữ lại nội dung này'); assert.equal(page.form.key,key); assert.match(page.error.value, /phiên khác/);
});

test('simple returns submit only selected quantities and a cash/bank method, with optional notes', async () => {
  let sent;
  const page=load('src/components/OrderReturnForm.vue',{'lucide-vue-next':{},'../services/afterSales':{afterSalesApi:{register:async(id,body)=>{sent=body;return {return_id:1,status:'COMPLETED',refund_amount:300000}}}}},{defineProps:()=>({}),defineEmits:()=>()=>{}},['seed','form','save','error']);
  page.seed({order_id:7,can_request:true,remaining_refundable_amount:600000,items:[{order_detail_id:1,quantity:2,returned_quantity:0,remaining_quantity:2,net_line_total:600000}]});
  await page.save();assert.equal(sent,undefined);assert.match(page.error.value,/số lượng/);
  page.form.lines[0].quantity=3;await page.save();assert.equal(sent,undefined);
  page.form.lines[0].quantity=1;page.form.method='BANK';await page.save();
  assert.equal(sent.simple,true);assert.equal(sent.refund_method,'BANK');assert.equal(sent.reason,'');assert.equal(sent.items[0].quantity,1);
  for(const key of ['reference','confirm_received','confirm_paid','refund_note','refund_shipping'])assert.equal(Object.hasOwn(sent,key),false);
  const source=fs.readFileSync(path.join(root,'src/components/OrderReturnForm.vue'),'utf8');assert.doesNotMatch(source,/type="checkbox"|damaged_quantity|form\.reference|form\.shipping|Giữ nguyên phí vận chuyển|Hoàn thêm/);
});

test('return quantities determine partial or full refunds without a mode selector', async () => {
  const source = fs.readFileSync(path.join(root, 'src/components/OrderReturnForm.vue'), 'utf8');
  assert.doesNotMatch(source, /entry-modes|Trả một phần|Trả toàn bộ|form\.mode|setMode\(/);
  let sent;
  const page = load('src/components/OrderReturnForm.vue', {
    'lucide-vue-next': {},
    '../services/afterSales': { afterSalesApi: { register: async (id, body) => {
      sent = body;
      return { return_id: 2, refund_amount: 1200000, goods_refund_amount: 1200000, shipping_refund_amount: 0 };
    } } },
  }, { defineProps: () => ({}), defineEmits: () => () => {} }, ['seed', 'form', 'save', 'refund', 'ready', 'wholeOrder', 'remaining']);
  const snapshot = {
    order_id: 7, can_request: true, total: 1395000, goods_total: 1320000, shipping_fee: 75000,
    shipping_refundable_amount: 0, remaining_refundable_amount: 1200000,
    items: [
      {order_detail_id: 1, quantity: 11, returned_quantity: 1, remaining_quantity: 10, net_line_total: 1320000},
      {order_detail_id: 2, quantity: 1, returned_quantity: 1, remaining_quantity: 0, net_line_total: 0},
    ],
  };
  page.seed(snapshot);
  const [line, exhausted] = page.form.lines;
  assert.equal(line.quantity, 0);
  assert.equal(exhausted.quantity, 0);
  assert.equal(page.ready.value, false);
  line.quantity = 1;
  assert.equal(page.wholeOrder.value, false);
  assert.equal(page.refund.value, 120000);
  line.quantity = 10;
  assert.equal(page.wholeOrder.value, true);
  assert.equal(page.refund.value, 1200000);
  assert.equal(page.remaining.value, 1200000);
  assert.equal(page.ready.value, true);
  line.quantity = 2;
  assert.equal(page.wholeOrder.value, false);
  assert.equal(page.refund.value, 240000);
  assert.equal(page.ready.value, true);
  for (const quantity of [0, '', -1, 1.5, 11]) {
    line.quantity = quantity;
    assert.equal(page.ready.value, false);
  }
  line.quantity = 10;
  await page.save();
  assert.equal(sent.items.length, 1);
  assert.equal(sent.items[0].order_detail_id, 1);
  assert.equal(sent.items[0].quantity, 10);
  assert.equal(Object.hasOwn(sent, 'refund_shipping'), false);
  page.seed({ ...snapshot, shipping_refundable_amount: 75000 });
  page.form.lines[0].quantity = 10;
  assert.equal(page.ready.value, false, 'a legacy API must not add shipping to a full return');
  page.form.lines[0].quantity = 9;
  assert.equal(page.ready.value, true);
});

test('free or paid shipping cannot increase a final return amount after rounding', () => {
  const page = load('src/components/OrderReturnForm.vue', {
    'lucide-vue-next': {}, '../services/afterSales': {},
  }, { defineProps: () => ({}), defineEmits: () => () => {} }, ['seed','form','refund']);
  for (const shippingFee of [0, 75000]) {
    page.seed({ shipping_fee: shippingFee, shipping_refundable_amount: 0, items: [
      {order_detail_id: 1, quantity: 3, returned_quantity: 2, remaining_quantity: 1, net_line_total: 100},
    ] });
    page.form.lines[0].quantity = 1;
    assert.equal(page.refund.value, 33);
  }
});

test('development API selection uses only compatible local read probes before stores load', async () => {
  const { resolveDevelopmentApi: resolve }=load('src/services/apiEndpoint.js',{}, {AbortSignal});
  const base='http://localhost:5000/api', calls=[];
  const current={success:true,db:'connected',application:'shoegroup',apiContract:6,database:'SameDB',catalogIdentity:{revision:'same'}};
  const older={...current,apiContract:5};
  const fetcher=async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>url.includes(':5000')?older:current};};
  assert.equal(await resolve(base,{development:true,fetcher}),'http://localhost:5001/api');
  assert.equal(calls.length,2);assert.ok(calls.every(c=>c.url.endsWith('/health')&&!c.options.method&&!c.options.headers));
  calls.length=0;assert.equal(await resolve(base,{development:false,fetcher}),base);assert.equal(await resolve('https://example.test/api',{development:true,fetcher}),'https://example.test/api');assert.equal(calls.length,0);
  assert.equal(await resolve(base,{development:true,fetcher:async()=>({ok:true,json:async()=>current})}),base);
  assert.equal(await resolve(base,{development:true,fetcher:async url=>({ok:true,json:async()=>url.includes(':5000')?older:{...current,database:'DifferentDB'}})}),base);
  assert.equal(await resolve(base,{development:true,fetcher:async url=>({ok:true,json:async()=>url.includes(':5000')?older:{...current,catalogIdentity:{revision:'different'}}})}),base);
});

test('warehouse cancellation uses one confirmation without inspection fields', async () => {
  let writes=0, action;
  const page=load('src/views/admin/pages/PaymentsPage.vue',{'../adminStore':{
    paymentChannelOrders:vue.ref([]), paymentChannel:vue.ref('Online'), paymentSearch:vue.ref(''),
    runOrderAction:async(_,a)=>{writes++;action=a}
  }}, {document:{activeElement:null}},['chooseFailureResolution','confirmTransition','transitionConfirm']);
  const warehouse={key:'return_warehouse',warehouseReturn:true};
  Object.assign(page.transitionConfirm,{open:true,order:{id:9},action:{menu:[warehouse]},refundMethod:'BANK'});
  page.chooseFailureResolution(warehouse);assert.equal(writes,0);await page.confirmTransition();assert.equal(writes,1);assert.equal(action.refundMethod,'BANK');
});

test('partial refunds are visible without treating all remaining revenue as refunded', () => {
  const admin=loadAdminRealtime();
  const order=admin.mapOrder({id:7,total:900000,status:'Đã giao hàng thành công',payment_status:'Đã thanh toán',refunded_amount:270000,products:[{quantity:3,returned_quantity:1,refunded_quantity:1}]});
  assert.equal(admin.getOrderStatusPill(order).label,'Đã hoàn tiền một phần');assert.equal(order.payment_status,'Đã thanh toán');assert.equal(order.products[0].refunded_quantity,1);
  assert.equal(admin.getOrderStatusPill({...order,refunded_amount:0,pending_refund_amount:270000}).label,'Chờ hoàn tiền');
  assert.equal(admin.getOrderStatusPill({...order,refunded_amount:900000}).label,'Đã hoàn tiền');
});

test('refunded COD and bank orders retain the original payment before the refund step', () => {
  const admin = loadAdminRealtime();
  const paidAt = '2026-12-06T22:35:00', deliveredAt = '2026-12-06T22:35:00';
  const refundAt = '2026-12-07T09:00:00';
  for (const method of ['COD', 'Chuyển khoản ngân hàng']) {
    const order = admin.mapOrder({
      status: 'Đã giao hàng thành công', channel: 'Online', payment_method: method,
      payment_status: 'Hoàn tiền', payment_confirmed_at: paidAt, delivered_date: deliveredAt,
      total: 500000, refunded_amount: 500000, completed_refunds: [{ completed_at: refundAt }],
    });
    const history = admin.buildOrderHistory(order);
    const payment = history.find(step => step.key === 'payment');
    assert.equal(payment.label, method === 'COD' ? 'Đã thu hộ' : 'Đã chuyển khoản');
    assert.equal(payment.done, true);
    assert.equal(payment.date, paidAt);
    assert.deepEqual(Array.from(history.slice(-2), step => step.label), ['Giao hàng thành công', 'Đã hoàn tiền']);
    assert.equal(history.at(-1).date, refundAt);
    assert.equal(admin.getOrderStatusPill(order).label, 'Đã hoàn tiền');
    assert.equal(order.status, 'Đã giao hàng thành công');
  }
});

test('cancelled orders and counter sales use their actual payment and fulfillment steps', () => {
  const admin = loadAdminRealtime();
  const cancelled = admin.mapOrder({ status: 'Đã hủy', channel: 'Online', payment_method: 'COD', payment_status: 'Đã hủy' });
  assert.equal(admin.getOrderStatusPill(cancelled).cls, 'order-pill--cancelled');
  assert.deepEqual(Array.from(admin.buildOrderHistory(cancelled), step => step.label), ['Tạo đơn hàng', 'Đã hủy']);

  const counter = admin.mapOrder({ status: 'Đã nhận hàng', channel: 'Offline', payment_method: 'Tiền mặt', payment_status: 'Đã thanh toán' });
  assert.deepEqual(Array.from(admin.buildOrderHistory(counter), step => step.label), ['Tạo đơn hàng', 'Đã thu tiền mặt', 'Hoàn thành']);
});

test('online transfers and COD expose the same fulfilment actions even on older unpaid transfers', () => {
  const admin = loadAdminRealtime();
  for (const [status, keys] of [
    ['Chờ xác nhận', ['confirm','cancel']],
    ['Đã xác nhận', ['ship','cancel']],
    ['Đang vận chuyển', ['complete','delivery_failed_menu']],
    ['Giao hàng thất bại', ['reship','return_warehouse']],
    ['Về kho', ['reship','return_warehouse']],
    ['Đã giao hàng thành công', []],
    ['Đã hủy', []],
  ]) {
    for (const method of ['COD', 'BANK', 'Chuyển khoản ngân hàng']) {
      for (const payment of ['Chưa thanh toán', 'Chờ thanh toán', 'Đã thanh toán']) {
        const order = admin.mapOrder({ status, channel: 'Online', payment_method: method, payment_status: payment });
        assert.deepEqual(Array.from(admin.getOrderActions(order), action => action.key), keys);
      }
    }
  }
});

test('one admin action advances an older transfer and reflects the payment from the same response', async () => {
  const calls = [];
  const admin = loadAdminRealtime({ fetch: async (url, options) => {
    calls.push([new URL(url).pathname, JSON.parse(options.body).status]);
    return {ok:true, status:200, headers:{get:()=>'application/json'}, json:async()=>({payment_status:'Đã thanh toán'})};
  }});
  const order = admin.mapOrder({id:42, status:'Chờ xác nhận', channel:'Online', payment_method:'BANK', payment_status:'Chưa thanh toán'});
  await admin.runOrderAction(order, admin.getOrderActions(order).find(a=>a.key==='confirm'));
  assert.deepEqual(calls, [['/api/orders/42/status','Đã xác nhận']]);
  assert.equal(order.payment_status,'Đã thanh toán');
  assert.equal(admin.getOrderActions(order)[0].key,'ship');
  assert.equal(admin.buildOrderHistory(order).find(step=>step.key==='payment').done,true);
});

test('a server cancellation note replaces an older cached note even when status stays cancelled', () => {
  const store=load('src/stores/orderStore.js',{'./authStore':{getCurrentUser:()=>({id_user:1})},'../services/apiClient':{API_BASE_URL:'/api'}});
  store.reconcileOrdersFromServer([{id:9,user_id:1,status:'Đã hủy',cancel_reason:'Ghi chú cũ'}]);
  store.reconcileOrdersFromServer([{id:9,user_id:1,status:'Đã hủy',cancel_reason:'Đã kiểm nhận đủ kiện và đóng đơn'}]);
  assert.equal(store.orderState.orders.find(o=>o.serverId===9).cancelReason,'Đã kiểm nhận đủ kiện và đóng đơn');
});

test('chat clears account-specific responses when identity changes during a request', async () => {
  const user = vue.ref({ id_user: 1 }); let finish;
  const page = load('src/components/ChatWidget.vue', {
    'vue-router': { useRoute: () => ({ fullPath: '/' }) },
    'lucide-vue-next': {}, '../services/apiClient': { API_BASE_URL: '/api', api: { post: () => new Promise(resolve => finish = resolve) } }, '../stores/authStore': { currentUser: user },
  }, {}, ['messages', 'send', 'pending']);
  const pending = page.send('Tra đơn hàng'); await new Promise(resolve => setImmediate(resolve));
  user.value = { id_user: 2 }; await vue.nextTick();
  finish({ intent: 'ORDERS', message: 'Private order from user 1', orders: [{ code: 'PRIVATE' }], addresses: [{ label: 'PRIVATE ADDRESS' }], quick_replies: [] }); await pending;
  assert.equal(page.messages.value.length, 1); assert.doesNotMatch(JSON.stringify(page.messages.value), /PRIVATE|Private order/); assert.equal(page.pending.value, false);
});

test('chat retry reuses its message and keeps one active send', async () => {
  let fail = true, calls = 0;
  const page = load('src/components/ChatWidget.vue', {
    'vue-router': { useRoute: () => ({ fullPath: '/' }) },
    'lucide-vue-next': {}, '../services/apiClient': { API_BASE_URL: '/api', api: { post: async () => { calls++; if (fail) throw new Error('offline'); return { intent: 'WELCOME', message: 'Đã kết nối', quick_replies: [], context: {} }; } } }, '../stores/authStore': { currentUser: vue.ref(null) },
  }, {}, ['messages', 'send', 'pending']);
  await page.send('Xin chào'); const entry = page.messages.value.find(m => m.role === 'user'); assert.equal(entry.failed, true);
  fail = false; await page.send(entry.message, entry);
  assert.equal(calls, 2); assert.equal(page.messages.value.filter(m => m.role === 'user').length, 1); assert.equal(entry.failed, false); assert.equal(page.pending.value, false);
});
test('chat carries a shipping followup context and resets it when returning to product search', async () => {
  const requests=[];
  const page=load('src/components/ChatWidget.vue', {
    'vue-router': { useRoute: () => ({ fullPath: '/' }) },
    'lucide-vue-next':{}, '../services/apiClient':{API_BASE_URL:'/api',api:{post:async(_,body)=>{requests.push(body);return body.message==='Phí giao hàng'?{intent:'SHIPPING',message:'Nhận ở đâu?',context:{shipping_requested:true,size:'40'}}:body.message==='Hà Nội'?{intent:'SHIPPING_QUOTE',message:'Đã báo phí',context:{shipping_requested:true,size:'40'},shipping_quote:{fee:30000}}:{intent:'PRODUCTS',message:'Giày',context:{size:'41'}};}}}, '../stores/authStore':{currentUser:vue.ref(null)},
  },{},['send','context']);
  await page.send('Phí giao hàng');await page.send('Hà Nội');assert.equal(requests[1].context.shipping_requested,true);
  await page.send('size 41');assert.equal(page.context.value.size,'41');assert.equal(page.context.value.shipping_requested,undefined);
});

test('chat retries a saved address quote with its original address id', async () => {
  let fail=true;const requests=[];
  const page=load('src/components/ChatWidget.vue', {
    'vue-router': { useRoute: () => ({ fullPath: '/' }) },
    'lucide-vue-next':{}, '../services/apiClient':{API_BASE_URL:'/api',api:{post:async(_,body)=>{requests.push(body);if(fail)throw new Error('offline');return {intent:'SHIPPING_QUOTE',message:'Đã báo phí',context:{shipping_requested:true}};}}}, '../stores/authStore':{currentUser:vue.ref({id_user:7})},
  },{},['quoteAddress','send','messages']);
  await page.quoteAddress({id:12,label:'Địa chỉ riêng'});const entry=page.messages.value.find(m=>m.role==='user');assert.equal(entry.failed,true);
  fail=false;await page.send(entry.message,entry);assert.deepEqual(requests.map(r=>r.shipping_address_id),[12,12]);assert.equal(page.messages.value.filter(m=>m.role==='user').length,1);
});

function load(relative, mocks = {}, globals = {}, expose = []) {
  const file = path.join(root, relative);
  let source = fs.readFileSync(file, 'utf8');
  if (file.endsWith('.vue')) source = parse(source).descriptor.scriptSetup.content;
  if (expose.length) source += `\nexport { ${expose.join(', ')} };`;
  const code = relative === 'src/views/admin/adminStore.js'
    ? require('./adminFixture.cjs') : transformSync(source, { format: 'cjs', target: 'node22' }).code;
  const module = { exports: {} };
  const sandbox = {
    module, exports: module.exports, console, URL, URLSearchParams, Headers, Request, FormData,
    setInterval: () => ({ unref() {} }), clearInterval() {},
    AbortController, setTimeout, clearTimeout,
    localStorage: storage(), sessionStorage: storage(),
    crypto: require('node:crypto').webcrypto,
    defineExpose() {},
    require: name => {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      if (name === '../../../services/afterSales' || name === '../services/afterSales') {
        return load('src/services/afterSales.js', { './apiClient': { api: {} } });
      }
      if (name === '@/services/orderCode' || name === '../services/orderCode') return load('src/services/orderCode.js');
      if (name === '@/services/orderQueue') return load('src/services/orderQueue.js');
      if (name === '../composables/useProductVariants') return variantTools();
      if (name === '../utils/catalogSearch') return load('src/utils/catalogSearch.js');
      if (name === '../services/coupons') return load('src/services/coupons.js');
      if (name === '../services/scrollLock') return load('src/services/scrollLock.js');
      if (name === '../directives/dialogFocus') return load('src/directives/dialogFocus.js');
      if (name === 'vue') return { ...vue, onMounted() {}, onUnmounted() {}, onBeforeUnmount() {} };
      if (name === 'lucide-vue-next') return {};
      if (name.endsWith('.vue') && fs.existsSync(path.resolve(path.dirname(file), name))) return {};
      if (name === '../../../stores/authStore') return { isEmployee: vue.ref(false) };
      throw new Error(`Unexpected dependency ${name} in ${relative}`);
    },
    ...globals,
  };
  vm.runInNewContext(code, sandbox, { filename: file });
  return { ...module.exports, globals: sandbox };
}
function loadCart(products, localStorage = storage()) {
  return load('src/stores/cartStore.js', {
    './authStore': { currentUser: vue.ref({ id_user: 1 }) },
    '../services/apiClient': { api: { get: async () => products } },
  }, { localStorage });
}
const product = (stock = 7, price = 500000, active = true) => ({ id: 1, price, active, variants: [{ id: 11, size: 'M', color: 'Black', stock, active: true }] });
const cartLine = (quantity = 1) => ({ id_product: 1, id_product_detail: '1_variant_11', variant_id: 11, product: { id_product: 1, product_name: 'Shoe' }, size: { size_name: 'M' }, color: { color_label: 'Black' }, unitPrice: 500000, quantity });

test('leaving an open cart releases its scroll lock without interrupting another dialog', () => {
  const classes = new Set();
  const style = { overflow: '' };
  const document = {
    body: {
      style,
      classList: { add: name => classes.add(name), remove: name => classes.delete(name) },
    },
    addEventListener() {},
    removeEventListener() {},
  };
  const scrollLock = load('src/services/scrollLock.js', {}, { document });
  const { vDialogFocus } = load('src/directives/dialogFocus.js', {
    '../services/scrollLock': scrollLock,
  }, { document });
  const cart = load('src/stores/cartStore.js', {
    './authStore': { currentUser: vue.ref(null) },
    '../services/apiClient': { api: {} },
  }, { document });
  const cartPanel = { querySelector: () => null, focus() {} };

  cart.showDrawer();
  vDialogFocus.mounted(cartPanel, { value: cart.hideDrawer });
  assert.equal(classes.has('page-scroll-locked'), true);
  const releaseOtherDialog = scrollLock.lockPageScroll();

  cart.hideDrawer();
  vDialogFocus.unmounted(cartPanel);
  assert.equal(cart.cartState.isDrawerOpen, false);
  assert.equal(classes.has('page-scroll-locked'), true);

  releaseOtherDialog();
  releaseOtherDialog();
  assert.equal(classes.has('page-scroll-locked'), false);
  assert.equal(style.overflow, '');
});

test('cart suggestions exclude inactive products before limiting the results', async () => {
  const products = [
    { id: 1, active: false }, { id: 2, active: 0 }, { id: 3, active: '0' },
    { id: 4, IsActive: false }, { id: 5, active: true, name: 'Available' },
    { id: 6, active: 1 }, { id: 7 }, { id: 8, active: true },
  ];
  const drawer = load('src/components/CartDrawer.vue', {
    './StoreIllustration.vue': {},
    '../directives/dialogFocus': {},
    'vue-router': { useRoute: () => ({ fullPath: '/' }), useRouter: () => ({ push() {} }) },
    '../stores/cartStore': { cartState: vue.reactive({ isDrawerOpen: false }) },
    '../stores/uiStore': { notify() {} },
    '../stores/authStore': { isAuthenticated: vue.ref(false) },
    '../services/apiClient': { api: { get: async () => products } },
  }, {}, ['suggestions', 'fetchSuggestions']);
  await drawer.fetchSuggestions();
  assert.deepEqual(Array.from(drawer.suggestions.value, row => row.id), [5, 6, 7]);
});

test('navigation during the first cart stock check leaves no background poll', async () => {
  const cartState = vue.reactive({ isDrawerOpen: false });
  const route = vue.reactive({ fullPath: '/' });
  const scope = vue.effectScope();
  let finishStockCheck;
  let polls = 0;
  try {
    scope.run(() => load('src/components/CartDrawer.vue', {
      'vue-router': { useRoute: () => route, useRouter: () => ({}) },
      '../stores/cartStore': {
        cartState,
        hideDrawer() { cartState.isDrawerOpen = false; },
        refreshCartAvailability: () => new Promise(resolve => { finishStockCheck = resolve; }),
      },
      '../stores/uiStore': { notify() {} },
      '../stores/authStore': { isAuthenticated: vue.ref(false) },
      '../services/apiClient': { api: { get: async () => [] } },
    }, {
      document: { addEventListener() {}, removeEventListener() {} },
      window: { addEventListener() {}, removeEventListener() {}, setInterval: () => ++polls, clearInterval() {} },
    }));

    cartState.isDrawerOpen = true;
    await vue.nextTick();
    route.fullPath = '/products';
    await vue.nextTick();
    finishStockCheck({ ok: true, outOfStock: [], insufficient: [], newlyUnavailable: [] });
    await new Promise(resolve => setImmediate(resolve));

    assert.equal(cartState.isDrawerOpen, false);
    assert.equal(polls, 0);
  } finally {
    scope.stop();
  }
});

test('opening the cart route shows the drawer after navigation settles', async () => {
  const currentRoute = vue.ref({ name: 'UserCart' });
  let mount;
  let drawerOpen = false;
  const drawerScope = vue.effectScope();
  try {
    drawerScope.run(() => {
      vue.watch(currentRoute, () => { drawerOpen = false; });
      load('src/views/UserCart.vue', {
        vue: { ...vue, onMounted: callback => { mount = callback; } },
        'vue-router': { useRouter: () => ({
          currentRoute,
          async replace(location) { currentRoute.value = location; }
        }) },
        '../stores/cartStore': { showDrawer() { drawerOpen = true; } }
      });
    });
    await mount();
    assert.equal(currentRoute.value.name, 'home');
    assert.equal(drawerOpen, true);
  } finally {
    drawerScope.stop();
  }
});

test('customer and admin show the same order code while local IDs remain usable', () => {
  const orders = load('src/stores/orderStore.js', {
    './authStore': { getCurrentUser: () => ({ id_user: 1 }) },
    '../services/apiClient': { API_BASE_URL: '/api' },
  });
  const admin = loadAdminImages();
  const original = { id: 'SG-LOCAL', serverId: null, createdAt: new Date('2026-11-17T23:59:59').getTime() };
  orders.orderState.orders = [original];
  assert.equal(orders.getCustomerOrderCode(original), 'SG-LOCAL');
  orders.setServerId(original.id, 1, '2026-11-18T00:00:01');
  const expected = admin.getTrackingCode({ id: 1, date: '2026-11-18T00:00:01' });
  assert.equal(expected, 'SGVN26111800001K0');
  assert.equal(orders.getCustomerOrderCode(original), expected);
  assert.equal(original.id, 'SG-LOCAL');
  assert.equal(orders.getCustomerOrderCode(orders.mapServerOrder({ id: 1, created_at: '2026-11-18T00:00:01' })), expected);
  orders.reconcileOrdersFromServer([{ id: 1, created_at: '2026-11-19T00:00:01', status: 'Chờ xác nhận' }]);
  assert.equal(orders.getCustomerOrderCode(original), admin.getTrackingCode({ id: 1, date: '2026-11-19T00:00:01' }));
  assert.equal(orders.getCustomerOrderCode({ ...original, tracking_code: 'CARRIER-EXISTING' }), 'CARRIER-EXISTING');
});

test('checkout retry retains its key through reload and rotates after success', () => {
  const sessionStorage=storage(), payload={items:[{productId:1,quantity:2}],addressId:1};
  const before=load('src/services/checkoutAttempt.js',{}, {sessionStorage});
  const first=before.getCheckoutAttempt(payload);
  const after=load('src/services/checkoutAttempt.js',{}, {sessionStorage});
  assert.equal(after.getCheckoutAttempt(payload).key,first.key);
  after.clearCheckoutAttempt();
  assert.notEqual(after.getCheckoutAttempt(payload).key,first.key);
});

test('dashboard revenue excludes unpaid/cancelled orders and preserves historical refund deductions', () => {
  const {recognizedOrderRevenue}=load('src/services/revenue.js');
  const paid={id:1,status:'Đã nhận hàng',payment_status:'Đã thanh toán',is_counted_as_revenue:1,total:575000,historical_refund_amount:100000};
  assert.equal(recognizedOrderRevenue(paid),475000);
  for (const status of ['Đã giao hàng thành công', 'Delivered', 'Hoàn thành', 'COMPLETED']) {
    assert.equal(recognizedOrderRevenue({...paid,status}),475000);
  }
  assert.equal(recognizedOrderRevenue({...paid,status:'Đã hủy'}),0);
  assert.equal(recognizedOrderRevenue({...paid,payment_status:'Chờ thanh toán'}),0);
  assert.equal(recognizedOrderRevenue({...paid,is_counted_as_revenue:0}),0);
  assert.equal(recognizedOrderRevenue({...paid,return_adjustment_amount:270000}),205000);
  assert.equal(recognizedOrderRevenue({...paid,return_adjustment_amount:600000}),0);
});

test('cart checks exact variant, preserves requested quantity, and flags stale stock', async () => {
  const cart = loadCart([product(7)]);
  cart.cartState.items.push(cartLine(10));
  const result = await cart.refreshCartAvailability();
  assert.equal(result.ok, true);
  assert.equal(result.insufficient.length, 1);
  assert.equal(cart.cartState.items[0].quantity, 10);
  assert.equal(cart.cartState.items[0].stockQuantity, 7);
});

test('cart refresh persists items and current color-variant sale price', async () => {
  const localStorage = storage();
  const discounted = product(7, 600000);
  discounted.variants[0].price = 600000;
  discounted.variants[0].sale_price = 550000;
  const cart = loadCart([discounted], localStorage);
  cart.cartState.items.push(cartLine(1));
  await vue.nextTick();
  const result = await cart.refreshCartAvailability();
  assert.equal(result.ok, true);
  assert.equal(cart.cartState.items[0].unitPrice, 550000);
  assert.equal(result.priceChanged.length, 1);
  assert.equal(JSON.parse(localStorage.getItem('shoegroup_carts_v4')).user_1.length, 1);
});

test('cart rejects disabled, deleted, and missing exact variant', async () => {
  for (const products of [[], [product(7, 500000, false)], [{ ...product(), variants: [{ id: 12, size: 'L', color: 'Black', stock: 9 }] }]]) {
    const cart = loadCart(products);
    cart.cartState.items.push(cartLine());
    assert.equal((await cart.refreshCartAvailability()).outOfStock.length, 1);
  }
});

test('a deleted SKU never inherits the price or photo of another color still in the cart', async () => {
  const row = { ...product(5, 120000), image_url:'red.jpg',
    variants:[{id:12, price:120000, stock:4, size:'L', color:'Red'}] }
  const cart = loadCart([row])
  cart.cartState.items.push(cartLine(), {...cartLine(), variant_id:12, id_product_detail:'1_variant_12'})
  const check = await cart.refreshCartAvailability()
  assert.equal(check.outOfStock.length,1)
  const [old, current] = cart.cartState.items
  assert.equal(old.unitPrice,500000)
  assert.equal(old.color.color_label,'Black')
  assert.equal(old.color.image,undefined)
  assert.equal(current.unitPrice,120000)
  assert.equal(current.color.image,'red.jpg')
  assert.equal(current.size.size_name,'L')
})

test('legacy cart lines need an unambiguous size standard before updating price', async () => {
  const cart = loadCart([{...product(),variants:[
    {id:12, color:'Black', size:'7', standard:'US', price:120000, stock:1},
    {id:13, color:'Black', size:'7', standard:'UK', price:140000, stock:2},
  ]}])
  cart.cartState.items.push({...cartLine(),variant_id:null,size:{size_name:'7'}})
  assert.equal((await cart.refreshCartAvailability()).outOfStock.length,1)
  cart.cartState.items[0].size.standard='UK'
  assert.equal((await cart.refreshCartAvailability()).outOfStock.length,0)
  assert.equal(cart.cartState.items[0].unitPrice,140000)
})

test('adding to cart is local-only while quantity remains capped by current stock', async () => {
  const cart = loadCart([product(3)]);
  const payload = {
    product: { id_product: 1, product_name: 'Shoe', price: 500000 },
    variantId: 11,
    size: { size_name: 'M' },
    color: { color_label: 'Black' },
    stockQuantity: 3,
  };
  assert.equal((await cart.addToCart({ ...payload, quantity: 2 })).ok, true);
  assert.equal(cart.cartState.items[0].quantity, 2);
  assert.equal(cart.cartState.items[0].stockReserved, false);
  assert.equal((await cart.addToCart({ ...payload, quantity: 2 })).ok, false);
  assert.equal(cart.cartState.items[0].quantity, 2);
});

test('HTTP transport never retries a mutation automatically on network failure', async () => {
  let calls = 0;
  const win = { fetch: async () => { calls++; throw new TypeError('Response lost after commit'); } };
  const interceptor = load('src/services/httpInterceptor.js', { './apiClient': { API_BASE_URL: 'http://localhost:5000/api', getToken: () => 'token', clearToken() {} }, './catalogIdentity': {catalogIdentityRevision:()=>''} }, { window: win });
  interceptor.installHttpInterceptor();
  await assert.rejects(win.fetch('http://localhost:5000/api/orders', { method: 'POST', body: '{}' }));
  assert.equal(calls, 1);
});

test('HTTP interceptor preserves Request method and body', async () => {
  let request;
  const win = { fetch: async (input, init) => { request = new Request(input, init); return { status: 200 }; } };
  const interceptor = load('src/services/httpInterceptor.js', { './apiClient': { API_BASE_URL: 'http://localhost:5000/api', getToken: () => 'token', clearToken() {} }, './catalogIdentity': {catalogIdentityRevision:()=> 'catalog-v1'} }, { window: win });
  interceptor.installHttpInterceptor();
  await win.fetch(new Request('http://localhost:5000/api/orders', { method: 'POST', body: '{"quantity":1}' }));
  assert.equal(request.method, 'POST');
  assert.equal(await request.text(), '{"quantity":1}');
  assert.equal(request.headers.get('Authorization'), 'Bearer token');
  assert.equal(request.headers.get('X-Catalog-Identity'),'catalog-v1');
});

test('order mappings use warehouse state and server item subtotal', () => {
  const orders = load('src/stores/orderStore.js', { './authStore': { getCurrentUser: () => ({ id_user: 1 }) }, '../services/apiClient': { API_BASE_URL: 'http://localhost:5000/api' } });
  assert.equal(orders.mapStatusToKey('Đang vận chuyển'), 'SHIPPING');
  assert.equal(orders.mapStatusToKey('Đã hủy'), 'CANCELLED');
  assert.equal(orders.mapStatusToKey('RETURN_TO_WAREHOUSE'), 'WAREHOUSE_RETURN');
  assert.equal(orders.mapStatusToKey('returned to warehouse'), 'WAREHOUSE_RETURN');
  const mapped = orders.mapServerOrder({ id: 4, total: 570000, shippingFee: 30000, discount: 10000, products: [{ name: 'Shoe', price: 550000, quantity: 1 }] });
  assert.equal(mapped.subtotal, 550000);
});

test('customer distinguishes refusal, unreachable recipient, transport accident and lost shipment', () => {
  const orders = load('src/stores/orderStore.js', { './authStore': { getCurrentUser: () => ({ id_user: 1 }) }, '../services/apiClient': { API_BASE_URL: 'http://localhost:5000/api' } });
  const unreachable = { status: 'WAREHOUSE_RETURN', stockIssueStatus: 'RETURNED_TO_WAREHOUSE' };
  const accident = { status: 'WAREHOUSE_RETURN', stockIssueStatus: 'DELIVERY_ACCIDENT' };
  const lost = { status: 'CANCELLED', stockIssueStatus: 'LOST_IN_TRANSIT' };
  const refused = { status: 'WAREHOUSE_RETURN', stockIssueStatus: 'RETURNED_TO_WAREHOUSE', stockIssueReason: 'Khách từ chối nhận vì hàng có vấn đề' };

  assert.equal(orders.getDeliveryIssueType(unreachable), 'UNREACHABLE');
  assert.equal(orders.getDeliveryIssueType(accident), 'ACCIDENT');
  assert.equal(orders.getDeliveryIssueType(lost), 'LOST');
  assert.equal(orders.getDeliveryIssueType(refused), 'REFUSED');
  assert.equal(orders.getCustomerOrderStatusLabel(unreachable), 'Chưa liên hệ được');
  assert.equal(orders.getCustomerOrderStatusLabel(accident), 'Sự cố vận chuyển');
  assert.equal(orders.getCustomerOrderStatusLabel(lost), 'Hàng bị thất lạc');
  assert.equal(orders.getCustomerOrderStatusLabel(refused), 'Chờ kiểm nhận');
  assert.equal(orders.getCustomerOrderStatusLabel({ ...refused, status: 'SHIPPING' }), 'Đang giao');
});

test('local order keeps the image of the purchased color variant', () => {
  const orders = load('src/stores/orderStore.js', { './authStore': { getCurrentUser: () => ({ id_user: 1 }) }, '../services/apiClient': { API_BASE_URL: 'http://localhost:5000/api' } });
  const result = orders.createOrder({
    customer: { fullName: 'Test', phone: '0901234567', email: 'test@example.com', country: 'Việt Nam', address: 'A', province: 'B' },
    items: [{
      id_product_detail: '1_variant_11',
      variant_id: 11,
      product: { id_product: 1, product_name: 'Shoe', image_url: 'cover-black.png' },
      color: { color_label: 'Xanh lá', image: 'variant-green.png' },
      size: { size_name: '39' },
      quantity: 1,
      unitPrice: 100000,
    }],
    subtotal: 100000,
    shippingFee: 0,
    discount: 0,
    total: 100000,
    shippingMethod: {},
    paymentMethod: {},
  });
  assert.equal(result.ok, true);
  assert.equal(result.order.items[0].image_url, 'variant-green.png');
});

test('customer cancellation does not claim an unverified payment was refunded', () => {
  const orders = load('src/stores/orderStore.js', { './authStore': { getCurrentUser: () => ({ id_user: 1 }) }, '../services/apiClient': { API_BASE_URL: 'http://localhost:5000/api' } });
  orders.orderState.orders.push({ id: 'SG1', status: 'PENDING', payment_status: 'Chờ thanh toán' });
  orders.cancelOrder('SG1', 'change of mind');
  assert.equal(orders.orderState.orders[0].payment_status, 'Đã hủy');
});

test('browser expiry never changes an authoritative server order', () => {
  const orders = load('src/stores/orderStore.js', { './authStore': { getCurrentUser: () => ({ id_user: 1 }) }, '../services/apiClient': { API_BASE_URL: 'http://localhost:5000/api' } });
  orders.orderState.orders.push({ id: 'SG1', serverId: 1, status: 'PENDING', autoCancelDeadline: Date.now() - 1 });
  orders.runAutoCancel();
  assert.equal(orders.orderState.orders[0].status, 'PENDING');
});

test('server re-delivery replaces a stale local cancellation and removes its duplicate', () => {
  const orders = load('src/stores/orderStore.js', { './authStore': { getCurrentUser: () => ({ id_user: 4 }) }, '../services/apiClient': { API_BASE_URL: 'http://localhost:5000/api' } });
  const createdAt = new Date('2026-09-19T22:09:00').getTime();
  const serverOrder = {
    id: 119,
    user_id: 4,
    created_at: '2026-09-19T22:09:00',
    status: 'Đang vận chuyển',
    total: 475000,
    customer_phone: '0901234567',
    products: [
      { product_id: 10, name: 'Giày A', size: '40', color: 'Đen', quantity: 1, price: 200000 },
      { product_id: 11, name: 'Giày B', size: '39', color: 'Trắng', quantity: 1, price: 200000 },
    ],
    history: [
      { status: 'Giao hàng thất bại' },
      { status: 'Về kho' },
      { status: 'Đang vận chuyển' },
    ],
  };
  orders.orderState.orders.push({
    id: 'SG597916',
    userId: 4,
    createdAt,
    status: 'CANCELLED',
    cancelReason: 'Đơn bị hủy.',
    total: 475000,
    customer: { phone: '0901234567' },
    items: [
      { id_product: 10, size: { size_name: '40' }, color: { color_label: 'Đen' }, quantity: 1 },
      { id_product: 11, size: { size_name: '39' }, color: { color_label: 'Trắng' }, quantity: 1 },
    ],
  });
  orders.orderState.orders.push(orders.mapServerOrder(serverOrder));

  assert.equal(orders.reconcileOrdersFromServer([serverOrder]), true);
  assert.equal(orders.orderState.orders.length, 1);
  assert.equal(orders.orderState.orders[0].id, 'SG597916');
  assert.equal(orders.orderState.orders[0].serverId, 119);
  assert.equal(orders.orderState.orders[0].status, 'SHIPPING');
  assert.equal(orders.getOrderDisplayStatus(orders.orderState.orders[0]), 'SHIPPING');
  assert.equal(orders.orderState.orders[0].cancelReason, '');
});

test('bank transfer is completed at checkout and is not deferred from the orders page', () => {
  const checkout = fs.readFileSync(path.join(root, 'src/views/CheckoutView.vue'), 'utf8');
  const orders = fs.readFileSync(path.join(root, 'src/views/MyOrders.vue'), 'utf8');
  assert.doesNotMatch(checkout, /TÔI ĐÃ CHUYỂN KHOẢN|payModal|confirmPaid/);
  assert.doesNotMatch(checkout, /QR_code_for_mobile_English_Wikipedia/);
  assert.doesNotMatch(checkout, /Thanh toán sau|24 giờ|24h/i);
  const success = fs.readFileSync(path.join(root, 'src/views/OrderSuccessView.vue'), 'utf8');
  const management = fs.readFileSync(path.join(root, 'src/views/admin/pages/PaymentsPage.vue'), 'utf8');
  assert.doesNotMatch(checkout + orders + success, /Đơn demo|VietQR|Thanh toán thành công|oc-payment-note|confirmation\.paymentStatus/);
  assert.doesNotMatch(management, /Chờ khách xác nhận chuyển khoản|waitingForCustomer/);
  assert.doesNotMatch(orders, /isWaitingTransfer|Thanh toán ngay|Payment QR Modal/);
});

test('delivered orders use thin icons and only a manual expansion can scroll the order list', () => {
  const orders = fs.readFileSync(path.join(root, 'src/views/MyOrders.vue'), 'utf8');
  assert.match(orders, /DELIVERED:\s*\{\s*color:\s*'green',\s*icon:\s*'delivered'/);
  assert.match(orders, /\.green\s*\{[^}]*--status-bg:\s*#eaf6ee[^}]*--status-ink:\s*#21643e/);
  assert.match(orders, /\.oc-step\.done \.oc-step-dot\s*\{[^}]*color:\s*var\(--status-ink\)/);
  assert.match(orders, /:aria-current="i === stepIndex\(o\.status\) \? 'step' : undefined"/);
  assert.match(orders, /<OrderStatusIcon[^>]*:name="statusMeta\[o\.status\]\?\.icon"/);
  assert.doesNotMatch(orders, /@after-enter="scrollExpandedIntoView"/);
  assert.match(orders, /function toggle\([\s\S]*?bottom > window\.innerHeight[\s\S]*?card\.scrollIntoView\([^)]*block: 'start'/);
});

test('checkout uses the project monochrome palette and has no redundant cart shortcut', () => {
  const checkout = fs.readFileSync(path.join(root, 'src/views/CheckoutView.vue'), 'utf8');
  assert.doesNotMatch(checkout, /#16a34a|#15803d|#f0fdf4|(?:text|bg|border)-emerald/i);
  assert.doesNotMatch(checkout, /to="\/cart"/);
});

test('checkout blocks double click before stock preflight resolves', async () => {
  let resolveStock, stockCalls = 0;
  const stock = new Promise(resolve => { resolveStock = resolve; });
  const checkout = load('src/views/CheckoutView.vue', {
    '../components/StoreIllustration.vue': {},
    '../components/BrandLogo.vue': {},
    'vue-router': { useRouter: () => ({ push() {}, replace() {} }) },
    '../stores/cartStore': { cartItems: vue.ref([]), cartCount: vue.ref(0), cartSubtotal: vue.ref(0), formatCurrency: String, clearCart() {}, refreshCartAvailability: () => { stockCalls++; return stock; }, cartHasUnavailableItems: vue.ref(false) },
    '../stores/orderStore': {}, '../stores/authStore': { currentUser: vue.ref({ id_user: 1 }) },
    '../stores/uiStore': { notify() {} }, '../services/apiClient': { api: { get: async () => [] } },
    '../services/addressService': { addressBookApi: {}, formatAddress: () => '', vietnamAddressApi: {} },
    '../services/shippingService': { shippingApi: {} },
    '../services/checkoutAttempt': { getCheckoutAttempt: () => ({ key: 'key' }), clearCheckoutAttempt() {} },
  }, {}, ['placeOrder', 'placing']);
  const first = checkout.placeOrder();
  const second = checkout.placeOrder();
  resolveStock({ ok: false });
  await Promise.all([first, second]);
  assert.equal(stockCalls, 1);
  assert.equal(checkout.placing.value, false);
});

function loadCheckoutSubmission(apiClient, { user = vue.ref({ id_user: 1 }), clearCart = () => {}, navigation = [], notices = [], confirmations = [] } = {}) {
  const page = load('src/views/CheckoutView.vue', {
    '../components/StoreIllustration.vue': {},
    'vue-router': { useRouter: () => ({ push: value => navigation.push(value), replace: value => { navigation.push(value); return Promise.resolve(); } }) },
    '../stores/cartStore': {
      cartItems: vue.ref([{ id_product: 3, variant_id: 19, quantity: 1, unitPrice: 500000 }]),
      cartCount: vue.ref(1), cartSubtotal: vue.ref(500000), clearCart,
      refreshCartAvailability: async () => ({ ok: true, outOfStock: [], insufficient: [] }),
      cartHasUnavailableItems: vue.ref(false),
    },
    '../stores/authStore': { currentUser: user },
    '../stores/uiStore': { notify: value => notices.push(value) },
    '../services/apiClient': { api: apiClient },
    '../services/addressService': { addressBookApi: {}, formatAddress: address => address?.line || '', vietnamAddressApi: {} },
    '../services/shippingService': { shippingApi: {} },
    '../services/checkoutAttempt': {
      getCheckoutAttempt: () => ({ key: 'audit-checkout' }),
      clearCheckoutAttempt() {},
      rememberCheckoutConfirmation: order => confirmations.push(order),
    },
  }, {}, ['placeOrder', 'placing', 'paymentCode', 'savedAddresses', 'selectedAddressId']);
  page.savedAddresses.value = [{ id: 4, recipient: 'Khách thử', phone: '0912345678', line: 'Địa chỉ thử' }];
  page.selectedAddressId.value = 4;
  return page;
}

test('checkout opens the confirmed order before clearing the cart', async () => {
  for (const method of ['BANK', 'COD']) {
    const calls = [], navigation = [], confirmations = [], notices = [];
    let clears = 0;
    const page = loadCheckoutSubmission({ post: async (...args) => {
      calls.push(args);
      return { orderId: 25, totalAmount: 521000, paymentStatus: method === 'BANK' ? 'Đã thanh toán' : 'Chưa thanh toán' };
    } }, {
      clearCart: () => {
        assert.equal(navigation[0]?.name, 'order-success');
        clears++;
      },
      navigation,
      notices,
      confirmations,
    });
    page.paymentCode.value = method;
    await page.placeOrder();
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], '/orders');
    assert.equal(calls[0][2].headers['Idempotency-Key'], 'audit-checkout');
    assert.match(calls[0][1].paymentMethod, method === 'BANK' ? /Chuyển khoản/ : /COD/);
    assert.equal(clears, 1);
    assert.equal(navigation[0].name, 'order-success');
    assert.equal(navigation[0].query.orderId, '25');
    assert.equal(notices.length, 0);
    assert.equal(confirmations[0].method, method === 'BANK' ? 'Chuyển khoản' : 'Thanh toán khi nhận hàng (COD)');
    assert.equal(confirmations[0].total, 521000);
    assert.equal(confirmations[0].userId, 1);
  }
});

test('the immediate checkout confirmation can only be read once by the order owner', () => {
  const store = load('src/services/checkoutAttempt.js');
  const confirmation = { id: '25', userId: 1, total: 521000 };
  store.rememberCheckoutConfirmation(confirmation);
  assert.equal(store.takeCheckoutConfirmation(2, '25'), null);
  store.rememberCheckoutConfirmation(confirmation);
  assert.deepEqual(store.takeCheckoutConfirmation(1, '25'), confirmation);
  assert.equal(store.takeCheckoutConfirmation(1, '25'), null);
});

test('checkout keeps the cart when the server response is lost', async () => {
  const notices = [], navigation = [];
  let cleared = false;
  const page = loadCheckoutSubmission({ post: async () => { throw new Error('Mất kết nối'); } }, {
    notices, navigation, clearCart: () => { cleared = true; },
  });
  await page.placeOrder();
  assert.equal(cleared, false);
  assert.equal(navigation.length, 0);
  assert.equal(notices.at(-1).message, 'Mất kết nối');
  assert.equal(page.placing.value, false);
});

test('a checkout finishing after an account switch cannot clear the new cart or open the old receipt', async () => {
  const user = vue.ref({ id_user: 1 });
  const navigation = [];
  let finish;
  let markPosted;
  let clears = 0;
  const posted = new Promise(resolve => { markPosted = resolve; });
  const page = loadCheckoutSubmission({
    post: () => new Promise(resolve => {
      finish = resolve;
      markPosted();
    })
  }, { user, navigation, clearCart: () => clears++ });
  const pending = page.placeOrder();
  await posted;
  user.value = { id_user: 2 };
  finish({ orderId: 31 });
  await pending;
  assert.equal(clears, 0);
  assert.ok(!navigation.some(value => value?.name === 'order-success'));
});



function loadAdminImages(employee = vue.ref(false)) {
  const orderStore = load('src/stores/orderStore.js', {
    './authStore': { getCurrentUser: () => ({ id_user: 1 }) },
    '../services/apiClient': { API_BASE_URL: '/api' },
  });
  return load('src/views/admin/adminStore.js', {
    '@/services/checkoutAttempt': {},
    '@/services/revenue': { recognizedOrderRevenue: () => 0 },
    '@/services/posCustomer': { validatePosCustomer: () => ({ ok: true, name: '', phone: '', message: '' }) },
    '@/stores/authStore': { currentUser: vue.ref(null), isEmployee:employee, logout() {} },
    '@/services/apiClient': { API_BASE_URL: 'http://localhost:5000/api', getToken: () => null },
    '@/stores/orderStore': { normalizeStatusText: orderStore.normalizeStatusText },
  }, {
    setTimeout() {},
    FileReader: class {
      readAsDataURL(file) { this.result = file.data; this.onload(); }
    },
  });
}

test('color edit preserves the saved name until a HEX is explicitly entered or picked', async () => {
  const admin=loadAdminImages();
  admin.openForm('colors',{id:7,name:'Đen tuyền',hex:'#000000',active:true});
  await vue.nextTick();
  assert.equal(admin.formModal.data.name,'Đen tuyền');
  assert.equal(admin.formFields.value.some(f=>f.key==='sort_order'),false);
  admin.handleColorHexChange('#00ff00');
  assert.equal(admin.formModal.data.name,'Xanh lá');
  assert.equal(admin.formModal.data.hex,'#00FF00');
  admin.handleColorHexChange('#abc');
  assert.equal(admin.formModal.data.hex,'#ABC'); // Allow typing the rest of a six-digit value.
  admin.handleColorHexChange('#abc',true);
  assert.equal(admin.formModal.data.hex,'#AABBCC');
  const inferred=admin.formModal.data.name;
  admin.handleColorHexChange('#QQQQQQ');
  assert.equal(admin.formModal.data.name,inferred);
  admin.formModal.submitted=true;
  assert.ok(admin.formFieldError('hex'));
});

test('product price ranges sort valid variant prices and also normalize reversed API bounds', () => {
  const admin=loadAdminImages();
  admin.db.products=[{id:1,active:true,variants:[{id:11,price:500000,active:true},{id:12,price:200000,active:true},{id:13,price:'bad',active:true}]}];
  assert.equal(admin.productPriceLabel(admin.db.products[0]),admin.formatPrice(200000)+' - '+admin.formatPrice(500000));
  assert.equal(admin.productPriceLabel({id:2,min_price:500000,max_price:200000}),admin.formatPrice(200000)+' - '+admin.formatPrice(500000));
  assert.equal(admin.productPriceLabel({id:3,min_price:0,max_price:0,price:0}),'Chưa có giá');
});

test('coupon editor preserves time precision, prevents duplicate writes, and unlocks after a failed save', async () => {
  let writes=0,finish;
  const admin=loadAdminRealtime({fetch:async(url,options)=>{
    if(options?.method==='POST'){
      writes++;
      return await new Promise(resolve=>{finish=resolve;});
    }
    return {ok:true,headers:{get:()=> 'application/json'},json:async()=>[]};
  }});
  admin.openDiscountForm({code:'TIME10',name:'Theo giờ',discount_type:'Phần trăm',value:10,quantity:null,min_order:0,max_discount:0,start_date:'2040-11-02T09:15:32',expiry:'2040-11-02T18:45:10.123',active:true});
  assert.equal(admin.discountModal.data.start_date,'2040-11-02T09:15:32');
  assert.equal(admin.discountModal.data.expiry,'2040-11-02T18:45:10.123');
  const pending=admin.saveDiscount();
  await admin.saveDiscount();
  admin.closeDiscountForm();
  assert.equal(writes,1); assert.equal(admin.discountModal.open,true); assert.equal(admin.discountModal.saving,true);
  finish({ok:false,status:409,headers:{get:()=> 'application/json'},json:async()=>({message:'Mã đã tồn tại'})});
  await pending;
  assert.equal(admin.discountModal.saving,false); assert.equal(admin.discountModal.open,true);
  assert.equal(admin.discountModal.error,'Mã đã tồn tại');
  admin.discountModal.data.expiry='invalid';
  await admin.saveDiscount();assert.equal(writes,1);
  assert.equal(admin.promotionDateInput('2040-11-02',true),'2040-11-02T23:59:59.997');
});

test('saving a coupon refreshes the filtered list before an older four-coupon poll can overwrite it', async () => {
  const old = Array.from({ length: 4 }, (_, i) => ({ id: i + 1, code: 'OLD' + i, expiry: '2020-01-01' }));
  const created = { id: 5, code: 'GIANGSINH', name: 'Giáng sinh', value: 10, start_date: '2040-12-01', expiry: '2040-12-25' };
  const response = data => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => data });
  const requests = [];
  let finishOldRead;
  const admin = loadAdminRealtime({
    setTimeout() {}, clearTimeout() {},
    fetch: async (url, options) => {
      if (!url.endsWith('/discounts')) return response([]);
      requests.push(options.method || 'GET');
      if (requests.length === 1) return new Promise(resolve => { finishOldRead = () => resolve(response(old)); });
      if (options.method === 'POST') return response({ success: true });
      return response([created, ...old]);
    },
  });
  admin.db.discounts = old;
  admin.discountSearch.value = 'OLD';
  admin.discountStatusFilter.value = 'Đã kết thúc';
  assert.equal(admin.filteredDiscountsList.value.length, 4);
  const background = admin.fetchAllData(true);
  admin.openDiscountForm();
  Object.assign(admin.discountModal.data, { ...created, id: null });
  const saving = admin.saveDiscount();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests, ['GET', 'POST', 'GET']);
  await saving;
  assert.equal(admin.discountSearch.value, '');
  assert.equal(admin.discountStatusFilter.value, 'Tất cả');
  assert.equal(admin.filteredDiscountsList.value.length, 5);
  assert.equal(admin.filteredDiscountsList.value[0].code, 'GIANGSINH');
  finishOldRead();
  await background;
  assert.equal(admin.discountCount.value, 5);
  assert.equal(admin.filteredDiscountsList.value[0].id, 5);
});

test('a failed coupon reload after a successful write warns without submitting twice', async () => {
  const requests = [];
  const admin = loadAdminRealtime({
    setTimeout() {}, clearTimeout() {},
    fetch: async (url, options) => {
      if (url.endsWith('/discounts')) requests.push(options.method || 'GET');
      if (options.method === 'POST') return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ success: true }) };
      return { ok: false, status: 503, json: async () => ({}) };
    },
  });
  admin.db.discounts = [{ id: 1, code: 'OLD' }];
  admin.openDiscountForm();
  Object.assign(admin.discountModal.data, { code: 'GIANGSINH', name: 'Giáng sinh', value: 10, start_date: '2040-12-01', expiry: '2040-12-25' });
  await admin.saveDiscount();
  assert.deepEqual(requests, ['POST', 'GET']);
  assert.equal(admin.discountModal.open, false);
  assert.equal(admin.discountModal.saving, false);
  assert.equal(admin.db.discounts[0].code, 'OLD');
  assert.notEqual(admin.toasts.value[0].type, 'success');
  assert.match(admin.toasts.value[0].message, /đã lưu mã/i);
});

test('new product promotions use every size of a color while detail mode cannot write or broaden old scopes', async () => {
  const writes=[];
  const admin=loadAdminRealtime({fetch:async(url,options)=>{
    if(options?.method==='POST') writes.push(JSON.parse(options.body));
    return {ok:true,headers:{get:()=> 'application/json'},json:async()=>options?.method ? {success:true} : []};
  }});
  admin.db.products=[{id:1,name:'Giày',active:true}];
  admin.db.inventory=[{id:11,product_id:1,color_id:2,color:'Đen',size:'40',price:300000,active:true},{id:12,product_id:1,color_id:2,color:'Đen',size:'41',price:400000,active:true}];
  admin.openVariantDiscountForm();
  assert.equal(admin.variantDiscountModal.data.apply_scope,'color');
  Object.assign(admin.variantDiscountModal.data,{variant_id:11,product_id:1,color_id:2,value:10});
  await admin.saveVariantDiscount();
  assert.equal(writes.length,1);assert.equal(writes[0].ApplyScope,'color');assert.equal(writes[0].ColorID,2);
  const old={id:5,variant_id:11,product_id:1,apply_scope:'variant',value:10,end_date:'2040-11-02'};
  admin.openVariantDiscountDetail(old);
  await admin.saveVariantDiscount();
  assert.equal(writes.length,1);assert.equal(admin.variantDiscountModal.mode,'view');
  admin.openVariantDiscountForm(old);
  assert.equal(admin.variantDiscountModal.data.apply_scope,'variant');
  assert.equal(old.apply_scope,'variant');
});

test('employee role is 3 and customers cannot enter the staff workspace',()=>{
  const auth=load('src/stores/authStore.js',{'../services/apiClient':{api:{},setToken(){},clearToken(){}}});
  auth.authState.currentUser={role_id:2,role:'Customer'};
  assert.equal(auth.isEmployee.value,false);assert.equal(auth.canUseStaffWorkspace.value,false);
  auth.authState.currentUser={role_id:3,role:'Employee'};
  assert.equal(auth.isEmployee.value,true);assert.equal(auth.canUseStaffWorkspace.value,true);assert.equal(auth.canManageProducts.value,false);
  auth.authState.currentUser={role_id:1,role:'Admin'};
  assert.equal(auth.canManageProducts.value,true);
});

test('coupons and product promotions show running, ended or disabled',()=>{
  const admin=loadAdminImages(),future=new Date(Date.now()+86400000).toISOString(),past=new Date(Date.now()-86400000).toISOString();
  const coupon={active:true,quantity:5,used:0,expiry:future,start_date:past};
  assert.equal(admin.getDiscountStatus(coupon).label,'Đang diễn ra');
  assert.equal(admin.getDiscountStatus({...coupon,start_date:future}).label,'Ngưng hoạt động');
  assert.equal(admin.getDiscountStatus({...coupon,used:5}).label,'Đã kết thúc');
  assert.equal(admin.getDiscountStatus({...coupon,active:false}).label,'Ngưng hoạt động');
  assert.equal(admin.getDiscountStatus({...coupon,expiry:past}).label,'Đã kết thúc');
  assert.equal(admin.getDiscountStatus({...coupon,quantity:0,used:0}).label,'Đã kết thúc');
  assert.equal(admin.getDiscountStatus({...coupon,quantity:null,used:10}).label,'Đang diễn ra');
  admin.openDiscountForm({...coupon,expiry:past});assert.equal(admin.discountModal.open,false);
  admin.openDiscountForm(coupon);assert.equal(new Date(admin.discountModal.data.expiry).getTime(),new Date(coupon.expiry).getTime());
  const variant = { active:true, start_date:past, end_date:future, used:10, quantity:10 };
  assert.equal(admin.getVariantDiscountStatus(variant).label,'Đang diễn ra');
  assert.equal(admin.getVariantDiscountStatus({...variant, active:false}).label,'Ngưng hoạt động');
  assert.equal(admin.getVariantDiscountStatus({...variant, end_date:past}).label,'Đã kết thúc');
});

test('product status uses a dedicated update without resending variants or stock',async()=>{
  const calls=[];
  const admin=loadAdminRealtime({fetch:async(url,options)=>{calls.push({url,options});return {ok:true,headers:{get:()=> 'application/json'},json:async()=>options?.method==='PUT'?{success:true}:[]};}});
  admin.db.products=[{id:1,name:'Shoe',active:true,variants:[{id:11,stock:99}]}];
  admin.toggleProductStatus(admin.db.products[0]);await admin.executeConfirm();
  const write=calls.find(c=>c.options?.method==='PUT');
  assert.ok(write.url.endsWith('/products/1/status'));assert.deepEqual(JSON.parse(write.options.body),{active:false});
  assert.equal(calls.some(c=>c.options?.method==='DELETE'),false);
});

test('required catalog fields reject whitespace before making an API request',async()=>{
  let writes=0;
  const admin=loadAdminRealtime({fetch:async()=>{writes++;return {ok:true,json:async()=>({success:true})};}});
  admin.openForm('brands');admin.formModal.data.name='   ';await admin.saveForm();assert.equal(writes,0);
  admin.openForm('sizes');admin.formModal.data.name='40';admin.formModal.data.standard='';await admin.saveForm();assert.equal(writes,0);
});

test('all named catalogs reject case and whitespace duplicates, including inactive rows and Unicode forms',async()=>{
  let writes=0;
  const admin=loadAdminRealtime({fetch:async()=>{writes++;return {ok:true,json:async()=>({success:true})};}});
  for(const type of ['categories','brands','materials','colors']) {
    const row={id:1,name:'Da thật',active:false,sport:'Chạy Bộ'};admin.db[type]=[row];
    admin.openForm(type);admin.formModal.data.sport='Chạy Bộ';
    for(const value of [' DA THẬT ','da   thật','d a t h ậ t','Da\u00a0\tthật','Da\u200bthật','Da thật'.normalize('NFD')]) {
      admin.formModal.data.name=value;admin.touchFormField('name');
      assert.match(admin.formFieldError('name'),/đã tồn tại/,type+': '+value);
      await admin.saveForm();assert.equal(admin.formModal.open,true);
    }
    admin.formModal.data.name='Đá thật';assert.equal(admin.formFieldError('name'),'');
    admin.formModal.data.name='\u200b \t';assert.match(admin.formFieldError('name'),/Vui lòng/);
    admin.openForm(type,row);admin.formModal.data.name=' DA  THẬT ';admin.touchFormField('name');assert.equal(admin.formFieldError('name'),'');
  }
  assert.equal(writes,0);
});

test('a stale catalog list still renders server duplicate errors under the name and keeps the draft',async()=>{
  const admin=loadAdminRealtime({fetch:async()=>({ok:false,status:409,headers:{get:()=> 'application/json'},json:async()=>({code:'DUPLICATE_CATALOG_NAME',message:'Tên này đã tồn tại.'})})});
  admin.openForm('materials');admin.formModal.data.name=' Da ';
  await admin.saveForm();assert.equal(admin.formModal.open,true);assert.equal(admin.formModal.data.name,' Da ');assert.match(admin.formFieldError('name'),/đã tồn tại/);assert.equal(admin.formModal.saving,false);
});

test('product confirmation requires a category and finite per-variant prices',()=>{
  const admin=loadAdminImages();admin.openProductForm();admin.productForm.name='Shoe';
  admin.productForm.colors=[{name:'Black',variants:[{price:100000,stock:1}]}];
  admin.requestSaveProduct();assert.equal(admin.confirmModal.open,false);
  admin.productForm.category_id=1;admin.productForm.colors[0].variants[0].price=Infinity;
  admin.requestSaveProduct();assert.equal(admin.confirmModal.open,false);
  admin.productForm.colors[0].variants[0].price=100000;admin.requestSaveProduct();assert.equal(admin.confirmModal.mode,'save-product');
});

test('pending sizes add only on confirmation and preserve saved variants in every status',()=>{
  const admin=loadAdminImages();
  admin.db.sizes=[{id:1,name:'40',standard:'EU',active:true},{id:2,name:'40',standard:'US',active:true},{id:3,name:'41',standard:'EU',active:true}];
  admin.openProductForm();admin.productForm.colors=[{id:1,name:'Black',variants:[{id:11,size_id:1,size:'40',standard:'EU',stock:3,price:100000,active:false,sku:'STABLE',version:7}]}];
  const color=admin.productForm.colors[0],saved=JSON.stringify(color.variants[0]),addition=admin.variantAddition(color);
  assert.deepEqual(Array.from(admin.availableSizesForColor(color),s=>s.id),[3]);
  addition.size_ids=[3];addition.price=250000;addition.stock=2;
  assert.equal(color.variants.length,1);addition.size_ids=[];assert.equal(JSON.stringify(color.variants[0]),saved);
  addition.size_ids=[3];assert.equal(admin.addPendingVariants(0),true);
  assert.equal(color.variants.length,2);assert.equal(JSON.stringify(color.variants[0]),saved);
  assert.equal(admin.removeDraftVariant(0,color.variants[0]),false);
  assert.equal(admin.addPendingVariants(0),false);assert.equal(color.variants.length,2);
  addition.standard='US';addition.size_ids=[2];assert.equal(admin.addPendingVariants(0),true);
  assert.equal(color.variants[2].standard,'US');assert.equal(color.variants[2].size,'40');assert.equal(JSON.stringify(color.variants[0]),saved);
});

test('size filters preserve ascending IDs and distinguish same names in different systems',()=>{
  const admin=loadAdminImages();admin.db.sizes=[{id:3,name:'40',standard:'US',active:true},{id:1,name:'40',standard:'EU',active:true},{id:2,name:'41',standard:'EU',active:false}];
  admin.sizeSearch.value='40';admin.sizeStandardFilter.value='EU';assert.equal(admin.filteredSizes.value.length,1);assert.equal(admin.filteredSizes.value[0].id,1);
  admin.sizeSearch.value='';admin.sizeStandardFilter.value='';assert.equal(admin.filteredSizes.value[0].id,1);
  admin.sizeStatusFilter.value='inactive';assert.equal(admin.filteredSizes.value[0].id,2);
});

test('brand search and status filters work together and keep ascending IDs',()=>{
  const admin=loadAdminImages();
  admin.db.brands=[{id:9,code:'TH0009',name:'Nike',active:true},{id:2,code:'TH0002',name:'Adidas',active:false},{id:1,code:'TH0001',name:'Nike Kids',active:false}];
  assert.deepEqual(Array.from(admin.filteredBrands.value,b=>b.id),[1,2,9]);
  admin.brandSearch.value=' nike ';admin.brandStatusFilter.value='inactive';
  assert.deepEqual(Array.from(admin.filteredBrands.value,b=>b.id),[1]);
  admin.brandStatusFilter.value='active';assert.deepEqual(Array.from(admin.filteredBrands.value,b=>b.id),[9]);
  admin.brandSearch.value='th0002';assert.equal(admin.filteredBrands.value.length,0);
  admin.brandStatusFilter.value='';assert.deepEqual(Array.from(admin.filteredBrands.value,b=>b.id),[2]);
  admin.brandSearch.value='#2';assert.equal(admin.filteredBrands.value.length,0);
  admin.brandSearch.value='no-such-brand';assert.equal(admin.filteredBrands.value.length,0);
});

test('staff can find active shoes hidden from the shop due to incomplete variants', () => {
  const admin=loadAdminImages()
  admin.db.products=[
    {id:1,active:true,variants:[]},
    {id:2,active:true,variants:[{price:0}]},
    {id:3,active:true,variants:[{price:100,stock:0}]},
    {id:4,active:false,variants:[]},
    {id:5,active:true,variants:[{price:100,active:false}]},
  ]
  admin.filterProductState.value='unpublished'
  assert.deepEqual(Array.from(admin.filteredProducts.value,p=>p.id),[5,2,1])
})

test('products sort by descending code with sold-out and inactive rows last',()=>{
  const admin=loadAdminImages();
  admin.db.products=[
    {id:1,name:'Cũ',active:true,total_stock:22,created_at:'2026-12-09'},
    {id:2,name:'Hết',active:true,total_stock:0,created_at:'2026-10-01'},
    {id:3,name:'Mới',active:true,total_stock:40,created_at:'2026-09-01'},
    {id:4,name:'Đã tắt',active:false,total_stock:99,created_at:'2026-11-01'},
    {id:5,name:'Sắp hết',active:true,total_stock:3,created_at:'2026-08-01'},
    {id:6,name:'Hết gần đây',active:true,total_stock:0},
    {id:7,name:'Đã tắt gần đây',active:false,total_stock:0},
  ];
  const ids = () => Array.from(admin.filteredProducts.value,p=>p.id);
  assert.deepEqual(ids(),[5,3,1,6,2,7,4]);
  admin.db.products[0].name='Đã sửa'; assert.deepEqual(ids(),[5,3,1,6,2,7,4]);
  admin.productSearch.value='sp0003'; assert.deepEqual(ids(),[3]);
  admin.db.inventory=[{id:31,product_id:3,sku:'SKU-003-BLK',stock:40,active:true}];
  admin.productSearch.value='sku-003-blk'; assert.deepEqual(ids(),[3]);
  admin.productSearch.value=''; admin.filterProductState.value='low'; assert.deepEqual(ids(),[5]);
  admin.filterProductState.value='out'; assert.deepEqual(ids(),[6,2]);
  admin.filterProductState.value='inactive'; assert.deepEqual(ids(),[7,4]);
  assert.equal(admin.formatProductCode(10000),'SP10000');
  assert.equal(admin.formatProductCode(null),'');
});

test('catalog forms validate sizes inline, including inactive duplicates and normalized half sizes',async()=>{
  const admin=loadAdminImages();admin.db.sizes=[{id:1,name:'40',standard:'EU',active:false},{id:2,name:'7.5',standard:'US',active:true}];
  admin.openForm('sizes');assert.equal(admin.formFields.value.some(f=>f.key==='sort_order'),false);
  admin.formModal.data.name='40.00';admin.touchFormField('name');assert.match(admin.formFieldError('name'),/đã tồn tại/);
  admin.formModal.data.name='7,50';admin.formModal.data.standard='US';assert.match(admin.formFieldError('name'),/đã tồn tại/);
  admin.formModal.data.name='7.25';assert.match(admin.formFieldError('name'),/bước/);
  admin.formModal.data.name='8';assert.equal(admin.formFieldError('name'),'');
  admin.formModal.data.name='';await admin.saveForm();assert.match(admin.formFieldError('name'),/Vui lòng/);assert.equal(admin.formModal.open,true);
  admin.openForm('sizes',admin.db.sizes[0]);admin.touchFormField('name');assert.equal(admin.formFieldError('name'),'');
  admin.requestCloseForm();assert.equal(admin.formModal.open,false);
  admin.openForm('sizes');admin.formModal.data.name='41';admin.requestCloseForm();assert.equal(admin.formModal.open,true);assert.equal(admin.formModal.discardConfirm,true);assert.equal(admin.formModal.data.name,'41');
});

test('batch price and stock affect only new rows and remain independent across additions',()=>{
  const admin=loadAdminImages();admin.openProductForm();admin.db.sizes=[{id:3,name:'42',standard:'EU',active:true},{id:4,name:'43',standard:'EU',active:true}];
  admin.productForm.colors=[{id:1,name:'Black',variants:[{id:11,size_id:1,price:100000,stock:2,active:true},{id:12,size_id:2,price:200000,stock:3,active:true}]}];
  const color=admin.productForm.colors[0],rows=color.variants,addition=admin.variantAddition(color);
  assert.equal(addition.price,'');Object.assign(addition,{size_ids:[3],price:300000,stock:4});assert.equal(admin.addPendingVariants(0),true);
  rows[2].price=350000;Object.assign(addition,{size_ids:[4],price:400000,stock:5});assert.equal(admin.addPendingVariants(0),true);
  addition.price=900000;addition.stock=99;
  assert.deepEqual(Array.from(rows,v=>v.price),[100000,200000,350000,400000]);
  assert.deepEqual(Array.from(rows,v=>v.stock),[2,3,4,5]);
  assert.equal(admin.removeDraftVariant(0,rows[2]),true);assert.equal(rows.length,3);
  assert.deepEqual(Array.from(admin.availableSizesForColor(color),s=>s.id),[3]);
  assert.equal(rows[2].price,400000);assert.equal(rows[2].stock,5);
});

test('invalid batch fields and stale sizes reject the entire addition without changing saved rows',()=>{
  const admin=loadAdminImages();admin.openProductForm();admin.db.sizes=[{id:1,name:'40',standard:'EU',active:true},{id:2,name:'41',standard:'EU',active:true}];
  admin.productForm.colors=[{id:1,name:'Black',variants:[{id:11,size_id:1,size:'40',price:100000,stock:4,active:false}]}];
  const color=admin.productForm.colors[0],saved=JSON.stringify(color.variants),addition=admin.variantAddition(color);
  addition.size_ids=[2];
  for(const [key,values] of Object.entries({price:['',0,-1,Infinity,1e12+1],stock:['',-1,1.5,1e6+1]})) {
    for(const value of values) {
      Object.assign(addition,{price:200000,stock:0,[key]:value});assert.equal(admin.addPendingVariants(0),false);
      assert.ok(admin.variantAdditionFieldError(color,key));assert.equal(JSON.stringify(color.variants),saved);
    }
  }
  Object.assign(addition,{price:200000,stock:0,size_ids:[1,2]});assert.equal(admin.addPendingVariants(0),false);
  assert.match(admin.variantAdditionFieldError(color,'sizes'),/đã có/);assert.equal(JSON.stringify(color.variants),saved);
  assert.deepEqual(Array.from(addition.size_ids),[2]);
  addition.size_ids=[2];admin.db.sizes[1].active=false;assert.equal(admin.addPendingVariants(0),false);assert.equal(JSON.stringify(color.variants),saved);
  assert.equal(addition.size_ids.length,0);
  admin.db.sizes[1].active=true;addition.size_ids=[2];assert.equal(admin.addPendingVariants(0),true);assert.equal(color.variants[1].stock,0);assert.equal(color.variants[1].active,true);
});

test('pending sizes must be added before saving and parent state stays separate from stock',()=>{
  const admin=loadAdminImages();admin.db.sizes=[{id:1,name:'40',standard:'EU',active:true}];
  admin.openProductForm();admin.productForm.name='Shoe';admin.productForm.category_id=1;admin.productForm.colors=[{name:'Black',variants:[]}];
  const color=admin.productForm.colors[0],addition=admin.variantAddition(color);
  Object.assign(addition,{size_ids:[1],price:200000,stock:0});admin.requestSaveProduct();
  assert.equal(admin.confirmModal.open,false);assert.match(admin.variantAdditionFieldError(color,'sizes'),/Thêm biến thể/);
  admin.productForm.active=false;assert.equal(admin.addPendingVariants(0),true);assert.equal(color.variants[0].active,false);
  admin.requestSaveProduct();assert.equal(admin.confirmModal.mode,'save-product');
  admin.setColorActive(0,false);assert.ok(admin.productForm.colors[0].variants.every(v=>!v.active));
  admin.productForm.active=true;
  admin.setColorActive(0,true);assert.ok(admin.productForm.colors[0].variants.every(v=>v.active));
  assert.equal(color.variants[0].stock,0);
});

test('variant size edit prevents duplicates and changes only the selected row',()=>{
  const admin=loadAdminImages();admin.db.sizes=[{id:1,name:'40',standard:'EU',active:true},{id:2,name:'41',standard:'EU',active:true},{id:3,name:'7.5',standard:'UK',active:true}];
  admin.openProductForm();admin.productForm.colors=[{name:'Black',variants:[{id:11,size_id:1,size:'40',standard:'EU',sku:'STABLE',stock:8,price:400000},{id:12,size_id:2,size:'41',standard:'EU',stock:2,price:500000}]}];
  const row=admin.productForm.colors[0].variants[0];admin.changeVariantSize(0,row,2);assert.equal(row.size_id,1);
  admin.changeVariantSize(0,row,3);assert.equal(row.size_id,3);assert.equal(row.standard,'UK');assert.equal(row.size,'7.5');assert.equal(row.sku,'STABLE');assert.equal(row.stock,8);assert.equal(row.price,400000);assert.equal(admin.productForm.colors[0].variants[1].size_id,2);
});

test('inactive variants retain prices in edit and detail and batch defaults do not change them',()=>{
  const admin=loadAdminImages();admin.db.colors=[{id:1,name:'Black'}];
  const p={id:22,name:'Shoe',price:0,active:true,colors:[{id:1,name:'Black'}],variants:[{id:11,color_id:1,color:'Black',size_id:1,size:'40',price:400000,stock:8,active:false}]};
  admin.db.products=[p];admin.openProductForm(p);assert.equal(admin.productForm.colors[0].variants[0].price,400000);assert.equal(admin.productForm.colors[0].addition.stock,0);assert.equal(admin.productForm.colors[0].addition.price,400000);
  assert.equal(admin.productPriceLabel(p),admin.formatPrice(400000));
  admin.productForm.colors[0].addition.price='';assert.equal(admin.productForm.colors[0].variants[0].price,400000);
});

test('product eye dialog has no editable controls, parent SKU placeholder or edit action',()=>{
  const source=fs.readFileSync(path.join(root,'src/views/admin/pages/ProductsPage.vue'),'utf8');
  const detail=source.slice(source.indexOf('v-if="productDetailModal.open"'),source.indexOf('</template>'));
  assert.doesNotMatch(detail,/<input|<select|<textarea|openProductForm|toggleVariantStatus|SKU cha|Chưa thiết lập/);
  assert.match(detail,/productPriceLabel\(productDetailModal.product\)/);
  const variants=fs.readFileSync(path.join(root,'src/views/admin/components/ProductVariantsEditor.vue'),'utf8');
  assert.doesNotMatch(variants,/Bỏ chọn tất cả|Chọn tất cả|Hoàn tác chọn kích cỡ|same_price/);
  assert.match(variants,/Tồn mỗi biến thể mới/);
});

test('each admin page owns its heading without a duplicate route or calendar bar', () => {
  const admin = path.join(root, 'src/views/admin');
  const layout = fs.readFileSync(path.join(admin, 'AdminLayout.vue'), 'utf8');
  assert.doesNotMatch(layout, /admin-route-bar|admin-breadcrumb|admin-date|todayLabel|hasOwnPageHeading/);
  for (const file of fs.readdirSync(path.join(admin, 'pages')).filter(name => name.endsWith('Page.vue'))) {
    const source = fs.readFileSync(path.join(admin, 'pages', file), 'utf8');
    const template = parse(source).descriptor.template.content;
    assert.match(template, /<header[^>]+admin-page-head/, file);
    assert.equal((template.match(/<h1\b/g) || []).length, 1, file);
  }
});

test('product list groups the image, name and code in the same cell',()=>{
  const source=fs.readFileSync(path.join(root,'src/views/admin/pages/ProductsPage.vue'),'utf8');
  const {descriptor}=parse(source);
  const list=descriptor.template.content.split('<!-- FORM THÊM/SỬA -->')[0];
  const headings=Array.from(list.matchAll(/<th\b[^>]*>([^<]+)<\/th>/g),m=>m[1].trim());
  assert.deepEqual(headings,['Sản phẩm','Khoảng giá','Tồn kho','Trạng thái','Thao tác']);
  const identity = list.match(/<td class="catalog-identity">([\s\S]*?)<\/td>/)[1];
  assert.match(identity, /p\.image_url/);
  assert.match(identity, /p\.name/);
  assert.match(identity, /p\.code \|\| formatProductCode\(p\.id\)/);
  assert.match(list, /openProductDetail\(p\)/);
  assert.match(list, /openProductForm\(p\)/);
  assert.match(list, /toggleProductStatus\(p,/);
  assert.equal(list.includes('p.description'),false);
  assert.match(list,/colspan="5"/);
  assert.doesNotMatch(list,/catalog-sequence|index \+ 1/);assert.match(list,/p\.id/);
  assert.match(source,/productDetailModal\.product\.description/);
});

test('POS displays the individual variant price and omits inactive variants',()=>{
  const admin=loadAdminImages();admin.db.products=[{id:1,name:'Shoe',price:100000,active:true}];
  admin.db.inventory=[{id:11,product_id:1,color:'Black',size:'40',price:250000,stock:2,active:true},{id:12,product_id:1,color:'Black',size:'41',price:350000,stock:3,active:false}];
  assert.equal(admin.posVariants.value.length,1);assert.equal(admin.posVariants.value[0].price,250000);
});

test('revenue uses recognition dates, local whole-day bounds, all orders, and consistent channel totals', () => {
  const admin = loadAdminRealtime({}, undefined, load('src/services/revenue.js'));
  const paid = { status: 'Đã nhận hàng', payment_status: 'Đã thanh toán', is_counted_as_revenue: 1, total: 100000, date: '2026-09-01T12:00:00' };
  admin.db.orders = Array.from({ length: 125 }, (_, id) => admin.mapOrder({ ...paid, id, channel: 'Offline', payment_confirmed_at: '2026-10-01T00:15:00' }));
  admin.db.orders.push(admin.mapOrder({ ...paid, id: 126, channel: 'Online', revenue_eligible_date: '2026-10-01T23:59:59.999', historical_refund_amount: 20000 }));
  admin.db.orders.push(admin.mapOrder({ ...paid, id: 127, channel: 'Online', revenue_eligible_date: '2026-10-02T00:00:00' }));
  admin.db.orders.push(admin.mapOrder({ ...paid, id: 128, channel: 'Offline', payment_confirmed_at: '2026-10-01T12:00:00', is_counted_as_revenue: '0' }));
  admin.db.orders.push(admin.mapOrder({ ...paid, id: 129, channel: 'Offline', payment_confirmed_at: '2026-10-01T12:00:00', status: 'Đã hủy' }));
  admin.dateRange.value = 'custom';
  admin.customRange.from = admin.customRange.to = '2026-10-01';
  assert.equal(admin.ordersInRange.value.length, 0);
  assert.equal(admin.statRevenue.value, 12580000);
  assert.equal(admin.paymentRevenueSummary.value.pos, 12500000);
  assert.equal(admin.paymentRevenueSummary.value.online, 80000);
  assert.equal(admin.paymentRevenueSummary.value.total, admin.statRevenue.value);
  for (const [mode, key] of [['day', '2026-10-01'], ['month', '2026-10'], ['year', '2026']]) {
    admin.revenuePeriod.value = mode;
    assert.equal(admin.revenueByPeriod.value[0].period, key);
    assert.equal(admin.revenueByPeriod.value[0].total, admin.statRevenue.value);
  }
  assert.equal(admin.localDateKey(new Date(2026, 9, 1, 0, 15)), '2026-10-01');
});

test('best sellers have independent day/month/year filters, product IDs and net fulfilled quantities', () => {
  const admin = loadAdminRealtime();
  admin.db.products = [{ id: 1, name: 'Cùng tên', brand: 'Nike' }, { id: 2, name: 'Cùng tên', brand: 'Adidas' }];
  const order = (id, date, status, productId, quantity, returned = 0) => admin.mapOrder({ id, date, status, products: [{ product_id: productId, name: 'Cùng tên', quantity, historical_returned_quantity: returned }] });
  admin.db.orders = [order(1, '2026-10-01T09:00:00', 'Đã nhận hàng', 1, 6, 2), order(2, '2026-10-02T09:00:00', 'Đã giao hàng thành công', 2, 3), order(3, '2026-09-01T09:00:00', 'Đã nhận hàng', 1, 2), order(4, '2026-10-01T09:00:00', 'Chờ xác nhận', 1, 99), order(5, '2026-10-01T09:00:00', 'Đã hủy', 1, 99)];
  admin.dateRange.value = 'custom';
  admin.customRange.from = admin.customRange.to = '2020-01-01';
  admin.topProductsPeriod.value = 'day'; admin.topProductsDate.value = '2026-10-01';
  assert.equal(admin.topProductsList.value.length, 1); assert.equal(admin.topProductsList.value[0].quantity, 4);
  admin.topProductsPeriod.value = 'month'; admin.topProductsMonth.value = '2026-10';
  assert.equal(admin.topProductsList.value.length, 2);
  assert.equal(admin.topProductsList.value[0].brand, 'Nike'); assert.equal(admin.topProductsList.value[1].brand, 'Adidas');
  admin.topProductsPeriod.value = 'year'; admin.topProductsYear.value = 2026;
  assert.equal(admin.topProductsList.value[0].quantity, 6);
});

test('fresh orders update revenue even when a catalog API fails; failed order reads keep the previous snapshot', async () => {
  let failOrders = false;
  const admin = loadAdminRealtime({ fetch: async url => ({
    ok: !String(url).endsWith('/brands') && !(failOrders && String(url).endsWith('/orders')),
    status: 503, headers: { get: () => 'application/json' },
    json: async () => String(url).endsWith('/orders') && !failOrders ? [{ id: 1, date: '2026-10-01T10:00:00', status: 'Đã nhận hàng', payment_status: 'Đã thanh toán', channel: 'Offline', is_counted_as_revenue: 1, total: 200000 }] : [],
  }) }, undefined, load('src/services/revenue.js'));
  await admin.fetchAllData();
  assert.equal(admin.statRevenue.value, 200000);
  assert.equal(admin.ordersLoadError.value, '');
  const old = admin.db.orders;
  failOrders = true; await admin.refreshOrders();
  assert.equal(admin.db.orders, old);
  assert.ok(admin.ordersLoadError.value);
});

test('POS has products, prices and stock while orders are pending or unavailable', async () => {
  const requests = [];
  let failOrders;
  const admin = loadAdminRealtime({ fetch: async url => {
    const path = new URL(url).pathname;
    requests.push(path);
    if (path === '/api/orders') return new Promise(resolve => {
      failOrders = () => resolve({ ok: false, status: 503, json: async () => ({}) });
    });
    const data = {
      '/api/products': [{ id: 1, name: 'Shoe', price: 100000 }],
      '/api/inventory': [{ id: 11, product_id: 1, size: '40', stock: 3, price: 350000 }],
    };
    return { ok: true, headers: { get: () => 'application/json' }, json: async () => data[path] || [] };
  } });
  const all = admin.fetchAllData();
  assert.equal(await admin.fetchCatalog(), true);
  assert.equal(admin.isLoading.value, true);
  assert.equal(admin.catalogReady.value, true);
  assert.equal(admin.posVariants.value[0].price, 350000);
  assert.equal(admin.posVariants.value[0].stock, 3);
  failOrders();
  await all;
  assert.ok(admin.ordersLoadError.value);
  assert.equal(admin.catalogError.value, '');
  assert.equal(admin.posVariants.value.length, 1);
  for (const path of ['/api/products', '/api/inventory', '/api/variantDiscounts']) {
    assert.equal(requests.filter(url => url === path).length, 1);
  }
});

test('a failed catalog refresh keeps the last complete set until retry succeeds', async () => {
  let broken = '/inventory', stock = 2;
  const admin = loadAdminRealtime({ fetch: async url => {
    if (broken && url.endsWith(broken)) return { ok: false, status: 503, json: async () => ({}) };
    const data = url.endsWith('/products') ? [{ id: 1, name: 'Shoe ' + stock }]
      : url.endsWith('/inventory') ? [{ id: 11, product_id: 1, size: '40', stock, price: 350000 }] : [];
    return { ok: true, headers: { get: () => 'application/json' }, json: async () => data };
  } });
  assert.equal(await admin.fetchCatalog(), false);
  assert.equal(admin.catalogReady.value, false);
  assert.ok(admin.catalogError.value);
  broken = '';
  assert.equal(await admin.fetchCatalog(), true);
  stock = 7;
  for (broken of ['/products', '/inventory', '/variantDiscounts']) {
    assert.equal(await admin.fetchCatalog(), false);
    assert.equal(admin.catalogLoading.value, false);
    assert.ok(admin.catalogError.value);
    assert.equal(admin.db.products[0].name, 'Shoe 2');
    assert.equal(admin.db.inventory[0].stock, 2);
  }
  broken = '';
  assert.equal(await admin.fetchCatalog(), true);
  assert.equal(admin.catalogError.value, '');
  assert.equal(admin.apiErrors.value.length, 0);
  assert.equal(admin.db.products[0].name, 'Shoe 7');
  assert.equal(admin.db.inventory[0].stock, 7);
});

test('direct POS entry releases the shared initial loading overlay even when its background load starts first', async () => {
  const admin = loadAdminRealtime({ fetch: async () => ({ ok: true, headers: { get: () => 'application/json' }, json: async () => [] }) });
  const background = admin.fetchAllData(true);
  const layout = admin.fetchAllData();
  assert.equal(background, layout);
  await layout;
  assert.equal(admin.isLoading.value, false);
});

test('an older full refresh cannot overwrite orders from a newer event refresh', async () => {
  const pending = [];
  const admin = loadAdminRealtime({ fetch: async url => String(url).endsWith('/orders')
    ? new Promise(resolve => pending.push(resolve))
    : { ok: true, headers: { get: () => 'application/json' }, json: async () => [] } });
  const response = total => ({ ok: true, headers: { get: () => 'application/json' }, json: async () => [{ id: 1, date: '2026-10-01T10:00:00', total }] });
  const old = admin.fetchAllData(true);
  const recent = admin.refreshOrders();
  pending[1](response(500000)); await recent;
  pending[0](response(100000)); await old;
  assert.equal(admin.db.orders[0].total, 500000);
});

test('customer cancellation blocks repeated submits, updates immediately after success, and retains failed drafts', async () => {
  const orders = load('src/stores/orderStore.js', { './authStore': { getCurrentUser: () => ({ id_user: 1 }) }, '../services/apiClient': { API_BASE_URL: '/api' } });
  orders.orderState.orders = [{ id: 'SV1', serverId: 1, userId: 1, status: 'CONFIRMED', payment_status: 'Đã thanh toán' }];
  let finish, requests = 0, reject = false;
  const page = load('src/views/MyOrders.vue', {
    '../components/StoreIllustration.vue': {},
    'vue-router': { useRouter: () => ({ currentRoute: vue.ref({ query: {} }) }) },
    '../stores/orderStore': { ...orders, loadOrders: async () => [] },
    '../stores/uiStore': { notify() {} },
    '../services/apiClient': { api: { put: () => { requests++; return reject ? Promise.reject(new Error('Đơn đã chuyển sang giao hàng')) : new Promise(resolve => { finish = resolve; }); } } },
    '../services/addressService': { addressBookApi: {}, vietnamAddressApi: {} },
    '../components/OrderStatusIcon.vue': {},
  }, { document: { activeElement: { focus() {} } } }, ['handleCancel', 'submitCancel', 'closeCancelModal', 'cancelModal']);
  page.handleCancel(orders.orderState.orders[0]); page.cancelModal.reason = 'Đổi kích cỡ';
  const pending = page.submitCancel(); await page.submitCancel(); page.closeCancelModal();
  assert.equal(requests, 1); assert.equal(page.cancelModal.open, true); assert.equal(orders.orderState.orders[0].status, 'CONFIRMED');
  finish({ success: true }); await pending;
  assert.equal(page.cancelModal.open, false); assert.equal(orders.orderState.orders[0].status, 'CANCELLED');
  assert.equal(orders.orderState.orders[0].payment_status, 'Chờ hoàn tiền');
  orders.orderState.orders[0].status = 'CONFIRMED'; reject = true;
  page.handleCancel(orders.orderState.orders[0]); page.cancelModal.reason = 'Giữ lý do này'; await page.submitCancel();
  assert.equal(page.cancelModal.open, true); assert.equal(page.cancelModal.submitting, false);
  assert.equal(page.cancelModal.reason, 'Giữ lý do này'); assert.ok(page.cancelModal.error);
  assert.equal(orders.orderState.orders[0].status, 'CONFIRMED');
});

test('order queue partitions all nonterminal orders from completed and cancelled history', () => {
  const { isOrderInProgress } = load('src/services/orderQueue.js');
  const active = ['Chờ xác nhận', 'Đã xác nhận', 'Đang vận chuyển', 'Giao hàng thất bại', 'Về kho', 'Yêu cầu trả hàng', 'unknown'];
  const closed = ['Đã giao hàng thành công', 'Đã nhận hàng', 'Hoàn tất', 'COMPLETED', 'Đã hủy', 'cancelled', 'Đã hoàn tất trả hàng'];
  for (const status of active) assert.equal(isOrderInProgress({ status }), true, status);
  for (const status of closed) assert.equal(isOrderInProgress({ status }), false, status);
  assert.equal(isOrderInProgress({ status: 'Đã giao hàng thành công', active_return_count: 1 }), true);
  assert.equal(isOrderInProgress({ status: 'Đã hủy', pending_refund_amount: 500000 }), true);
  const admin = loadAdminRealtime();
  admin.db.orders = [...active, ...closed].map((status, i) => ({ id: i + 1, status, created_at: new Date(2026, 10, i + 1).toISOString() }));
  assert.equal(admin.incompleteOrdersCount.value, active.length);
  const page = load('src/views/admin/pages/PaymentsPage.vue', {
    '../adminStore': { ...admin, paymentChannelOrders: vue.computed(() => admin.db.orders) },
  }, {}, ['displayedOrders', 'queueView']);
  assert.deepEqual(Array.from(page.displayedOrders.value, order => order.status), active);
  page.queueView.value = 'ALL';
  assert.deepEqual(Array.from(page.displayedOrders.value, order => order.status), [...active, ...closed]);
  page.queueView.value = 'HISTORY';
  assert.deepEqual(Array.from(page.displayedOrders.value, order => order.status), closed);
  admin.db.orders[0].status = 'Đã giao hàng thành công';
  assert.equal(page.displayedOrders.value.length, closed.length + 1);
  assert.equal(admin.incompleteOrdersCount.value, active.length - 1);
});

test('order details show the current channel, item quantity, subtotal and refund data', () => {
  const admin = loadAdminRealtime();
  const props = vue.reactive({ order: admin.mapOrder({
    id: 18, channel: 'Online', status: 'Chờ xác nhận', note: '  Gọi trước khi đến  ',
    shippingFee: 30000, discount: 50000, total: 1850000,
    products: [{ quantity: 2, price: 645000 }, { quantity: 1, price: 580000 }],
  }) });
  const panel = load('src/views/admin/components/OrderDetail.vue', {
    '../adminStore': admin,
  }, { defineProps: () => props, defineEmits() {} },
  ['itemCount', 'subtotal', 'online', 'actions', 'hasRefund', 'hasBreakdown', 'history']);
  assert.equal(props.order.note, 'Gọi trước khi đến');
  assert.equal(panel.itemCount.value, 3);
  assert.equal(panel.subtotal.value, 1870000);
  assert.equal(panel.online.value, true);
  assert.equal(panel.hasBreakdown.value, true);
  assert.equal(panel.hasRefund.value, false);
  assert.deepEqual(Array.from(panel.actions.value, a => a.key), ['cancel', 'confirm']);
  props.order = admin.mapOrder({ id: 19, channel: 'Offline', status: 'Đã nhận hàng',
    payment_method: 'Tiền mặt', cash_given: 200000, total: 150000, refunded_amount: 30000 });
  assert.equal(panel.actions.value.length, 0);
  assert.equal(panel.online.value, false);
  assert.equal(panel.hasBreakdown.value, false);
  assert.equal(panel.hasRefund.value, true);
  assert.equal(panel.history.value.some(step => step.key === 'shipping'), false);
});

test('order search matches the visible code, unaccented names and phone within one channel', () => {
  const admin = loadAdminRealtime();
  const sample = { date:'2026-12-18T12:00:00', customer_name:'Đặng Minh Tú', customer_phone:'0900000002' };
  admin.db.orders = [
    { ...sample, id:81, channel:'Online', order_code:'SGVN26121800081X0' },
    { ...sample, id:82, channel:'Offline' },
    { id:83, channel:'Online', date:sample.date, customer_name:'Hà Anh' },
  ];
  for (const query of ['sgvn26121800081x0', '  dang minh tu ', '0900000002', '81']) {
    admin.paymentSearch.value = query;
    assert.deepEqual(Array.from(admin.paymentChannelOrders.value, o => o.id), [81], query);
  }
  admin.paymentSearch.value = admin.getTrackingCode(admin.db.orders[2]);
  assert.deepEqual(Array.from(admin.paymentChannelOrders.value, o => o.id), [83]);
});

test('order filters respect the displayed status, dates, channel and explicit queue selection', async () => {
  const admin = loadAdminRealtime();
  admin.db.orders = [
    { id:5, channel:'Online', status:'Đã xác nhận', date:'2026-12-17T10:00:00' },
    { id:4, channel:'Online', status:'Chờ xác nhận', date:'2026-12-18T10:00:00' },
    { id:3, channel:'Online', status:'Đã nhận hàng', date:'2026-12-18T12:00:00' },
    { id:2, channel:'Offline', status:'Đã nhận hàng', date:'2026-12-18T14:00:00' },
  ];
  const page = load('src/views/admin/pages/PaymentsPage.vue', { '../adminStore': admin }, {},
    ['displayedOrders', 'queueView', 'statusFilter', 'queues', 'selectChannel']);
  const ids = () => Array.from(page.displayedOrders.value, order => order.id);
  assert.deepEqual(ids(), [5, 4]);
  page.queueView.value = 'ALL';
  assert.deepEqual(ids(), [3, 4, 5]);
  page.statusFilter.value = 'Hoàn thành';
  assert.deepEqual(ids(), [3]);
  assert.equal(page.queues.value.ACTIVE.length, 0);
  assert.equal(page.queues.value.HISTORY.length, 1);
  page.selectChannel('Offline');
  await vue.nextTick();
  assert.equal(page.statusFilter.value, '');
  assert.equal(page.queueView.value, 'ALL');
  assert.deepEqual(ids(), [2]);
  admin.db.orders.push({ id:6, channel:'Offline', status:'Chờ xác nhận', date:'2026-12-18T13:00:00' });
  await vue.nextTick();
  assert.deepEqual(ids(), [2, 6]);
});

test('customer delivery and historical received orders synchronize without a receipt action', () => {
  const store = load('src/stores/orderStore.js', {
    './authStore': { getCurrentUser: () => ({ id_user: 1 }) }, '../services/apiClient': { API_BASE_URL: '/api' },
  });
  store.reconcileOrdersFromServer([
    { id: 7, user_id: 1, status: 'Đã giao hàng thành công', payment_status: 'Đã thanh toán', is_counted_as_revenue: true },
    { id: 8, user_id: 1, status: 'Đã nhận hàng', payment_status: 'Đã thanh toán', is_counted_as_revenue: true },
  ]);
  const delivered = store.orderState.orders.find(order => order.serverId === 7);
  const historical = store.orderState.orders.find(order => order.serverId === 8);
  assert.equal(store.getOrderDisplayStatus(delivered), 'DELIVERED');
  assert.equal(store.getOrderDisplayStatus(historical), 'RECEIVED');
  assert.equal(delivered.isCountedAsRevenue, true);
  assert.equal(store.getCustomerOrderDisplayStatus(historical), 'DELIVERED');
  assert.equal(store.getCustomerOrderStatusLabel(historical), 'Đã giao');
  assert.equal('confirmReceived' in store, false);
  const page = load('src/views/MyOrders.vue', {
    '../components/StoreIllustration.vue': {}, '../components/OrderStatusIcon.vue': {},
    'vue-router': { useRouter: () => ({ currentRoute: vue.ref({ query: {} }) }) },
    '../stores/orderStore': { ...store, loadOrders: async () => [] },
    '../stores/uiStore': { notify() {} },
    '../services/apiClient': { api: {} }, '../services/addressService': { addressBookApi: {}, vietnamAddressApi: {} },
  }, {}, ['filtered', 'statusFilter', 'customerStatuses']);
  page.statusFilter.value = 'DELIVERED';
  assert.equal(page.filtered.value.length, 2);
  assert.ok(page.customerStatuses.every(status => !['RECEIVED', 'COMPLETED'].includes(status.key)));
  const source = fs.readFileSync(path.join(root, 'src/views/MyOrders.vue'), 'utf8');
  assert.doesNotMatch(source, /receiveModal|submitReceive|REVENUE_HOLD_DAYS|daysUntilRevenue/);
});

test('customer orders track the requested order and support unaccented product names and pasted codes', async () => {
  const store = load('src/stores/orderStore.js', { './authStore': { getCurrentUser: () => ({ id_user: 1 }) } });
  const currentRoute = vue.ref({ query: { orderId: '17' } });
  store.reconcileOrdersFromServer([
    { id: 18, user_id: 1, status: 'PENDING', created_at: '2026-12-20', products: [{ name: 'Giày bóng rổ' }] },
    { id: 17, user_id: 1, status: 'SHIPPING', created_at: '2026-12-19', tracking_code: 'SGVN17', products: [{ name: 'Giày chạy bộ' }] },
  ]);
  const view = load('src/views/MyOrders.vue', {
    'vue-router': { useRouter: () => ({ currentRoute }) },
    '../stores/orderStore': store,
    '../stores/uiStore': {}, '../services/apiClient': {}, '../services/addressService': {},
  }, {}, ['expanded', 'filtered', 'search', 'statusFilter', 'clearFilters']);
  assert.equal(view.expanded.value, 'SV17');
  assert.equal(view.filtered.value[0].serverId, 17);
  view.search.value = '#sgvn17';
  assert.equal(view.filtered.value.length, 1);
  assert.equal(view.filtered.value[0].serverId, 17);
  view.search.value = 'giay bong ro';
  assert.equal(view.filtered.value[0].serverId, 18);
  view.statusFilter.value = 'SHIPPING';
  assert.equal(view.filtered.value.length, 0);
  view.clearFilters();
  currentRoute.value.query = {};
  await vue.nextTick();
  assert.equal(view.expanded.value, null);
  assert.equal(view.filtered.value[0].serverId, 18);
  assert.equal(view.filtered.value.length, 2);
});

test('completed payment orders use the same green badge for API codes and Vietnamese labels', () => {
  const admin = loadAdminRealtime();
  const theme = fs.readFileSync(path.join(root, 'src/views/admin/admin-theme.css'), 'utf8');
  assert.match(theme, /\.order-pill--complete\s*\{[^}]*var\(--admin-success-soft\)[^}]*var\(--admin-success-ink\)/);
  for (const status of ['COMPLETED', 'completed', ' Hoàn thành ', 'Hoàn tất', 'Đã nhận hàng', 'RECEIVED']) {
    const order = admin.mapOrder({ id: 1, status });
    assert.equal(order.status, 'Đã nhận hàng');
    assert.equal(admin.getOrderStatusPill(order).label, 'Hoàn thành');
    assert.equal(admin.getOrderStatusPill(order).cls, 'order-pill--complete');
    assert.equal(admin.getOrderStatusPill({ status }).cls, 'order-pill--complete');
    assert.equal(admin.getOrderActions(order).some(action => action.next === 'Đang vận chuyển'), false);
  }
  assert.equal(admin.getOrderStatusPill({ status: 'Đã giao hàng thành công' }).label, 'Hoàn thành');
  assert.equal(admin.getOrderStatusPill({ status: 'Đã giao hàng thành công' }).cls, 'order-pill--complete');
  for (const status of ['Chờ xác nhận', 'Đã xác nhận', 'Đang vận chuyển', 'Đã hủy', 'Yêu cầu trả hàng']) {
    assert.notEqual(admin.getOrderStatusPill({ status }).cls, 'order-pill--complete');
  }
});

function loadAdminRealtime(globals = {}, getToken = () => 'admin-token', revenue = { recognizedOrderRevenue: () => 0 }) {
  return load('src/views/admin/adminStore.js', {
    '@/services/checkoutAttempt': {},
    '@/services/revenue': revenue,
    '@/services/posCustomer': { validatePosCustomer: () => ({ ok: true, name: '', phone: '', message: '' }) },
    '@/stores/authStore': { currentUser: vue.ref(null), isEmployee:vue.ref(false), logout() {} },
    '@/services/apiClient': { API_BASE_URL: 'http://localhost:5000/api', getToken },
    '@/stores/orderStore': load('src/stores/orderStore.js', {
      './authStore': { getCurrentUser: () => null },
      '../services/apiClient': { API_BASE_URL: '/api' },
    }),
  }, {
    setTimeout,
    clearTimeout,
    AbortController,
    TextDecoder,
    ...globals,
  });
}

test('dashboard trend and status count all orders, including cancellations and legacy received orders', () => {
  const admin = loadAdminRealtime();
  admin.db.orders = [
    { date: '2025-10-08T08:00:00', status: 'Đã nhận hàng' },
    { date: '2025-10-08T09:00:00', status: 'Đã giao hàng thành công' },
    { date: '2025-10-08T12:00:00', status: 'Đã hủy' },
    { date: '2025-11-01T10:00:00', status: 'Đã hoàn tất trả hàng' },
  ];

  const daily = admin.buildTrendData();
  assert.deepEqual([...daily.labels], ['2025-10-08', '2025-11-01']);
  assert.deepEqual([...daily.data], [3, 1]);
  admin.setTrendMode('month');
  assert.deepEqual([...admin.buildTrendData().labels], ['2025-10', '2025-11']);
  assert.equal(admin.buildTrendData().data.reduce((sum, count) => sum + count, 0), admin.statOrders.value);
  const status = admin.buildOrderStatusData();
  assert.deepEqual([...status.labels], ['Đã giao hàng thành công', 'Đã hủy', 'Đã hoàn tất trả hàng']);
  assert.deepEqual([...status.data], [2, 1, 1]);
  assert.notEqual(status.colors[1], status.colors[2]);
  admin.setRange('custom');
  Object.assign(admin.customRange, { from: '2025-11-01', to: '2025-11-01' });
  assert.deepEqual([...admin.buildTrendData().data], [1]);
});

test('dashboard revenue range and total use the recognition date, including the last day', () => {
  const admin = loadAdminRealtime({}, undefined, load('src/services/revenue.js'));
  const order = { status: 'Đã giao hàng thành công', payment_status: 'Đã thanh toán', is_counted_as_revenue: true, total: 300000 };
  admin.db.orders = [
    { ...order, date: '2025-10-01T10:00:00', revenue_eligible_at: '2025-10-08T23:59:59' },
    { ...order, date: '2025-10-02T10:00:00', revenue_eligible_at: '2025-10-09T00:00:00' },
  ];
  assert.match(admin.revenueRangeLabel.value, /^Từ 08\/10\/2025 đến /);
  admin.setRange('custom');
  Object.assign(admin.customRange, { from: '2025-10-08', to: '2025-10-08' });
  assert.equal(admin.statOrders.value, 0);
  assert.equal(admin.statRevenue.value, 300000);
  assert.equal(admin.revenueRangeLabel.value, 'Từ 08/10/2025 đến 08/10/2025');
});

test('coupon availability respects its start, expiry and remaining uses', () => {
  const { couponType, couponStatus } = load('src/services/coupons.js');
  const now = new Date('2025-10-08T14:00:00');
  const coupon = { active: true, discount_type: 'Phần trăm', start_date: '2025-10-08T00:00:00', expiry: '2025-10-08T23:59:59', limit: 2, used: 1 };
  assert.equal(couponType(coupon), 'percent');
  assert.equal(couponStatus(coupon, now), 'available');
  assert.equal(couponStatus({ ...coupon, start_date: '2025-10-08T14:00:01' }, now), 'upcoming');
  assert.equal(couponStatus({ ...coupon, active: 0 }, now), 'inactive');
  assert.equal(couponStatus({ ...coupon, expiry: '2025-10-08T13:59:59' }, now), 'expired');
  assert.equal(couponStatus({ ...coupon, used: 2 }, now), 'exhausted');
  assert.equal(couponStatus({ IsActive: 1, UsageLimit: 0 }, now), 'exhausted');
});

test('a POS connection failure keeps the selected pending invoice and customer draft', async () => {
  const calls=[];
  const admin=loadAdminRealtime({fetch:async url=>{calls.push(url);throw Error('offline');}});
  admin.posCartId.value=123;
  admin.activePosOrder.value.customer_name='Draft customer';
  assert.equal(await admin.loadPosCart(),false);
  assert.equal(admin.posCartId.value,123);
  assert.equal(admin.activePosOrder.value.customer_name,'Draft customer');
  assert.equal(calls.length,1);
});

test('inventory fallback keeps variant prices and inactive state from products',async()=>{
  const admin=loadAdminRealtime({fetch:async url=>({ok:true,headers:{get:()=> 'application/json'},json:async()=>String(url).endsWith('/products')?[{id:1,name:'Shoe',active:true,price:100000,variants:[{id:11,size:'7.5',standard:'UK',color:'Black',price:350000,stock:3,active:false,version:2}]}]:[]})});
  await admin.fetchAllData();
  assert.equal(admin.db.inventory[0].price,350000);
  assert.equal(admin.db.inventory[0].standard,'UK');
  assert.equal(admin.db.inventory[0].active,false);
  assert.equal(admin.posVariants.value.length,0);
});

test('admin read timeout releases loading and preserves the last complete snapshot', async () => {
  const timers = [];
  const requests = [];
  const admin = loadAdminRealtime({
    setTimeout(callback, delay) { timers.push({ callback, delay }); return timers.length; },
    clearTimeout() {},
    fetch(url, options) {
      requests.push(url);
      if (url.endsWith('/orders')) return new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      });
      return Promise.resolve({ ok: true, headers: { get: () => 'application/json' }, json: async () => [] });
    },
  });
  const oldOrders = [{ id: 7, customer_name: 'Existing order' }];
  admin.db.orders = oldOrders;
  const preservedOrders = admin.db.orders;
  const pending = admin.fetchAllData();
  assert.equal(admin.isLoading.value, true);
  assert.equal(timers[0].delay, 15000);
  timers[0].callback();
  await pending;
  assert.equal(admin.isLoading.value, false);
  assert.equal(admin.db.orders, preservedOrders);
  assert.match(admin.apiErrors.value.find(error => error.path === '/orders').message, /phản hồi quá lâu/);
  assert.equal(requests.filter(url => url.endsWith('/orders')).length, 1);
});

test('admin read honors caller cancellation and clears its timeout', async () => {
  let cleared = false;
  const caller = new AbortController();
  const admin = loadAdminRealtime({
    setTimeout() { return 123; },
    clearTimeout(id) { cleared = id === 123; },
    fetch(url, options) {
      return new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      });
    },
  });
  const pending = admin.api('/orders', { signal: caller.signal });
  caller.abort();
  assert.equal(await pending, null);
  assert.equal(cleared, true);
});

test('failed delivery offers reship or warehouse cancellation without a damage workflow', () => {
  const admin=loadAdminImages();const options=admin.getDeliveryFailureOptions();
  assert.equal(options.length,2);assert.equal(options[0].next,'Giao hàng thất bại');assert.equal(options[1].warehouseReturn,true);
  const order={status:'Giao hàng thất bại',payment_method:'COD'};
  assert.equal(admin.getOrderActions(order).some(a=>a.key==='reship'),true);assert.equal(admin.getOrderActions(order).some(a=>a.warehouseReturn),true);
  assert.equal(loadAdminImages(vue.ref(true)).getOrderActions(order).some(a=>a.warehouseReturn),false);
  assert.equal(admin.getOrderActions({...order,stock_issue_status:'LOST_IN_TRANSIT'}).length,0);
  const source=fs.readFileSync(path.join(root,'src/views/admin/pages/PaymentsPage.vue'),'utf8');
  assert.doesNotMatch(source,/AfterSalesPanel|Kiểm nhận & tiền hoàn|afterSalesPanel/);
});

test('marking a retryable failure holds stock and allows reshipping', async () => {
  const admin=loadAdminRealtime({fetch:async()=>({ok:true,status:200,headers:{get:()=> 'application/json'},json:async()=>({success:true,stock_deducted:false})})});
  const order={id:9,status:'Đang vận chuyển',payment_method:'COD',products:[],stock_restored_at:null};
  await admin.runOrderAction(order,admin.getDeliveryFailureOptions().find(a=>a.key==='retry_delivery'));
  assert.equal(order.status,'Giao hàng thất bại');assert.equal(order.stock_restored_at,null);
  assert.equal(admin.getOrderActions(order).some(a=>a.key==='reship'),true);
});

test('printed invoice uses ShoeGroup data, accurate totals, and no decorative tracking QR', () => {
  const admin = loadAdminImages();
  const mapped = admin.mapOrder({
    id: 9,
    total: 3075000,
    shippingFee: 75000,
    discount: 0,
    products: [],
  });
  assert.equal(mapped.shipping_fee, 75000);
  assert.equal(mapped.discount, 0);

  const source = fs.readFileSync(path.join(root, 'src/stores/admin/receipt.js'), 'utf8');
  const invoiceSource = source.slice(source.indexOf('export const SHOP_INFO'));
  assert.match(invoiceSource, /name:\s*"SHOEGROUP"/);
  assert.doesNotMatch(invoiceSource, /DVTD BASEBALL CAP SHOP|benmnhat@gmail\.com|160 Cao Lỗ|api\.qrserver\.com|alt='QR'/);
  assert.doesNotMatch(invoiceSource, /<th class='c'>Trạng thái<\/th>/);
});

test('admin background merge updates order address in place for an open detail view', () => {
  const admin = loadAdminRealtime();
  const oldOrder = {
    id: 7,
    customer_address: 'Địa chỉ cũ',
    address_id: 11,
    customer_name: 'Tên cũ',
    customer_phone: '0901000000',
    address_changed: false,
    products: [],
    _history: [],
    isExpanded: true,
  };
  const freshOrder = {
    ...oldOrder,
    customer_address: 'Địa chỉ mới',
    address_id: 22,
    customer_name: 'Tên mới',
    customer_phone: '0902000000',
    address_changed: true,
    _history: [{ status: 'Chờ xác nhận', note: '[ADDRESS_CHANGED]' }],
    isExpanded: false,
  };

  const merged = admin.mergeOrders([oldOrder], [freshOrder]);
  assert.equal(merged[0], oldOrder);
  assert.equal(merged[0].customer_address, 'Địa chỉ mới');
  assert.equal(merged[0].address_id, 22);
  assert.equal(merged[0].customer_name, 'Tên mới');
  assert.equal(merged[0].customer_phone, '0902000000');
  assert.equal(merged[0].address_changed, true);
  assert.equal(merged[0].isExpanded, true);
});

test('refreshOrders fetches only orders and keeps the open detail reference live', async () => {
  const requests = [];
  const fetch = async (url, options) => {
    requests.push({ url, options });
    return {
      ok: true,
      status: 200,
      headers: { get: name => name.toLowerCase() === 'content-type' ? 'application/json' : '' },
      json: async () => [{
        id: 7,
        created_at: '2026-09-29T09:00:00',
        status: 'Chờ xác nhận',
        total: 500000,
        customer_name: 'Tên mới',
        customer_phone: '0902000000',
        customer_address: 'Địa chỉ mới',
        address_id: 22,
        address_changed: true,
        products: [],
        history: [{ status: 'Chờ xác nhận', note: '[ADDRESS_CHANGED]' }],
      }],
    };
  };
  const admin = loadAdminRealtime({ fetch });
  admin.db.orders = [admin.mapOrder({
    id: 7,
    created_at: '2026-09-29T09:00:00',
    status: 'Chờ xác nhận',
    total: 500000,
    customer_name: 'Tên cũ',
    customer_phone: '0901000000',
    customer_address: 'Địa chỉ cũ',
    address_id: 11,
    address_changed: false,
    products: [],
    history: [],
  })];
  const detailReference = admin.db.orders[0];
  admin.openOrderDetail(detailReference);

  await admin.refreshOrders();

  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'http://localhost:5000/api/orders');
  assert.equal(requests[0].options.cache, 'no-store');
  assert.equal(admin.db.orders[0], detailReference);
  assert.equal(admin.orderDetail.order, detailReference);
  assert.equal(detailReference.customer_address, 'Địa chỉ mới');
  assert.equal(detailReference.address_id, 22);
  assert.equal(detailReference.customer_name, 'Tên mới');
  assert.equal(detailReference.customer_phone, '0902000000');
});

test('admin SSE subscription sends bearer auth, parses order.updated, and aborts cleanly', async () => {
  const bytes = new TextEncoder().encode(
    ': keepalive\r\nevent: connected\r\ndata: {}\r\n\r\n' +
    'event: order.updated\r\ndata: {"orderId":7,"reason":"address_changed"}\r\n\r\n',
  );
  let readCount = 0;
  let request = null;
  const never = new Promise(() => {});
  const fetchStream = async (url, options) => {
    request = { url, options };
    return {
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read: () => readCount++ === 0 ? Promise.resolve({ done: false, value: bytes }) : never,
        }),
      },
    };
  };
  const admin = loadAdminRealtime();
  let resolveOrderEvent;
  const orderEvent = new Promise(resolve => { resolveOrderEvent = resolve; });
  const unsubscribe = admin.subscribeAdminEvents((event) => {
    if (event.type === 'order.updated') resolveOrderEvent(event);
  }, { fetch: fetchStream });

  const event = await orderEvent;
  assert.equal(request.url, 'http://localhost:5000/api/admin/events');
  assert.equal(request.options.headers.Authorization, 'Bearer admin-token');
  assert.equal(request.options.headers.Accept, 'text/event-stream');
  assert.equal(request.options.cache, 'no-store');
  assert.equal(event.data.orderId, 7);
  assert.equal(event.data.reason, 'address_changed');
  unsubscribe();
  assert.equal(request.options.signal.aborted, true);
});

test('admin layout subscribes to order events while retaining polling cleanup', () => {
  const layout = fs.readFileSync(path.join(root, 'src/views/admin/AdminLayout.vue'), 'utf8');
  assert.match(layout, /subscribeAdminEvents\(onAdminEvent\)/);
  assert.match(layout, /event\?\.type !== "order\.updated"/);
  assert.match(layout, /async function refresh\(\)[\s\S]*?await fetchAllData\(true\)/);
  assert.match(layout, /async function syncOrdersFromEvent\(\)[\s\S]*?await refreshOrders\(\)/);
  assert.match(layout, /function onAdminEvent\(event\)[\s\S]*?syncOrdersFromEvent\(\)/);
  assert.match(layout, /const POLL_INTERVAL = 30_000/);
  assert.match(layout, /setInterval\(refresh, POLL_INTERVAL\)/);
  assert.match(layout, /unsubscribeAdminEvents\?\.\(\)/);
});

const imageProduct = () => ({
  id: 1, name: 'Giày thử ảnh', image_url: 'cover-original.png',
  colors: [{ name: 'Đen', image: 'black-original.png' }, { name: 'Trắng', image: 'white-original.png' }],
  variants: [{ id: 11, color: 'Đen', size: '40', stock: 5 }, { id: 12, color: 'Trắng', size: '40', stock: 5 }],
});

test('first variant image updates cover, while cover edits and other variants stay independent', () => {
  const admin = loadAdminImages();
  const saved = imageProduct();
  admin.openProductForm(saved);
  assert.equal(admin.productForm.image_url, 'cover-original.png');
  admin.setColorImage(0, 'black-new.png');
  assert.equal(admin.productForm.image_url, 'black-new.png');
  admin.productForm.image_url = 'cover-custom.png';
  assert.equal(admin.productForm.colors[0].image, 'black-new.png');
  admin.setColorImage(1, 'white-new.png');
  assert.equal(admin.productForm.image_url, 'cover-custom.png');
  admin.openProductForm(JSON.parse(JSON.stringify(admin.productForm)));
  assert.equal(admin.productForm.image_url, 'cover-custom.png');
  assert.equal(admin.productForm.colors[0].image, 'black-new.png');
  assert.equal(saved.colors[0].image, 'black-original.png');
});

test('editing a product restores the selected color id from its saved color name', () => {
  const admin = loadAdminImages();
  admin.db.colors = [
    { id: 7, name: 'Đen', hex: '#000000' },
    { id: 8, name: 'Trắng', hex: '#ffffff' },
  ];

  admin.openProductForm(imageProduct());

  assert.equal(admin.productForm.colors[0].id, 7);
  assert.equal(admin.productForm.colors[0].name, 'Đen');
  assert.equal(admin.productForm.colors[0].hex, '#000000');
  assert.equal(admin.productForm.colors[1].id, 8);
});

test('product variant editor omits variant descriptions and keeps the color selector', () => {
  const source = fs.readFileSync(path.join(root, 'src/views/admin/components/ProductVariantsEditor.vue'), 'utf8');
  assert.doesNotMatch(source, /Mô tả biến thể|Chú thích \(không bắt buộc\)|colorNoteDraft/);
  assert.match(source, /<label for="selected-color">Đổi màu<\/label>/);
  assert.match(source, /<select\s+:value="c\.id"\s+@change="changeColor/);
});

test('device uploads obey the same one-way image rule', async () => {
  const admin = loadAdminImages();
  admin.openProductForm(imageProduct());
  const upload = data => ({ target: { files: [{ type: 'image/png', size: 100, data }] } });
  await admin.onColorImageFile(upload('data:image/png;base64,variant'), 0);
  assert.equal(admin.productForm.image_url, 'data:image/png;base64,variant');
  await admin.onProductImageFile(upload('data:image/png;base64,cover'));
  assert.equal(admin.productForm.image_url, 'data:image/png;base64,cover');
  assert.equal(admin.productForm.colors[0].image, 'data:image/png;base64,variant');
});

test('adding the first color with an image supplies a cover, later colors do not overwrite it', () => {
  const admin = loadAdminImages();
  admin.db.colors = [{ id: 1, name: 'Đen' }, { id: 2, name: 'Trắng' }];
  admin.openProductForm();
  admin.colorDraft.value = 1;
  admin.colorImageDraft.value = 'first.png';
  admin.addColor();
  assert.equal(admin.productForm.image_url, 'first.png');
  admin.colorDraft.value = 2;
  admin.colorImageDraft.value = 'second.png';
  admin.addColor();
  assert.equal(admin.productForm.image_url, 'first.png');
});

test('fixed customer navbar has a matching content offset and one global chat widget', () => {
  const app = fs.readFileSync(path.join(root, 'src/App.vue'), 'utf8');
  const navbar = fs.readFileSync(path.join(root, 'src/components/figma/layout/FigmaNavbar.vue'), 'utf8');
  const home = fs.readFileSync(path.join(root, 'src/views/HomeDisplay.vue'), 'utf8');
  const storefrontCss = fs.readFileSync(path.join(root, 'src/assets/storefront.css'), 'utf8');
  const chromeCss = fs.readFileSync(path.join(root, 'src/assets/storefront-chrome.css'), 'utf8');
  const mainCss = fs.readFileSync(path.join(root, 'src/assets/main.css'), 'utf8');
  assert.match(navbar, /<header[^>]+\bfixed\b[^>]+\btop-0\b/);
  assert.match(app, /<main[^>]+store-main[^>]*>/);
  assert.match(storefrontCss, /\.storefront \.store-main\s*\{\s*padding-top:\s*var\(--sg-header-height\)/);
  assert.match(mainCss, /--sg-header-height:\s*68px/);
  assert.match(chromeCss, /\.storefront-header\s*\{[^}]*height:\s*var\(--sg-header-height\)/);
  assert.match(chromeCss, /\.storefront\s*\{\s*--sg-header-height:\s*105px/);
  assert.doesNotMatch(app, /<ZaloChat/);
  assert.equal((navbar.match(/<ZaloChat\b[^>]*\/>/g) || []).length, 1);
  assert.match(navbar, /class="store-nav-actions"[\s\S]*<ZaloChat v-if="route\.name !== 'order-success'"\s*\/>/);
  assert.equal((home.match(/<ZaloChat\s*\/>/g) || []).length, 0);
});

test('search suggestions and catalog matching normalize the same product fields', () => {
  const { catalogSearchText, normalizeCatalogText } = load('src/utils/catalogSearch.js');
  const product = {
    name: 'Giày chạy bộ đế nhẹ',
    brand: 'ShoeGroup',
    category: 'Chạy bộ',
    material: 'Vải lưới',
    colors: [{ name: 'Đỏ' }, { color_label: 'Xanh dương' }],
  };
  const query = catalogSearchText(product);
  for (const term of ['GIAY CHAY BO', 'đế nhẹ', 'VẢI LƯỚI', 'ĐỎ', 'xanh duong', 'shoegroup']) {
    assert.ok(query.includes(normalizeCatalogText(term)), term);
  }
  assert.equal(catalogSearchText({ name: 'Giày' }), 'giay');
});

test('product detail uses the shared responsive picker without Bootstrap utilities', () => {
  const detail = fs.readFileSync(path.join(root, 'src/views/ProductDetail.vue'), 'utf8');
  const picker = fs.readFileSync(path.join(root, 'src/components/ProductPicker.vue'), 'utf8');
  assert.match(detail, /<ProductPicker/);
  assert.match(picker, /grid-template-columns/);
  assert.match(detail, /Sản phẩm liên quan/);
  assert.match(picker, /Chọn kích cỡ/);
  assert.doesNotMatch(picker,/Chọn size \(UK\)/);
  assert.doesNotMatch(detail, /\b(container-fluid|spinner-border|d-flex|flex-column|col-lg-\d+|row g-\d+|w-100|text-danger|text-muted|bi bi-)\b/);
});

function variantTools() {
  return load('src/composables/useProductVariants.js', {
    '../services/variantSize': load('src/services/variantSize.js'),
  })
}

test('changing color synchronizes image, price, stock and payload without selecting an arbitrary size', () => {
  const { normalizeProduct, useProductVariants } = variantTools()
  const product = vue.ref(normalizeProduct({ id: 12, preview_id: 2,
    colors: [{ name:'Blue', image:'blue.jpg' }, { name:'White', image:'white.jpg' }],
    variants: [
      { id:1, color:'Blue', size:46, standard:'EU', price:10000, stock:1 },
      { id:2, color:'White', size:41, standard:'EU', price:300000, stock:2 },
      { id:3, color:'Blue', size:40, standard:'EU', price:10000, stock:0 },
      { id:4, color:'White', size:46, standard:'EU', price:300000, stock:5, active:false },
    ] }))
  const picker = useProductVariants(product)
  assert.equal(product.value.cover, 'white.jpg')
  assert.equal(picker.selectedSize.value, null)
  assert.equal(picker.buildCartPayload(), null)
  assert.deepEqual([...picker.availableSizes.value], ['EU 40','EU 41','EU 46'])
  assert.equal(picker.sizeStock('EU 46'),0)
  picker.selectSize('EU 41')
  assert.equal(picker.buildCartPayload().color.image,'white.jpg')
  assert.equal(picker.currentPrice.value.value,300000)
  picker.selectColor(picker.colors.value[0])
  assert.equal(picker.selectedSize.value,null)
  picker.selectSize('EU 40')
  assert.equal(picker.buildCartPayload(),null)
  picker.selectSize('EU 46')
  const payload = picker.buildCartPayload()
  assert.equal(payload.variantId,1)
  assert.equal(payload.product.price,10000)
  assert.equal(payload.color.image,'blue.jpg')
  assert.equal(payload.size.standard,'EU')
  assert.equal(payload.size.size_name,'46')
})

test('customer size selection separates US and UK and keeps the raw size and exact variant in checkout',()=>{
  const { useProductVariants } = variantTools();
  const product = vue.ref(null);
  const detail = { product, ...useProductVariants(product) };
  detail.product.value={id:1,price:100000,variants:[{id:11,color:'Black',size:'7.5',standard:'US',price:200000,stock:2},{id:12,color:'Black',size:'7.5',standard:'UK',price:350000,stock:3}]};
  detail.selectedColor.value={name:'Black'};
  assert.deepEqual(Array.from(detail.availableSizes.value),['US 7.5','UK 7.5']);
  detail.selectedSize.value='UK 7.5';
  assert.equal(detail.selectedVariant.value.id,12);
  assert.equal(detail.sizeStock('UK 7.5'),3);
  const payload=detail.buildCartPayload();
  assert.equal(payload.variantId,12);assert.equal(payload.size.size_name,'7.5');assert.equal(payload.product.price,350000);
});

test('login password visibility uses an accessible inline eye icon', () => {
  const login = fs.readFileSync(path.join(root, 'src/views/LoginView.vue'), 'utf8');
  assert.match(login, /<button\s+[\s\S]*?type="button"[\s\S]*?class="eye"/);
  assert.match(login, /:aria-label="showPwd \? 'Ẩn mật khẩu' : 'Hiện mật khẩu'"/);
  assert.match(login, /:aria-pressed="showPwd"/);
  assert.match(login, /:title="showPwd \? 'Ẩn mật khẩu' : 'Hiện mật khẩu'"/);
  assert.match(login, /<svg\s+v-if="!showPwd"[^>]+class="eye-icon"/);
  assert.match(login, /<svg\s+v-else[^>]+class="eye-icon"/);
  assert.doesNotMatch(login, /icon-eye(?:-slash)?/);
});

test('registration password visibility uses an accessible inline eye icon', () => {
  const register = fs.readFileSync(path.join(root, 'src/views/RegisterView.vue'), 'utf8');
  assert.match(register, /<button\s+[\s\S]*?type="button"[\s\S]*?class="eye"/);
  assert.match(register, /:aria-label="showPwd \? 'Ẩn mật khẩu' : 'Hiện mật khẩu'"/);
  assert.match(register, /:aria-pressed="showPwd"/);
  assert.match(register, /<svg\s+v-if="!showPwd"[^>]+class="eye-icon"/);
  assert.match(register, /<svg\s+v-else[^>]+class="eye-icon"/);
  assert.doesNotMatch(register, /icon-eye(?:-slash)?/);
});

test('reset-password interface uses consistent inline SVG icons', () => {
  const reset = fs.readFileSync(path.join(root, 'src/views/ResetPasswordView.vue'), 'utf8');
  assert.match(reset, /class="fp-ic"[\s\S]*?<svg[^>]+class="auth-icon auth-icon-lg"/);
  assert.match(reset, /<svg\s+v-if="!showPwd"[^>]+class="auth-icon eye-icon"/);
  assert.match(reset, /<svg\s+v-else[^>]+class="auth-icon eye-icon"/);
  assert.match(reset, /:aria-label="showPwd \? 'Ẩn mật khẩu' : 'Hiện mật khẩu'"/);
  assert.match(reset, /class="fp-back"[\s\S]*?<svg[^>]+class="auth-icon back-icon"/);
  assert.doesNotMatch(reset, /<i\s+class="icon/);
});

test('account lock controls preserve an active administrator', () => {
  const accountDb = vue.reactive({ accounts: [] });
  const signedIn = vue.ref({ id_user: 1, role_id: 1 });
  const accounts = load('src/views/admin/pages/AccountsPage.vue', {
    '../components/ActivityStatus.vue': {},
    '../adminStore': {
      db: accountDb,
      openForm() {},
      getRoleBadgeClass() { return ''; },
      roleName() { return ''; },
      toggleAccountLock() {},
      apiWrite: async () => ({ ok: true }),
    },
    '../../../stores/authStore': { currentUser: signedIn },
  }, {}, ['activeAdminCount', 'canToggleAccountLock']);

  const primaryAdmin = { id: 1, role_id: 1, active: true };
  const otherAdmin = { id: 2, role_id: 1, active: true };
  const customer = { id: 3, role_id: 2, active: true };

  accountDb.accounts = [primaryAdmin, customer];
  assert.equal(accounts.activeAdminCount.value, 1);
  assert.equal(accounts.canToggleAccountLock(primaryAdmin), false);
  assert.equal(accounts.canToggleAccountLock(customer), true);

  accountDb.accounts = [primaryAdmin, otherAdmin, customer];
  assert.equal(accounts.activeAdminCount.value, 2);
  assert.equal(accounts.canToggleAccountLock(primaryAdmin), false);
  assert.equal(accounts.canToggleAccountLock(otherAdmin), true);

  const lockedAdmin = { ...otherAdmin, active: false };
  accountDb.accounts = [primaryAdmin, lockedAdmin, customer];
  assert.equal(accounts.activeAdminCount.value, 1);
  assert.equal(accounts.canToggleAccountLock(lockedAdmin), true);

  const source = fs.readFileSync(path.join(root, 'src/views/admin/pages/AccountsPage.vue'), 'utf8');
  assert.match(source, /v-if="canToggleAccountLock\(account\)"/);
});

test('POS walk-in customers never become synthetic login accounts', () => {
  const server = fs.readFileSync(path.join(root, '../backend/legacy-express/server.js'), 'utf8');
  const admin = fs.readFileSync(path.join(root, 'src/stores/admin/data.js'), 'utf8');
  assert.doesNotMatch(server, /@walkin\.local/);
  assert.match(server, /UserID:\s*null[\s\S]*is_walkin:\s*true/);
  assert.match(admin, /is_walkin:\s*Boolean\(c\.IsWalkIn \?\? c\.is_walkin\)/);
  const state = loadAdminRealtime();
  state.setPosCustomerType('Có tài khoản');
  state.pickPosCustomer({ id: 7, name: 'Khách lẻ', phone: '0901111111', is_walkin: true });
  assert.equal(state.activePosOrder.value.customer_id, null);
});

test('the account form refreshes the saved phone and protects unsaved edits', async () => {
  const actor = { id_user: 15, email: 'test@example.test', full_name: 'Khách thử', phone: '' };
  let serverPhone = '0900000011';
  const reads = [], writes = [];
  const api = {
    get: async (url) => {
      reads.push(url);
      return { id_user: actor.id_user, phone: serverPhone };
    },
    put: async (url, body) => {
      writes.push(body);
      return { user: { ...actor, full_name: body.name, phone: body.phone ?? serverPhone } };
    },
  };
  const auth = load('src/stores/authStore.js', { '../services/apiClient': { api, setToken() {}, clearToken() {} } });
  auth.authState.currentUser = { ...actor };
  const listeners = new Map();
  const document = {
    visibilityState: 'visible',
    addEventListener: (name, listener) => listeners.set(name, listener),
    removeEventListener: (name) => listeners.delete(name),
  };
  const scope = vue.effectScope();
  try {
    const view = scope.run(() => load('src/views/AccountView.vue', {
      'vue-router': { useRoute: () => ({ query: {} }), useRouter: () => ({}) },
      '../stores/authStore': auth,
      '../stores/uiStore': { notify() {} },
      '../stores/cartStore': {},
      '../services/addressService': {},
      '../services/apiClient': { api },
    }, { document }, ['profile', 'saveProfile']));
    await new Promise(setImmediate);
    assert.deepEqual(reads, ['/accounts/me/phone']);
    assert.equal(view.profile.phone, '0900000011');

    view.profile.full_name = 'Tên đang sửa';
    view.profile.phone = '0900000013';
    serverPhone = '0900000012';
    listeners.get('visibilitychange')();
    await new Promise(setImmediate);
    assert.equal(auth.currentUser.value.phone, '0900000012');
    assert.equal(view.profile.full_name, 'Tên đang sửa');
    assert.equal(view.profile.phone, '0900000013');

    view.profile.phone = auth.currentUser.value.phone;
    await view.saveProfile();
    assert.equal(Object.hasOwn(writes[0], 'phone'), false);
    assert.equal(writes[0].name, 'Tên đang sửa');
  } finally {
    scope.stop();
  }
  assert.equal(listeners.size, 0);
});

test('home hero serializes rapid navigation and resets clones without animation', () => {
  const home = fs.readFileSync(path.join(root, 'src/views/HomeDisplay.vue'), 'utf8');
  assert.match(home, /const isHeroAnimating = ref\(false\)/);
  assert.match(home, /if \(isHeroAnimating\.value \|\| !isTransitioning\.value\)/);
  assert.match(home, /isTransitioning\.value = false[\s\S]*currentIndex\.value \+=/);
  assert.doesNotMatch(home, /hero-motion-toggle|setInterval\(/);
  assert.doesNotMatch(home, /:inert="i !== currentIndex"/);
  assert.match(home, /:tabindex="i === currentIndex \? 0 : -1"/);
  assert.doesNotMatch(home, /currentIndex\.value\+\+|currentIndex\.value--/);
});

function loadHome(notify = () => {}, { globals = {}, expose = [], router = { push() {} }, apiClient = {} } = {}) {
  return load('src/views/HomeDisplay.vue', {
    '../../img/hero-sneaker-crimson.png': 'hero-sneaker-crimson.png',
    '../../img/hero-runner-crimson.png': 'hero-runner-crimson.png',
    '../../img/hero-court-crimson.png': 'hero-court-crimson.png',
    '../../img/hero-street-crimson.png': 'hero-street-crimson.png',
    '../components/StoreIllustration.vue': {},
    'lucide-vue-next': {},
    'vue-router': { useRouter: () => router },
    '../components/figma/product/FigmaProductCard.vue': {},
    '../components/figma/product/FigmaProductGrid.vue': {},
    '../services/apiClient': { api: apiClient },
    '../stores/uiStore': { notify },
    '../data/homeMedia': { homeMedia: { hero: {}, promo: {}, categories: [] } },
  }, globals, ['categoryCards', 'categoriesFromApi', 'email', 'subscribe', 'subscribing', ...expose]);
}

test('admin avatar uses name initials and excludes role suffixes and punctuation', () => {
  const name = vue.ref('Hải Anh (Admin)');
  const layout = load('src/views/admin/AdminLayout.vue', {
    'vue-router': { useRoute: () => ({ path: '/admin/panel/products', fullPath: '/admin/panel/products', meta: {} }), useRouter: () => ({}) },
    './components/AdminIcon.vue': {}, './components/AdminLogoutModal.vue': {},
    '../../components/BrandLogo.vue': {}, '../../directives/dialogFocus': {},
    '../../stores/authStore': { isEmployee: vue.ref(false) },
    '../../utils/brandLogos': {},
    './adminStore': { getDisplayName: name, isNavOpen: vue.ref(true) },
  }, { window: { innerWidth: 1366 } }, ['initials']);
  for (const [value, expected] of [
    ['Hải Anh (Admin)', 'HA'], ['Nguyễn Hải Anh [Quản trị viên]', 'HA'],
    ['Đỗ Ánh (Admin)', 'ĐÁ'], ['haianh@example.test', 'H'], ['  (Admin)  ', 'SG'],
  ]) {
    name.value = value;
    assert.equal(layout.initials.value, expected, value);
  }
});

function loadHero() {
  const timeouts = new Map(), frames = new Map(), routes = [], captures = new Set();
  let nextTimer = 0, renderedOffset = null;
  const home = loadHome(() => {}, {
    router: { push: route => routes.push(route) },
    globals: {
      document: { hidden: false },
      window: { getComputedStyle: () => ({ transform: renderedOffset == null ? 'none' : `matrix(1,0,0,1,${renderedOffset},0)` }) },
      DOMMatrixReadOnly: class { constructor(value) { this.m41 = Number(value.slice(7, -1).split(',')[4]); } },
      setTimeout: callback => { const id = ++nextTimer; timeouts.set(id, callback); return id; },
      clearTimeout: id => timeouts.delete(id),
      requestAnimationFrame: callback => { const id = ++nextTimer; frames.set(id, callback); return id; },
      cancelAnimationFrame: id => frames.delete(id),
    },
    expose: ['heroSlides', 'currentIndex', 'activeSlide', 'isHeroAnimating', 'isTransitioning', 'isDragging', 'dragMoved', 'trackOffset', 'heroTrack', 'heroViewport', 'slideWidth', 'heroGap', 'onPointerDown', 'onPointerMove', 'onPointerUp', 'onPointerCancel', 'onHeroClickCapture', 'handleSlideClick', 'nextSlide', 'prevSlide', 'handleTransitionComplete'],
  });
  home.heroViewport.value = {
    setPointerCapture: id => captures.add(id),
    hasPointerCapture: id => captures.has(id),
    releasePointerCapture: id => captures.delete(id),
  };
  home.heroTrack.value = { offsetHeight: 560 };
  home.slideWidth.value = 1200;
  const pointer = (x, extra = {}) => ({
    button: 0, isPrimary: true, pointerId: 1, pointerType: 'mouse', clientX: x, clientY: 200,
    target: { closest: () => null }, cancelable: true, preventDefault() {}, ...extra,
  });
  const flushFrames = () => {
    const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback());
  };
  return { home, pointer, captures, routes, frames, timeouts, flushFrames, setRenderedOffset: value => { renderedOffset = value; } };
}

test('hero finishes on the selected slide after a drag interrupts a transition', async () => {
  const { home, pointer } = loadHero();
  home.currentIndex.value = 5;
  home.nextSlide();
  assert.equal(home.currentIndex.value, 6);
  home.onPointerDown(pointer(600));
  home.onPointerMove(pointer(400));
  home.onPointerUp(pointer(400));
  assert.equal(home.currentIndex.value, 7);
  await home.handleTransitionComplete();
  assert.equal(home.isHeroAnimating.value, false);
});

test('hero mouse drag follows the pointer, changes one slide and suppresses its release click', () => {
  const { home, pointer, captures, routes } = loadHero();
  const initialOffset = home.trackOffset.value;
  home.onPointerDown(pointer(600));
  assert.equal(captures.size, 0);
  home.onPointerMove(pointer(430));
  assert.equal(home.trackOffset.value, initialOffset - 170);
  assert.equal(captures.has(1), true);
  home.onPointerUp(pointer(430));
  assert.equal(home.currentIndex.value, 5);
  assert.equal(home.isDragging.value, false);
  assert.equal(home.isHeroAnimating.value, true);
  assert.equal(captures.size, 0);
  home.nextSlide(true);
  assert.equal(home.currentIndex.value, 5);
  let blocked = false;
  home.onHeroClickCapture({ preventDefault() { blocked = true; }, stopPropagation() {} });
  home.handleSlideClick(5, home.heroSlides[1]);
  assert.equal(blocked, true);
  assert.equal(routes.length, 0);
});

test('hero click still navigates and a touch scroll or cancelled drag keeps the current slide', () => {
  const { home, pointer, routes, captures } = loadHero();
  home.onPointerDown(pointer(600));
  home.onPointerUp(pointer(600));
  home.handleSlideClick(4, home.heroSlides[0]);
  assert.equal(routes.length, 1);
  assert.equal(routes[0].path, '/products');
  home.onPointerDown(pointer(600, { pointerType: 'touch' }));
  home.onPointerMove(pointer(610, { pointerType: 'touch', clientY: 360 }));
  assert.equal(captures.size, 0);
  home.onPointerCancel(pointer(610));
  assert.equal(home.currentIndex.value, 4);
  assert.equal(home.isHeroAnimating.value, false);
  home.onPointerDown(pointer(600));
  home.onPointerMove(pointer(400));
  home.onPointerCancel(pointer(400));
  assert.equal(home.currentIndex.value, 4);
  assert.equal(home.isDragging.value, false);
});

test('hero grabs the rendered position during a transition and ignores other pointer ids', () => {
  const { home, pointer, setRenderedOffset } = loadHero();
  home.nextSlide(true);
  const halfway = home.trackOffset.value + 300;
  setRenderedOffset(halfway);
  home.onPointerDown(pointer(600));
  assert.equal(home.trackOffset.value, halfway);
  assert.equal(home.isHeroAnimating.value, false);
  home.onPointerMove(pointer(200, { pointerId: 2 }));
  home.onPointerUp(pointer(200, { pointerId: 2 }));
  assert.equal(home.isDragging.value, true);
  assert.equal(home.trackOffset.value, halfway);
  home.onPointerMove(pointer(520));
  assert.equal(home.trackOffset.value, halfway - 80);
  home.onPointerUp(pointer(520));
  assert.equal(home.currentIndex.value, 6);
});

test('hero clone reset flushes the non-animated position before enabling transitions again', async () => {
  const { home, frames, flushFrames } = loadHero();
  home.currentIndex.value = 8;
  home.isHeroAnimating.value = true;
  let measuredAfterUpdate = false;
  home.heroTrack.value = { get offsetHeight() {
    measuredAfterUpdate = home.currentIndex.value === 4 && home.isTransitioning.value === false;
    return 560;
  } };
  const finished = home.handleTransitionComplete();
  assert.equal(home.currentIndex.value, 4);
  assert.equal(home.isTransitioning.value, false);
  assert.equal(frames.size, 0);
  await finished;
  assert.equal(measuredAfterUpdate, true);
  assert.equal(frames.size, 1);
  assert.equal(home.isHeroAnimating.value, true);
  flushFrames();
  assert.equal(home.isHeroAnimating.value, false);
  assert.equal(home.isTransitioning.value, true);
  home.prevSlide(true);
  await home.handleTransitionComplete();
  flushFrames();
  assert.equal(home.currentIndex.value, 7);
});

test('auth input focus uses its wrapper ring and admin confirmation buttons share the neutral accent', () => {
  const storefront = fs.readFileSync(path.join(root, 'src/assets/storefront.css'), 'utf8');
  const admin = fs.readFileSync(path.join(root, 'src/views/admin/admin-theme.css'), 'utf8');
  assert.match(storefront, /\.in-wrap \.auth-input:focus-visible\s*\{\s*outline: none;\s*box-shadow: none;/);
  assert.match(storefront, /\.in-wrap:focus-within\s*\{\s*border-color: var\(--sg-primary\)/);
  assert.match(admin, /:is\(\.btn-dark, \.btn-primary, \.btn-danger\)\s*\{\s*background: var\(--admin-accent\)/);
  assert.match(admin, /:is\(\.btn-outline-dark, \.btn-outline-danger\)\s*\{\s*background: #fff;[^}]*color: var\(--admin-accent\)/);
  assert.match(admin, /\[role="switch"\]:checked\s*\{\s*background: var\(--admin-success\)/);
});

test('promotion tables follow the shared layout and keep every column labelled on narrow screens', () => {
  const pages = [
    ['DiscountsPage.vue', ['Mã giảm giá', 'Tên chương trình', 'Giá trị', 'Thời gian', 'Trạng thái', 'Thao tác']],
    ['VariantDiscountsPage.vue', ['Sản phẩm', 'Màu áp dụng', 'Giá trị', 'Thời gian', 'Trạng thái', 'Thao tác']],
  ];
  for (const [filename, labels] of pages) {
    const source = fs.readFileSync(path.join(root, 'src/views/admin/pages', filename), 'utf8');
    const template = parse(source).descriptor.template.content;
    const headers = [...template.matchAll(/<th\s[^>]*>([^<]+)<\/th>/g)].map(match => match[1]);
    const cells = [...template.matchAll(/<td\s[^>]*data-label="([^"]+)"/g)].map(match => match[1]);
    assert.match(template, /<table[^>]*class="[^"]*\badmin-data-table\b[^"\n]*"/);
    assert.equal((template.match(/<col(?:\s[^>]*)?>/g) || []).length, labels.length);
    assert.deepEqual(headers, labels, filename);
    assert.deepEqual(cells, labels, filename);
    if (filename === 'VariantDiscountsPage.vue') {
      const product = template.match(/<td [^>]*data-label="Sản phẩm">([\s\S]*?)<\/td>/)[1];
      assert.match(product, /vd\.code/);
      assert.match(product, /getVariantInfo\(vd\)\.image/);
      assert.match(product, /getVariantInfo\(vd\)\.product_name/);
    }
    assert.match(template, new RegExp(`colspan="${labels.length}"`));
    assert.match(template, /class="admin-row-actions"/);
    assert.match(template, /role="switch"/);
  }
});
test('home category counts stay numeric when categories are missing or empty', () => {
  const home = loadHome();
  const training = () => home.categoryCards.value.find(card => card.key === 'training');
  assert.equal(training().count, '0 sản phẩm');
  home.categoriesFromApi.value = [{ id_category: 9, category_name: 'Training', total: 0 }];
  assert.equal(training().count, '0 sản phẩm');
  home.categoriesFromApi.value[0].total = 1;
  assert.equal(training().count, '1 sản phẩm');
  home.categoriesFromApi.value[0].total = 2;
  assert.equal(training().count, '2 sản phẩm');
});
test('newsletter preserves the email when the server cannot accept its request', async () => {
  const notices = [];
  const home = loadHome(notice => notices.push(notice), { apiClient: { post: async () => { throw new Error('Email unavailable'); } } });
  home.email.value = 'invalid'; await home.subscribe();
  assert.equal(notices.at(-1).type, 'warning');
  home.email.value = 'test@example.com'; await home.subscribe();
  assert.equal(notices.at(-1).type, 'error');
  assert.equal(home.email.value, 'test@example.com');
  assert.equal(home.subscribing.value, false);
  assert.equal(notices.some(notice => notice.type === 'success'), false);
});

test('newsletter submits once and clears its field after server acceptance', async () => {
  const notices = [], requests = [];
  let accept;
  const home = loadHome(notice => notices.push(notice), { apiClient: { post: (url, body) => {
    requests.push({ url, email: body.email });
    return new Promise(resolve => { accept = resolve; });
  } } });
  home.email.value = ' member@example.test ';
  const first = home.subscribe();
  await home.subscribe();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/newsletter');
  assert.equal(requests[0].email, 'member@example.test');
  assert.equal(home.subscribing.value, true);
  accept({ success: true, message: 'Request accepted' });
  await first;
  assert.equal(home.email.value, '');
  assert.equal(home.subscribing.value, false);
  assert.equal(notices.at(-1).type, 'success');
});

function loadContact(api, notices) {
  return load('src/views/ContactView.vue', {
    '../services/apiClient': { api },
    '../stores/uiStore': { notify: notice => notices.push(notice) },
  }, {}, ['form', 'submitting', 'handleSubmit']);
}

test('contact form keeps its message on rejection and validates its contact information', async () => {
  const notices = [], requests = [];
  const contact = loadContact({ post: async (url, body) => { requests.push(url); return { success: false, message: 'Email unavailable' }; } }, notices);
  Object.assign(contact.form, { name: 'Customer', contact: 'invalid', message: 'Please help with sizing.' });
  await contact.handleSubmit();
  assert.equal(requests.length, 0);
  assert.equal(notices.at(-1).type, 'warning');
  contact.form.contact = 'customer@example.test';
  await contact.handleSubmit();
  assert.equal(requests[0], '/contact');
  assert.equal(notices.at(-1).type, 'error');
  assert.equal(contact.form.message, 'Please help with sizing.');
  assert.equal(contact.submitting.value, false);
});

test('contact form waits for a real response and prevents duplicate submissions', async () => {
  const notices = [], requests = [];
  let accept;
  const contact = loadContact({ post: (url, body) => {
    requests.push({ url, ...body });
    return new Promise(resolve => { accept = resolve; });
  } }, notices);
  Object.assign(contact.form, { name: ' Customer ', contact: ' 0901234567 ', message: ' Help with sizing. ' });
  const first = contact.handleSubmit();
  await contact.handleSubmit();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].message, 'Help with sizing.');
  assert.equal(contact.submitting.value, true);
  assert.equal(notices.length, 0);
  accept({ success: true, message: 'Accepted' });
  await first;
  assert.equal(contact.form.name, '');
  assert.equal(contact.form.contact, '');
  assert.equal(contact.form.message, '');
  assert.equal(contact.submitting.value, false);
  assert.equal(notices.at(-1).type, 'success');
});
