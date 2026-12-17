import type { GatewayPrincipal } from '../auth/middleware.js';

declare global {
  namespace Express {
    interface Request {
      principal?: GatewayPrincipal;
    }
  }
}

export {};
