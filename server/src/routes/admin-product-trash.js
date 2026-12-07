import { Router } from 'express';
import { z } from 'zod';
import { adminBulkLimit } from '../config/admin-panel.js';
import { adminPermission } from '../config/admin-permissions.js';
import { requirePermission } from '../middleware/administrator.js';
import { adminAudit } from '../services/audit.js';
import { productChecklist } from '../services/admin-product-actions.js';
import {
  deleteTrashedProduct,
  listProductTrash,
  restoreProduct,
  trashProducts,
} from '../services/product-trash.js';
import { validate } from '../utils/http-error.js';
import { productSlug } from '../utils/product-input.js';

const sku = z.string().min(1).max(150);
const confirmation = z.strictObject({ sku });
const selection = z.strictObject({
  items: z
    .array(z.strictObject({ slug: productSlug, sku }))
    .min(1)
    .max(adminBulkLimit)
    .refine((items) => new Set(items.map((item) => item.slug)).size === items.length),
});
const pageQuery = z.strictObject({ page: z.coerce.number().int().min(1).max(10000).default(1) });
const slugOf = (req) => validate(productSlug, req.params.slug);

export function createAdminProductTrashRouter(settings, cleanMedia) {
  const router = Router();
  const remove = requirePermission(adminPermission.productDelete);
  router.get('/trash', remove, async (req, res) => {
    res.json(await listProductTrash(validate(pageQuery, req.query).page));
  });
  router.post('/bulk-delete', remove, async (req, res) => {
    res.json(await trashProducts(validate(selection, req.body).items, adminAudit(req, res)));
  });
  router.post('/trash/:slug/restore', remove, async (req, res) => {
    const { gstRegistered } = await settings.read();
    res.json(
      await restoreProduct(slugOf(req), adminAudit(req, res), {
        canPublish: (product) => !productChecklist(product, gstRegistered).length,
      }),
    );
  });
  router.delete('/trash/:slug', remove, async (req, res) => {
    await deleteTrashedProduct(
      slugOf(req),
      validate(confirmation, req.body).sku,
      adminAudit(req, res),
    );
    void cleanMedia().catch((error) =>
      console.error('Product media cleanup will retry.', error.message),
    );
    res.status(204).end();
  });
  router.delete('/:slug', remove, async (req, res) => {
    await trashProducts(
      [{ slug: slugOf(req), ...validate(confirmation, req.body) }],
      adminAudit(req, res),
    );
    res.status(204).end();
  });
  return router;
}
