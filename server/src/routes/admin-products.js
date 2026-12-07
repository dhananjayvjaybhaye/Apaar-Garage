import { Router } from 'express';
import { adminProducts } from '../controllers/admin-products.js';
import { requirePermission } from '../middleware/administrator.js';
import { adminPermission as p } from '../config/admin-permissions.js';
import { createAdminProductTrashRouter } from './admin-product-trash.js';
import { noStore } from '../middleware/http.js';

export function createAdminProductsRouter(requireUser, settings, cleanMedia) {
  const router = Router();
  router.use(noStore, requireUser, requirePermission(p.productRead));
  const write = requirePermission(p.productWrite);
  const withSettings = (handler) => async (req, res) => handler(req, res, await settings.read());
  router.get('/', withSettings(adminProducts.list));
  router.get('/config/editor', write, withSettings((_req, res, { gstRegistered, defaultLowStockThreshold, defaultReturnWindowDays, defaultWarrantyDays }) => {
    res.json({ gstRegistered, defaultLowStockThreshold, defaultReturnWindowDays, defaultWarrantyDays });
  }));
  router.post('/', write, withSettings(adminProducts.create));
  router.post('/checklist', write, withSettings(adminProducts.checklist));
  router.patch('/bulk-status', write, withSettings(adminProducts.bulk));
  router.use(createAdminProductTrashRouter(settings, cleanMedia));
  router.get('/:slug', adminProducts.detail);
  router.patch('/:slug', write, withSettings(adminProducts.edit));
  router.patch('/:slug/stock', write, adminProducts.stock);
  router.post('/:slug/duplicate', write, adminProducts.duplicate);
  return router;
}
