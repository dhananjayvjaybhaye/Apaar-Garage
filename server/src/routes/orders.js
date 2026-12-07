import { Router } from 'express';
import { pipeline } from 'node:stream/promises';
import { orderBusiness } from '../controllers/order-business.js';
import { createOrdersController } from '../controllers/orders.js';
import { noStore, requestLimit } from '../middleware/http.js';
import { requirePermission } from '../middleware/administrator.js';
import { adminPermission as p } from '../config/admin-permissions.js';
import { auditContactView, canViewFullContactLists } from '../services/admin-contact-access.js';
import { HttpError } from '../utils/http-error.js';
import { listAdminOrders, orderRecords, readOrderQuery } from '../services/admin-orders.js';
import { sheetStream } from '../utils/product-sheet.js';

function limitOrderCreation(identifier, limit, keyGenerator) {
  return requestLimit({
    identifier,
    limit,
    keyGenerator,
    message: 'Too many order attempts. Try again later.',
  });
}

function requirePhone(_req, res, next) {
  if (res.locals.user.profilePending) throw new HttpError(422, 'Finish your profile before checking out.');
  if (!res.locals.user.phone) throw new HttpError(422, 'Add your mobile number before placing an order.');
  next();
}

export function createOrdersRouter(requireUser, options) {
  const router = Router();
  const orders = createOrdersController(options);
  router.use(noStore, requireUser);
  router.post(
    '/',
    limitOrderCreation('order-ip', 24),
    requirePhone,
    limitOrderCreation('order-user', 8, (_req, res) => res.locals.user._id.toString()),
    orders.place,
  );
  router.get('/quote', requirePhone, orders.quote);
  router.get('/', orders.list);
  router.get('/:orderNumber', orders.find);
  router.post('/:orderNumber/cancel', orders.cancel);
  router.get('/:orderNumber/invoice', orderBusiness.invoice);
  router.get('/:orderNumber/returns', orderBusiness.returns);
  router.post('/:orderNumber/returns', orderBusiness.requestReturn);
  return router;
}

export function createAdminOrdersRouter(requireUser, options) {
  const router = Router();
  const orders = createOrdersController(options);
  router.use(noStore, requireUser, requirePermission(p.orders));
  router.get('/', async (req, res) => {
    const { risk } = await options.settings.read();
    const fullContact = canViewFullContactLists(res);
    const result = await listAdminOrders(readOrderQuery(req.query, risk, fullContact), risk, fullContact);
    if (fullContact) {
      await auditContactView(req, res, 'orders:list', ['phone'], result.items.filter((item) => item.phone).length);
    }
    res.json(result);
  });
  router.get('/export', requirePermission(p.orderExport), async (req, res) => {
    const { risk } = await options.settings.read();
    const query = readOrderQuery(req.query, risk);
    await auditContactView(req, res, 'orders:export', ['phone']);
    res.attachment('orders.csv').type('text/csv; charset=utf-8');
    await pipeline(sheetStream('csv', orderRecords(query, risk)), res);
  });
  router.get('/:orderNumber/packing-slip', orderBusiness.packingSlip);
  router.get('/:orderNumber/invoice', orderBusiness.adminInvoice);
  router.get('/:orderNumber', (req, res) => orderBusiness.adminDetail(req, res, options.settings));
  router.get('/:orderNumber/returns', requirePermission(p.returns), orderBusiness.adminReturns);
  router.patch('/:orderNumber/returns/:id', requirePermission(p.returns), orderBusiness.changeReturn);
  router.patch('/:orderNumber/address', (req, res) => orderBusiness.editAddress(req, res, options));
  router.post('/:orderNumber/notes', orderBusiness.addNote);
  router.patch('/:orderNumber/confirmation', orderBusiness.confirm);
  router.patch('/:orderNumber/status', orders.changeStatus);
  router.patch('/:orderNumber/payment', orders.collectPayment);
  return router;
}
