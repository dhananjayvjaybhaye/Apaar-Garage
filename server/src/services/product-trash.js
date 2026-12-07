import { Product } from '../models/product.js';
import { CartItem } from '../models/cart-item.js';
import { Order } from '../models/order.js';
import { ReturnRequest } from '../models/return-request.js';
import { StockMovement } from '../models/stock-movement.js';
import { User } from '../models/user.js';
import { adminProductPageSize } from '../config/admin-panel.js';
import { HttpError } from '../utils/http-error.js';
import { recordAudit } from './audit.js';
import { enqueueUnusedMedia, productMediaUrls } from './product-media-cleanup.js';
import { transaction } from './transaction.js';

export const trashRetentionMs = 30 * 24 * 60 * 60 * 1000;
export const activeProduct = Object.freeze({ trashedAt: null });
const inTrash = { trashedAt: { $type: 'date' } };
const hasHistory =
  'This product has order, return or sale history. Archive it to keep those records.';
const needsSku = 'Assign a SKU before deleting this product.';

export async function productDeletionReasons(products, session = null) {
  if (!products.length) return [];
  const ids = products.map(({ _id }) => _id);
  const slugs = products.map(({ slug }) => slug);
  const orderFilter = {
    $or: [
      { 'items.product': { $in: ids } },
      { 'items.product': null, 'items.slug': { $in: slugs } },
    ],
  };
  const historyItems = (Model) =>
    Model.aggregate([
      { $match: { $or: [{ 'items.product': { $in: ids } }, { 'items.slug': { $in: slugs } }] } },
      { $unwind: '$items' },
      { $match: orderFilter },
      { $group: { _id: { $ifNull: ['$items.product', '$items.slug'] } } },
    ]).session(session);
  const orderItems = await historyItems(Order);
  const returnItems = await historyItems(ReturnRequest);
  const sales = await StockMovement.aggregate([
    { $match: { product: { $in: ids }, reason: 'sale' } },
    { $group: { _id: '$product' } },
  ]).session(session);
  const history = new Set([...orderItems, ...returnItems, ...sales].map(({ _id }) => String(_id)));
  return products.map(({ _id, slug, sales }) =>
    history.has(String(_id)) || history.has(slug) || sales > 0 ? hasHistory : null,
  );
}

function confirmSku(product, sku, reason) {
  if (reason || !product.sku) throw new HttpError(409, reason ?? needsSku);
  if (!sku || sku !== product.sku) {
    throw new HttpError(400, 'Type the exact SKU to confirm deletion of ' + product.name + '.');
  }
}

async function removeFromAccounts(products, session) {
  await CartItem.deleteMany({ product: { $in: products.map(({ _id }) => _id) } }, { session });
  const slugs = products.map(({ slug }) => slug);
  await User.updateMany(
    { wishlist: { $in: slugs } },
    { $pull: { wishlist: { $in: slugs } } },
    { session },
  );
}

export function trashProducts(entries, audit, now = new Date()) {
  return transaction(async (session) => {
    const products = await Product.find({
      ...activeProduct,
      slug: { $in: entries.map(({ slug }) => slug) },
    })
      .session(session)
      .lean();
    if (products.length !== entries.length)
      throw new HttpError(404, 'Some selected products no longer exist.');
    const confirmations = new Map(entries.map(({ slug, sku }) => [slug, sku]));
    const reasons = await productDeletionReasons(products, session);
    products.forEach((product, index) =>
      confirmSku(product, confirmations.get(product.slug), reasons[index]),
    );
    await Product.updateMany(
      { _id: { $in: products.map(({ _id }) => _id) } },
      {
        $set: { trashedAt: now },
      },
      { session },
    );
    await removeFromAccounts(products, session);
    for (const { slug, sku, status } of products) {
      await recordAudit(
        'product.trashed',
        { ...audit, target: slug, before: { sku, status } },
        session,
      );
    }
    return { updated: products.length };
  });
}

export async function listProductTrash(page, now = new Date()) {
  const visible = { trashedAt: { $gt: new Date(+now - trashRetentionMs) } };
  const [total, products] = await Promise.all([
    Product.countDocuments(visible),
    Product.find(visible)
      .select('slug sku name trashedAt')
      .sort({ trashedAt: -1, _id: -1 })
      .skip((page - 1) * adminProductPageSize)
      .limit(adminProductPageSize)
      .lean(),
  ]);
  return {
    items: products.map(({ slug, sku, name, trashedAt }) => ({
      slug,
      sku,
      name,
      trashedAt,
      expiresAt: new Date(+trashedAt + trashRetentionMs),
    })),
    total,
    page,
    pages: Math.max(1, Math.ceil(total / adminProductPageSize)),
  };
}

export function restoreProduct(slug, audit, settings, now = new Date()) {
  return transaction(async (session) => {
    const product = await Product.findOne({ slug, ...inTrash })
      .session(session)
      .lean();
    if (!product) throw new HttpError(404, 'Product not found in Trash.');
    if (+product.trashedAt + trashRetentionMs <= +now)
      throw new HttpError(409, 'The 30-day restore period has ended.');
    const status =
      product.status === 'published' && !settings.canPublish(product) ? 'hidden' : product.status;
    await Product.updateOne(
      { _id: product._id },
      {
        $unset: { trashedAt: '' },
        ...(status && { $set: { status } }),
      },
      { session },
    );
    await recordAudit('product.restored', { ...audit, target: slug, after: { status } }, session);
    return { slug, status };
  });
}

function purgeProduct(criteria, { sku, audit } = {}) {
  return transaction(async (session) => {
    const product = await Product.findOne(criteria).session(session).lean();
    if (!product) {
      if (audit) throw new HttpError(404, 'Product not found in Trash.');
      return false;
    }
    const [reason] = await productDeletionReasons([product], session);
    if (audit) confirmSku(product, sku, reason);
    if (reason) return false;
    await Product.deleteOne({ _id: product._id }, { session });
    await StockMovement.deleteMany({ product: product._id }, { session });
    await removeFromAccounts([product], session);
    await enqueueUnusedMedia(productMediaUrls(product), session);
    await recordAudit(
      'product.purged',
      {
        ...audit,
        target: product.slug,
        before: { sku: product.sku },
        after: { automatic: !audit },
      },
      session,
    );
    return true;
  });
}

export const deleteTrashedProduct = (slug, sku, audit) =>
  purgeProduct({ slug, ...inTrash }, { sku, audit });

export async function purgeExpiredProducts(now = new Date()) {
  const expired = { trashedAt: { $lte: new Date(+now - trashRetentionMs) } };
  const products = Product.find(expired).select('_id').sort({ trashedAt: 1 }).lean().cursor();
  for await (const { _id } of products) await purgeProduct({ _id, ...expired });
}
