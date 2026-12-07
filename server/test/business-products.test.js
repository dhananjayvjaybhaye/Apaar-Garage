import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seedProducts } from '../scripts/products.js';
import { address, makeAdmin, makeBuyer, shopper, startStore } from './store-fixture.js';

const [car] = seedProducts;
const productPath = (slug) => '/admin/products/' + slug;
const post = (body, status) => ({ method: 'POST', body, status });
const patch = (body, status) => ({ method: 'PATCH', body, status });
const add = (buyer, slug) => buyer('/cart/items', post({ slug, quantity: 1 }));

test('product editor settings follow GST and preserve optional overrides', async (t) => {
  const origin = await startStore(t);
  const admin = await makeAdmin(origin);
  const settingsPath = '/admin/settings';
  const configPath = '/admin/products/config/editor';
  const previous = (await admin(settingsPath)).value;
  const update = (changes) => admin(settingsPath, { method: 'PUT', body: { ...previous, ...changes } });
  await update({ defaultLowStockThreshold: 8, defaultReturnWindowDays: 21, defaultWarrantyDays: 90 });
  assert.deepEqual((await admin(configPath)).value, {
    gstRegistered: false, defaultLowStockThreshold: 8, defaultReturnWindowDays: 21, defaultWarrantyDays: 90,
  });
  const { gstRatePercent: _gst, hsnCode: _hsn, costPrice: _cost, lowStockThreshold: _stock,
    returnWindowDays: _return, warrantyDays: _warranty, ...sample } = car;
  const product = { ...sample, productType: 'diecast', slug: 'configured-editor', sku: 'CONFIGURED-EDITOR',
    status: 'published', stock: 7, imported: false };
  const created = (await admin('/admin/products', post(product, 201))).value;
  for (const field of ['costPrice', 'lowStockThreshold', 'returnWindowDays', 'warrantyDays'])
    assert.equal(created[field], undefined);
  assert.ok((await admin('/admin/products?stock=low')).value.items.some(({ slug }) => slug === product.slug));
  const edited = (await admin(productPath(product.slug), patch({ lowStockThreshold: 1, returnWindowDays: 0, warrantyDays: 0 }))).value;
  assert.equal(edited.lowStockThreshold, 1);
  assert.equal(edited.returnWindowDays, 0);
  assert.equal(edited.warrantyDays, 0);

  await update({ gstRegistered: true, seller: { ...previous.seller,
    legalName: 'Test Seller', address: '10 Test Street', gstin: '27ABCDE1234F1Z5',
  } });
  const checks = (await admin('/admin/products/checklist', post({ ...product, imported: true }))).value.issues;
  for (const field of ['gstRatePercent', 'hsnCode', 'manufacturerOrImporter'])
    assert.ok(checks.some((issue) => issue.field === field));
});

test('catalog publication and privacy', async (t) => {
  const origin = await startStore(t, {
    GST_REGISTERED: 'true',
    SELLER_NAME: 'Test Seller',
    SELLER_STATE: 'Maharashtra',
    SELLER_ADDRESS: '10 Test Street',
    SELLER_GSTIN: '27ABCDE1234F1Z5',
  });
  const admin = await makeAdmin(origin);
  const newBuyer = () => shopper(origin);
  await t.test(
    'product compliance reports all missing fields and keeps costPrice admin-only',
    async () => {
      const {
        status: _status,
        mrp: _mrp,
        gstRatePercent: _gst,
        hsnCode: _hsn,
        manufacturerName: _name,
        manufacturerAddress: _address,
        ...stockItem
      } = car;
      const draft = {
        ...stockItem,
        slug: 'compliance-test',
        sku: 'TEST-01',
        productType: 'diecast',
        stock: 1,
        costPrice: 123.45,
        ageGradeMin: 8,
      };
      await admin('/admin/products', post(draft, 201));
      const missing = await admin(productPath(draft.slug), patch({ status: 'published' }, 400));
      assert.deepEqual(
        new Set(missing.value.details.map(({ field }) => field)),
        new Set([
          'mrp',
          'gstRatePercent',
          'hsnCode',
          'manufacturerOrImporter',
          'bisCertified',
          'bisLicenceNumber',
        ]),
      );
      await newBuyer()('/products/' + draft.slug, { status: 404 });
      await newBuyer()(productPath(draft.slug), { status: 401 });

      const published = await admin(
        productPath(draft.slug),
        patch({
          status: 'published',
          mrp: draft.price,
          gstRatePercent: 18,
          hsnCode: '9503',
          bisCertified: true,
          bisLicenceNumber: 'TEST-LICENCE',
          importerName: 'Test Importer',
          importerAddress: 'Test Address',
          placeholder: false,
        }),
      );
      assert.equal(published.value.costPrice, 123.45);
      assert.equal((await admin(productPath(draft.slug))).value.costPrice, 123.45);
      await admin('/admin/products', post({ ...draft, slug: 'duplicate-sku' }, 409));

      const buyer = await makeBuyer(origin, { email: 'catalog-buyer@example.test', name: 'Catalog Buyer' });
      await buyer(productPath(draft.slug), { status: 403 });
      const invalidMrp = await admin(productPath(draft.slug), patch({ mrp: draft.price - 1 }, 400));
      assert.equal(invalidMrp.value.details[0].field, 'mrp');
      const responses = [
        await buyer('/products/' + draft.slug),
        await buyer('/products?q=' + encodeURIComponent(draft.name)),
        await add(buyer, draft.slug),
        await buyer('/orders/quote'),
      ];
      assert.ok(responses.every(({ value }) => !JSON.stringify(value).includes('costPrice')));
      const {
        value: { orderNumber },
      } = await buyer('/orders', post({ acceptPolicies: true, address }, 201));
      assert.ok(
        !JSON.stringify((await buyer('/orders/' + orderNumber)).value).includes('costPrice'),
      );
      const former = process.env.NODE_ENV;
      try {
        process.env.NODE_ENV = 'production';
        await buyer('/products/' + car.slug, { status: 404 });
        assert.deepEqual(
          (await buyer('/products')).value.items.map(({ slug }) => slug),
          [draft.slug],
        );
      } finally {
        process.env.NODE_ENV = former;
      }
    },
  );
});
