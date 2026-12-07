import { Router } from 'express';
import { createAuthController } from '../controllers/auth.js';
import { noStore, requestLimit } from '../middleware/http.js';

export function createAuthRouter(options) {
  const { session } = options;
  const router = Router();
  const auth = createAuthController(options);
  const limitAuth = requestLimit({
    limit: 20,
    message: 'Too many sign-in attempts. Try again later.',
  });
  router.use(noStore);
  router.get('/options', auth.options);
  router.post('/otp/request', auth.requestOtp);
  router.post('/otp/verify', auth.verifyOtp);
  router.put('/profile', session.requireUser, auth.profile);
  router.post('/google/challenge', requestLimit({ limit: 30, message: 'Too many sign-in attempts. Try again later.' }), auth.challenge);
  router.post('/google', limitAuth, auth.login);
  router.put('/phone', session.requireUser, auth.phone);
  router.get('/me', auth.me);
  router.post('/logout', auth.logout);
  return router;
}
