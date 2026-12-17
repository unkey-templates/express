import type { ApiKeyPrincipal } from '../auth/middleware.js';

declare global {
  namespace Express {
    interface Request {
      apiKey?: ApiKeyPrincipal;
    }
  }
}

export {};
