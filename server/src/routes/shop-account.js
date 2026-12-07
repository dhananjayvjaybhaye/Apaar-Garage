import { Router } from 'express';
import {
  addToWishlist,
  createAddress,
  deleteAddress,
  replaceAddress,
  getAddresses,
  getWishlist,
  removeFromWishlist,
} from '../controllers/shop-account.js';
import { accountPrivacy } from '../controllers/account-privacy.js';
import { noStore, requestLimit } from '../middleware/http.js';

export function createShopAccountRouter(session, google, otp, retentionDays) {
  const router = Router();
  router.use(noStore, session.requireUser);
  const privacy = accountPrivacy(session, google, otp, retentionDays);
  const limit = requestLimit({ limit: 8, message: 'Too many attempts. Try again later.' });
  router.get('/export', privacy.export);
  router.post('/delete/challenge', limit, privacy.challenge);
  router.post('/delete/otp/request', limit, privacy.emailCode);
  router.post('/delete', limit, privacy.close);
  router.get('/wishlist', getWishlist);
  router.put('/wishlist/:slug', addToWishlist);
  router.delete('/wishlist/:slug', removeFromWishlist);
  router.get('/addresses', getAddresses);
  router.post('/addresses', createAddress);
  router.put('/addresses/:id', replaceAddress);
  router.delete('/addresses/:id', deleteAddress);
  return router;
}
