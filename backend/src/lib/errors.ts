// Typed errors a service can throw. errorHandler.ts turns them into the API error
// shape from docs/api-conventions.md §4 (docs/architecture.md §5.3: "Errors").
import type { ApiError, ErrorCode } from '@stubbi/shared';

// The optional list of per-field problems, taken from the shared ApiError type.
type ErrorDetails = NonNullable<ApiError['error']['details']>;

export class HttpError extends Error {
  // Class fields are declared explicitly here instead of as constructor parameter
  // properties, which Node's type stripping doesn't support (ADR-001).
  status: number;
  code: ErrorCode;
  details?: ErrorDetails;

  constructor(status: number, code: ErrorCode, message: string, details?: ErrorDetails) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class NotFoundError extends HttpError {
  constructor(message = 'Not found.') {
    super(404, 'NOT_FOUND', message);
  }
}

export class ForbiddenError extends HttpError {
  constructor(message = 'Forbidden.') {
    super(403, 'FORBIDDEN', message);
  }
}

export class ConflictError extends HttpError {
  constructor(message = 'Conflict.') {
    super(409, 'CONFLICT', message);
  }
}

export class ValidationError extends HttpError {
  constructor(message = 'The request contains invalid fields.', details?: ErrorDetails) {
    super(400, 'VALIDATION_ERROR', message, details);
  }
}

/** The session (refresh token or login) is no longer valid: the person must log in again. */
export function sessionExpired(): HttpError {
  return new HttpError(401, 'UNAUTHENTICATED', 'Your session has expired. Please log in again.');
}
