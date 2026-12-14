// Mục đích: Kiểm thử dữ liệu khách, bản in hóa đơn và dữ liệu thanh toán tại quầy.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('backend exposes POS receiver data only when every field is valid', () => {
  const { getPosBankTransferConfig } = require('../../backend/legacy-express/src/pos-payment');
  assert.equal(getPosBankTransferConfig({}).configured, false);
  assert.deepEqual(getPosBankTransferConfig({
    POS_BANK_ID: 'VCB',
    POS_BANK_NAME: 'Vietcombank',
    POS_BANK_ACCOUNT_NO: '0123456789',
    POS_BANK_ACCOUNT_NAME: 'Cửa hàng ShoeGroup',
  }), {
    configured: true,
    bankId: 'VCB',
    bankName: 'Vietcombank',
    accountNo: '0123456789',
    accountName: 'CUA HANG SHOEGROUP',
  });
});

test('POS requires a customer name and valid Vietnamese mobile number', async () => {
  const { validatePosCustomer } = await import('../src/services/posCustomer.js');
  const { validatePosCustomerDetails } = require('../../backend/legacy-express/src/pos-customer');

  assert.equal(validatePosCustomer({ customer_name: '', customer_phone: '0901234567' }).ok, false);
  assert.equal(validatePosCustomer({ customer_name: 'Nguyễn An', customer_phone: '' }).ok, false);
  assert.equal(validatePosCustomer({ customer_name: 'Nguyễn An', customer_phone: '0123456789' }).ok, false);
  const account = { customer_type: 'Có tài khoản', customer_name: 'Nguyễn An', customer_phone: '0901234567' };
  assert.equal(validatePosCustomer(account).ok, false);
  assert.equal(validatePosCustomer({ ...account, customer_id: 7 }).ok, true);
  assert.deepEqual(validatePosCustomer({
    customer_name: '  Nguyễn   An  ',
    customer_phone: '090 123 4567',
  }), {
    ok: true,
    name: 'Nguyễn An',
    phone: '0901234567',
    message: '',
  });
  assert.equal(validatePosCustomerDetails({ customerName: '', customerPhone: '0901234567' }).ok, false);
  assert.equal(validatePosCustomerDetails({ customerName: 'Nguyễn An', customerPhone: '0123456789' }).ok, false);
  assert.deepEqual(validatePosCustomerDetails({ customerName: ' Nguyễn  An ', customerPhone: '090 123 4567' }), {
    ok: true,
    name: 'Nguyễn An',
    phone: '0901234567',
  });
});

test('POS invoice uses one scrollable body and keeps its action footer visible', () => {
  const view = fs.readFileSync(path.resolve(__dirname, '../src/views/admin/pages/PosPage.vue'), 'utf8');
  const theme = fs.readFileSync(path.resolve(__dirname, '../src/views/admin/admin-theme.css'), 'utf8');

  assert.match(view, /class="custom-modal-box fade-in-scale pos-invoice-dialog"/);
  assert.match(view, /class="pos-invoice-body"/);
  assert.match(view, /pos-invoice-footer/);
  assert.doesNotMatch(view, /max-height:72vh/);
  assert.match(theme, /\.custom-modal-box\.pos-invoice-dialog[^}]*max-width:\s*500px[^}]*overflow:\s*hidden/);
  assert.match(theme, /\.pos-invoice-body[^}]*overflow-y:\s*auto/);
});

