import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { seedProducts } from '../scripts/products.js';
import { imageMaxBytes } from '../src/config/admin-panel.js';
import { AuditLog } from '../src/models/admin-security.js';
import { CartItem } from '../src/models/cart-item.js';
import { Order } from '../src/models/order.js';
import { Product } from '../src/models/product.js';
import { ReturnRequest } from '../src/models/return-request.js';
import { StockMovement } from '../src/models/stock-movement.js';
import { User } from '../src/models/user.js';
import { createOrPromoteAdministrator } from '../src/services/admin-bootstrap.js';
import { cleanUnusedMedia } from '../src/services/product-media-cleanup.js';
import { createProductMedia } from '../src/services/product-media.js';
import { purgeExpiredProducts, trashRetentionMs } from '../src/services/product-trash.js';
import { makeAdmin, makeBuyer, shopper, startStore } from './store-fixture.js';

const products = '/admin/products';
const send = (method, body, status = 200) => ({ method, body, status });
const remove = (sku, status = 204) => send('DELETE', { sku }, status);
const record = (slug, fields = {}) => {
  const { _id, ...source } = seedProducts[0];
  return { ...source, slug, sku: slug.toUpperCase(), productType: 'diecast', ...fields };
};

test('owners manage product Trash and responsive gallery uploads', async (t) => {
  const localDirectory = await mkdtemp(join(tmpdir(), 'apaar-product-media-'));
  t.after(() => rm(localDirectory, { recursive: true, force: true }));
  const options = { localDirectory, cloud: null };
  const origin = await startStore(t, {}, { productMedia: options });
  const admin = await makeAdmin(origin);

  await t.test(
    'Sharp writes responsive WebPs and the API enforces image count, bytes and type',
    async () => {
      const image = await sharp({
        create: { width: 1200, height: 800, channels: 4, background: '#f80' },
      })
        .png()
        .toBuffer();
      const upload = (raw, type = 'image/png', status = 201) =>
        admin('/admin/media/image', {
          method: 'POST',
          raw,
          status,
          headers: { 'Content-Type': type },
        });
      await upload(Buffer.alloc(imageMaxBytes + 1), 'image/png', 413);
      await upload(image, 'image/gif', 415);
      await upload(Buffer.from('invalid'), 'image/png', 400);
      const { url } = (await upload(image)).value;
      const canonical = basename(url);
      assert.match(canonical, /-w1200\.webp$/);
      for (const width of [320, 640, 1200]) {
        const metadata = await sharp(
          await readFile(
            join(localDirectory, canonical.replace(/-w1200(?=\.webp$)/, '-w' + width)),
          ),
        ).metadata();
        assert.equal(metadata.width, width);
        assert.equal(metadata.format, 'webp');
      }

      const gallery = record('gallery-item', {
        images: [url, ...Array.from({ length: 7 }, (_, index) => '/photo-' + index + '.jpg')],
      });
      await admin(
        products,
        send('POST', { ...gallery, images: [...gallery.images, '/ninth.jpg'] }, 400),
      );
      await admin(products, send('POST', gallery, 201));
      const images = [gallery.images[1], gallery.images[0]];
      const imageAlts = ['Side view', 'Primary before reorder'];
      const { value } = await admin(
        products + '/gallery-item',
        send('PATCH', { images, imageAlts }),
      );
      assert.deepEqual(value.images, images);
      assert.deepEqual(value.imageAlts, imageAlts);

      await admin(products, send('POST', record('shared-photo', { images: [url] }), 201));
      await admin(products + '/gallery-item', send('PATCH', { images: [], imageAlts: [] }));
      await cleanUnusedMedia(createProductMedia(options));
      await access(join(localDirectory, canonical));
      await admin(products + '/shared-photo', remove('SHARED-PHOTO'));
      await admin(products + '/trash/shared-photo', remove('SHARED-PHOTO'));
      await cleanUnusedMedia(createProductMedia(options));
      await assert.rejects(access(join(localDirectory, canonical)), { code: 'ENOENT' });
      await assert.rejects(
        access(join(localDirectory, canonical.replace(/-w1200(?=\.webp$)/, '-w320'))),
        { code: 'ENOENT' },
      );
    },
  );

  await t.test(
    'Trash removes buyer references, requires the exact SKU, and restores within 30 days',
    async () => {
      const slug = 'restorable';
      await admin(products, send('POST', record(slug), 201));
      const buyer = await makeBuyer(origin);
      await buyer('/cart/items', send('POST', { slug, quantity: 1 }));
      await buyer('/account/wishlist/' + slug, send('PUT', {}, 204));
      const { _id } = await Product.findOne({ slug });
      assert.equal(await CartItem.countDocuments({ product: _id }), 1);
      await admin(products + '/' + slug, remove('restorable', 400));
      await admin(products + '/' + slug, remove('RESTORABLE'));
      await admin(products + '/' + slug, { status: 404 });
      await buyer('/products/' + slug, { status: 404 });
      assert.equal(await CartItem.countDocuments({ product: _id }), 0);
      assert.equal(await User.countDocuments({ wishlist: slug }), 0);
      assert.equal((await admin(products + '/trash')).value.items[0].slug, slug);
      assert.equal(
        (await admin(products + '/trash/' + slug + '/restore', send('POST', {}))).value.status,
        'published',
      );
      await buyer('/products/' + slug);
      assert.equal(await CartItem.countDocuments({ product: _id }), 0);
      assert.equal(await User.countDocuments({ wishlist: slug }), 0);
      await admin(products + '/' + slug, remove('RESTORABLE'));
      const boundary = new Date(Date.now() - trashRetentionMs);
      await Product.updateOne({ _id }, { $set: { trashedAt: boundary } });
      await admin(products + '/trash/' + slug + '/restore', send('POST', {}, 409));
      assert.equal((await admin(products + '/trash')).value.items.length, 0);
      await purgeExpiredProducts(new Date(+boundary + trashRetentionMs));
      await purgeExpiredProducts(new Date(+boundary + trashRetentionMs));
      assert.equal(await Product.exists({ _id }), null);
      const audit = await AuditLog.find({ target: slug }).select('action after').lean();
      assert.deepEqual(audit.map(({ action }) => action).sort(), [
        'product.created',
        'product.purged',
        'product.restored',
        'product.trashed',
        'product.trashed',
      ]);
      assert.equal(audit.find(({ action }) => action === 'product.purged').after.automatic, true);
    },
  );

  await t.test(
    'history blocks deletion, bulk is atomic, and staff cannot write to Trash',
    async () => {
      const slugs = [
        'ordered-item',
        'returned-item',
        'sold-item',
        'bulk-eligible',
        'bulk-eligible-two',
      ];
      await Product.insertMany(slugs.map((slug) => record(slug)));
      const [ordered, returned, sold] = await Promise.all(
        slugs.slice(0, 3).map((slug) => Product.findOne({ slug })),
      );
      await Order.collection.insertOne({ number: 'historic', items: [{ product: ordered._id }] });
      await ReturnRequest.collection.insertOne({ items: [{ slug: returned.slug }] });
      await StockMovement.create({ product: sold._id, delta: -1, reason: 'sale' });
      for (const slug of slugs.slice(0, 3)) {
        const { value } = await admin(products + '/' + slug, remove(slug.toUpperCase(), 409));
        assert.match(value.message, /Archive/);
      }
      const items = slugs.slice(-2).map((slug) => ({ slug, sku: slug.toUpperCase() }));
      await admin(
        products + '/bulk-delete',
        send('POST', { items: [...items, { slug: sold.slug, sku: sold.sku }] }, 409),
      );
      await admin(
        products + '/bulk-delete',
        send('POST', { items: [...items.slice(0, 1), { ...items[1], sku: 'wrong' }] }, 400),
      );
      assert.equal(
        await Product.countDocuments({ slug: { $in: slugs }, trashedAt: { $ne: null } }),
        0,
      );
      await admin(
        products + '/bulk-status',
        send('PATCH', { slugs: [sold.slug], status: 'archived' }),
      );
      assert.equal((await admin(products + '/' + sold.slug)).value.status, 'archived');

      const { value } = await admin(products + '/bulk-delete', send('POST', { items }));
      assert.equal(value.updated, 2);
      const staff = shopper(origin);
      const email = 'staff-media@example.test';
      const password = 'sample-password';
      await createOrPromoteAdministrator(email, password, 'staff');
      await staff('/auth/admin/login', send('POST', { email, password }));
      await staff(products + '/trash', { status: 403 });
      await staff(products + '/trash/bulk-eligible', remove('BULK-ELIGIBLE', 403));
      await staff(products + '/trash/bulk-eligible/restore', send('POST', {}, 403));
      await staff(products + '/bulk-delete', send('POST', { items }, 403));
      await staff(products + '/' + sold.slug, remove(sold.sku, 403));
    },
  );
});
