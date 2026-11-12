// Module augmentation: adds the `auth` property that requireAuth sets on every
// authenticated request, so the rest of the code can read `req.auth` with full typing.
import type { Role } from '@stubbi/shared';

declare global {
  namespace Express {
    interface Request {
      auth?: {
        userId: number;
        role: Role;
        mustChangePassword: boolean;
        /** When the access token of this request expires. */
        tokenExpiresAt: Date;
      };
    }
  }
}

export {};
