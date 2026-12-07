import express, { Router } from 'express';
import { adminPermission as p } from '../config/admin-permissions.js';
import { requirePermission } from '../middleware/administrator.js';
import { imageMaxBytes, modelMaxBytes } from '../config/admin-panel.js';
import { validateProductModel } from '../services/product-media.js';
import { enqueueUnusedMedia } from '../services/product-media-cleanup.js';
import { trashRetentionMs } from '../services/product-trash.js';
import { HttpError } from '../utils/http-error.js';

const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
const modelTypes = ['model/gltf-binary', 'application/octet-stream'];

function upload(types, limit, store) {
  return [
    (req, _res, next) => {
      if (!req.is(types)) throw new HttpError(415, 'The upload format is not supported.');
      next();
    },
    express.raw({ type: types, limit, inflate: false }),
    async (req, res) => {
      if (!Buffer.isBuffer(req.body) || !req.body.length)
        throw new HttpError(400, 'Choose a file to upload.');
      const { url, bytes } = await store(req.body);
      await enqueueUnusedMedia([url], null, new Date(Date.now() + trashRetentionMs));
      res.status(201).json({ url, bytes });
    },
  ];
}

export function createAdminProductMediaRouter(requireAdmin, media) {
  const router = Router();
  router.use(requireAdmin, requirePermission(p.productWrite));
  router.post('/image', ...upload(imageTypes, imageMaxBytes, media.storeImage));
  router.post('/model', ...upload(modelTypes, modelMaxBytes, async (buffer) => {
    const bytes = await validateProductModel(buffer);
    return { url: await media.save(bytes, 'glb'), bytes: bytes.length };
  }));
  return router;
}
