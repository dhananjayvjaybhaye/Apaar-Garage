import jwt from 'jsonwebtoken';

const name = 'apaar_google_link';
const audience = 'buyer-google-link';
const seconds = 10 * 60;

export function createGoogleLink(secret, secure) {
  const options = { httpOnly: true, secure, sameSite: 'lax', path: '/' };
  return {
    start(res, { sub, email }) {
      res.cookie(name, jwt.sign({ email }, secret, {
        algorithm: 'HS256', subject: sub, audience, expiresIn: seconds,
      }), { ...options, maxAge: seconds * 1000 });
    },
    read(req, email) {
      if (!req.cookies[name]) return undefined;
      try {
        const proof = jwt.verify(req.cookies[name], secret, { algorithms: ['HS256'], audience });
        if (proof.email === email && typeof proof.sub === 'string') return proof.sub;
      } catch {
        // Expired or invalid cookies never prove a Google subject.
      }
    },
    clear(res) { res.clearCookie(name, options); },
  };
}
