import mongoose from 'mongoose';
import { Product } from '../models/product.js';

const schema = new mongoose.Schema({
  _id: String,
  eligibleAt: { type: Date, required: true, index: true },
});
const UnusedProductMedia = mongoose.model('UnusedProductMedia', schema);
const managedName = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:-w\d{1,4})?\.(?:webp|glb)$/i;

export function managedMediaName(url) {
  if (!url) return null;
  const name = url.slice(url.lastIndexOf('/') + 1);
  if (!managedName.test(name)) return null;
  const local = url === '/api/uploads/' + name;
  const cloud =
    /^https:\/\/res\.cloudinary\.com\/[^/]+\/(?:image|raw)\/upload\/(?:v\d+\/)?apaar-garage\/products\/[^/]+$/.test(
      url,
    );
  return local || cloud ? name : null;
}

export const productMediaUrls = (product) =>
  new Set([...(product.images ?? []), product.glbUrl, product.isiMarkImageUrl].filter(Boolean));

export async function enqueueUnusedMedia(urls, session, eligibleAt = new Date()) {
  const managed = [...urls].filter(managedMediaName);
  if (!managed.length) return;
  await UnusedProductMedia.bulkWrite(
    managed.map((url) => ({
      updateOne: {
        filter: { _id: url },
        update: { $min: { eligibleAt } },
        upsert: true,
      },
    })),
    { session },
  );
}

export async function cleanUnusedMedia(media, now = new Date()) {
  const jobs = UnusedProductMedia.find({ eligibleAt: { $lte: now } })
    .lean()
    .cursor();
  for await (const job of jobs) {
    try {
      if (
        !(await Product.exists({
          $or: ['images', 'glbUrl', 'isiMarkImageUrl'].map((field) => ({ [field]: job._id })),
        }))
      )
        await media.remove(job._id);
      await UnusedProductMedia.deleteOne({ _id: job._id, eligibleAt: job.eligibleAt });
    } catch (error) {
      console.error('Could not remove unused product media.', error.message);
    }
  }
}
