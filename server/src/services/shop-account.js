// Stores account wishlist entries and maps saved addresses to their public shape.
import { User } from '../models/user.js';
import { publicProductFilter } from '../utils/product-compliance.js';
import { Product } from '../models/product.js';
import { HttpError } from '../utils/http-error.js';
import { lockAvailableProduct } from './product-availability.js';
import { writeForAccount } from './account-write.js';

const maximumWishlistItems = 100;

export async function readWishlist(userId) {
  const user = await User.findById(userId).select('wishlist').lean();
  const slugs = user?.wishlist ?? [];
  const visible = new Set(
    await Product.distinct('slug', { ...publicProductFilter(), slug: { $in: slugs } }),
  );
  return slugs.filter((slug) => visible.has(slug));
}

export function addWishlistItem(userId, slug) {
  return writeForAccount(userId, async (session) => {
    await lockAvailableProduct(slug, session);
    const lastAllowedEntry = 'wishlist.' + (maximumWishlistItems - 1);
    const updated = await User.updateOne(
      { _id: userId, $or: [{ wishlist: slug }, { [lastAllowedEntry]: { $exists: false } }] },
      { $addToSet: { wishlist: slug } },
      { session },
    );
    if (!updated.matchedCount) throw new HttpError(409, 'Your wishlist holds up to 100 items.');
  });
}

export function removeWishlistItem(userId, slug) {
  return User.updateOne({ _id: userId }, { $pull: { wishlist: slug } });
}
