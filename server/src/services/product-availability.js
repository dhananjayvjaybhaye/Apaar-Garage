import { Product } from '../models/product.js';
import { publicProductFilter } from '../utils/product-compliance.js';
import { HttpError } from '../utils/http-error.js';

// Touch the product in the same transaction so a concurrent Trash move retries the add.
export async function lockAvailableProduct(slug, session) {
  const product = await Product.findOneAndUpdate(
    { ...publicProductFilter(), slug },
    { $inc: { referenceVersion: 1 } },
    { session, projection: 'stock' },
  ).lean();
  if (!product) throw new HttpError(404, 'Product not found.');
  return product;
}
