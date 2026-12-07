import { Router } from 'express';
import { z } from 'zod';
import { adminPermission as p, hasAdminPermission } from '../config/admin-permissions.js';
import { requirePermission } from '../middleware/administrator.js';
import { listAdminAudit } from '../services/admin-audit-list.js';
import { adminDashboard } from '../services/admin-dashboard.js';
import { searchWorkspace, workspaceNotifications } from '../services/admin-workspace.js';
import { validate } from '../utils/http-error.js';

const searchInput = z.strictObject({ q: z.string().trim().min(2).max(100) });

export function createAdminOverviewRouter(requireAdmin, settings, mailer) {
  const router = Router();
  router.get('/dashboard', requireAdmin, requirePermission(p.dashboard), async (req, res) => {
    const { defaultLowStockThreshold } = await settings.read();
    const [overview, quota] = await Promise.all([
      adminDashboard(undefined, defaultLowStockThreshold, req.query,
        hasAdminPermission(res.locals.user, p.dashboardFinance)),
      mailer?.status(),
    ]);
    res.json({ ...overview, ...(quota && { emailQuota: quota }) });
  });
  if (mailer?.inbox) {
    router.get('/mail-inbox', requireAdmin, requirePermission(p.settingsWrite), (_req, res) => {
      res.json({ items: mailer.inbox() });
    });
  }
  router.get('/search', requireAdmin, requirePermission(p.dashboard), async (req, res) => {
    res.json({ items: await searchWorkspace(res.locals.user, validate(searchInput, req.query).q) });
  });
  router.get('/notifications', requireAdmin, requirePermission(p.dashboard), async (_req, res) => {
    res.json({ items: await workspaceNotifications(res.locals.user) });
  });
  router.get('/audit', requireAdmin, requirePermission(p.audit), async (_req, res) =>
    res.json({ items: await listAdminAudit() }),
  );
  return router;
}
