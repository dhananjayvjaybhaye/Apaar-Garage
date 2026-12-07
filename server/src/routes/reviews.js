import { Router } from 'express';
import { noStore } from '../middleware/http.js';
import { getReviewAccess, getReviews, postReview } from '../controllers/reviews.js';

export function createReviewsRouter(requireUser) {
  const router = Router();
  router.get('/:slug/reviews', noStore, requireUser, getReviews);
  router.get('/:slug/review-access', requireUser, getReviewAccess);
  router.post('/:slug/reviews', requireUser, postReview);
  return router;
}
