// Kiểm tra bằng giỏ khách độc lập. Không đăng nhập, tạo đơn hay ghi dữ liệu vào API.
const assert = require('node:assert/strict')
const path = require('node:path')
const os = require('node:os')
const fs = require('node:fs')
const runtime = process.env.CODEX_NODE_MODULES || path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules')
const { chromium } = require(require.resolve('playwright', { paths: [__dirname, runtime] }))
const base = process.env.UI_BASE_URL || 'http://localhost:3000'
const out = process.env.UI_SCREENSHOTS || path.join(os.tmpdir(), 'shoegroup-storefront')
const id = Number(process.env.UI_PRODUCT_ID || 12)
const money = v => Math.round(Number(v)).toLocaleString('vi-VN')

async function run(browser, width) {
  const mobile = width < 600
  const page = await browser.newPage({ viewport: { width, height: mobile ? 844 : 900 }, locale: 'vi-VN', isMobile: mobile, hasTouch: mobile })
  page.setDefaultTimeout(8000)
  const errors = [], calls = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/api/**', route => {
    const req = route.request()
    const url = new URL(req.url())
    if (!['GET','OPTIONS'].includes(req.method())) {
      errors.push('Unexpected write ' + url.pathname)
      return route.abort()
    }
    if (req.method() === 'GET') calls.push(url.pathname)
    return route.continue()
  })
  const shot = async name => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    await page.screenshot({ path: path.join(out, name + '-' + width + '.png'), animations:'disabled' })
  }
  const picker = page.locator('.picker')
  const sizes = picker.locator('.sizes')
  const color = text => picker.getByRole('button', { name:text, exact:true })
  const size = text => sizes.getByRole('button', { name:text, exact:true })
  const add = picker.locator('.actions button').first()
  const label = v => [v.standard,v.size].filter(Boolean).join(' ')
  const detail = await page.request.get(base + '/api/v2/products/' + id)
  assert.ok(detail.ok(), 'Set UI_PRODUCT_ID to a product with two colors and different available sizes')
  const row = await detail.json()
  const available = row.variants.filter(v => v.stock > 0)
  const a = available.find(v => available.some(other => other.color !== v.color &&
    !available.some(x => x.color === other.color && x.size === v.size)))
  assert.ok(a, 'Fixture needs a size offered in one color but missing in another')
  const b = available.find(v => v.color !== a.color && !available.some(x => x.color === v.color && x.size === a.size))
  const facets = await (await page.request.get(base + '/api/v2/products/facets')).json()
  const mixedStandards = new Set(facets.sizes.map(size => size.standard)).size > 1
  const item = page.locator('.shoe-card').filter({hasText:row.name})
  await page.goto(base + '/products')
  await page.locator('.shoe-card').first().waitFor()
  if (mobile) await page.locator('.catalog-filter-toggle').click()
  await page.locator('.catalog-filters summary').filter({hasText:'Kích cỡ'}).click()
  await page.getByRole('button', {name:'Cỡ ' + (mixedStandards ? label(a) : a.size), exact:true}).click()
  await page.locator('.catalog-filters summary').filter({hasText:'Màu sắc'}).click()
  await page.getByRole('checkbox',{name:b.color,exact:true}).check()
  await page.locator('.catalog-results[aria-busy=false]').waitFor()
  assert.equal(await item.count(),0)
  await page.getByRole('checkbox',{name:a.color,exact:true}).check()
  await page.getByRole('checkbox',{name:b.color,exact:true}).uncheck()
  if (mobile) await page.locator('.apply-filters').click()
  await item.locator('.shoe-name').click()
  await picker.waitFor()
  assert.equal(await color(a.color).getAttribute('aria-pressed'),'true')
  assert.ok(await add.isDisabled())
  await size(label(a)).click()
  await color(b.color).click()
  assert.ok(await size(label(a)).isDisabled())
  assert.ok(await add.isDisabled())
  await size(label(b)).click()
  const photo = row.colors.find(c => c.name === b.color).image
  if (photo) assert.equal(await picker.locator('.picture img').getAttribute('src'),photo)
  assert.ok((await picker.locator('.price').innerText()).includes(money(b.sale_price || b.price)))
  if (width === 1440) {
    // Simulate a repriced SKU on the pre-submit GET. No cart line should be created.
    const changed = structuredClone(row)
    const variant = changed.variants.find(v => v.id === b.id)
    variant.price = Number(variant.price) + 1000
    variant.sale_price = 0
    await page.route('**/api/v2/products/' + id, route => route.fulfill({json:changed}), {times:1})
    await add.click()
    await picker.getByRole('alert').waitFor()
    assert.ok(await add.isDisabled())
    assert.equal(await page.locator('.cart-compact-item').count(),0)
    assert.equal(await page.locator('.store-cart-count').count(),0)
    await page.reload()
    await color(b.color).click()
    await size(label(b)).click()
  }
  await shot('chosen')
  const suggestions = page.waitForResponse(r => new URL(r.url()).pathname.endsWith('/api/v2/products/featured'))
  await add.click()
  const cart = page.locator('.cart-compact-item')
  await cart.waitFor()
  assert.ok((await cart.innerText()).includes(label(b) + ' / ' + b.color))
  assert.ok((await cart.innerText()).includes(money(b.sale_price || b.price)))
  if (photo) assert.equal(await cart.locator('img').first().getAttribute('src'),photo)
  const link = new URL(await cart.locator('.cc-name').getAttribute('href'),base)
  assert.equal(link.searchParams.get('color'),b.color)
  await page.locator('.btn-checkout:enabled').waitFor()
  const featured = await suggestions
  assert.ok(featured.ok())
  if ((await featured.json()).data.some(p => p.id !== row.id)) {
    await page.locator('.suggest-img img').first().waitFor()
  }
  await cart.locator('img').first().evaluate(img => img.decode())
  await shot('cart')
  await page.keyboard.press('Escape')
  await page.goBack()
  await item.locator('.shoe-add-to-cart').click()
  await picker.waitFor()
  assert.ok(await add.isDisabled())
  await size(label(a)).click()
  const picture = picker.locator('button.picture')
  const viewer = page.locator('.photo-viewer')
  await picture.click()
  await viewer.waitFor()
  const large = viewer.locator('img')
  await large.evaluate(img => img.decode())
  assert.equal(await large.getAttribute('src'), await picture.locator('img').getAttribute('src'))
  assert.ok(await large.evaluate(img => img.width <= img.naturalWidth && img.height <= img.naturalHeight
    && img.width <= innerWidth && img.height <= innerHeight))
  await page.keyboard.press('Escape')
  await viewer.waitFor({state:'detached'})
  assert.equal(await size(label(a)).getAttribute('aria-pressed'), 'true')
  await picture.click()
  await large.click()
  await viewer.waitFor({state:'detached'})
  await shot('quick')
  await add.click()
  await page.locator('.cart-compact-item').nth(1).waitFor()
  assert.ok((await page.locator('.cart-drawer').innerText()).includes(label(a) + ' / ' + a.color))
  assert.ok(calls.includes('/api/v2/products/stock'))
  assert.equal(calls.filter(path => path === '/api/products').length,0)
  assert.deepEqual(errors,[])
  console.log(width, 'OK', row.name, label(a), a.color, label(b), b.color, 'full catalog reads: 0')
  await page.close()
}

async function main() {
  fs.mkdirSync(out,{recursive:true})
  const browser = await chromium.launch({ channel:'chrome', headless:true })
  try {
    for (const width of [1440, 390, 320]) await run(browser,width)
  } finally { await browser.close() }
}
main().catch(e => { console.error(e); process.exitCode = 1 })
