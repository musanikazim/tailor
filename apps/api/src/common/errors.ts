/**
 * Errors with a stable code, as listed in openapi.yaml under Problem.code.
 * Throw AppError from services. ProblemFilter turns it into an RFC 9457 answer.
 */

export type ErrorCode =
  | 'SIGN_IN_FAILED'
  | 'SIGN_IN_EXPIRED'
  | 'ACCOUNT_LOCKED'
  | 'TWO_STEP_FAILED'
  | 'SIGN_IN_REQUIRED'
  | 'PERMISSION_DENIED'
  | 'SHOP_BLOCKED'
  | 'VALIDATION_FAILED'
  | 'NOT_FOUND'
  | 'VERSION_CONFLICT'
  | 'ALREADY_EXISTS'
  | 'ROLE_IN_USE'
  | 'LAST_SUPER_ADMIN'
  | 'CNIC_EXISTS'
  | 'ORDER_LOCKED'
  | 'PAYMENTS_EXIST'
  | 'AMOUNT_TOO_HIGH'
  | 'NO_NUMBER_FORMAT'
  | 'PREFIX_IN_USE'
  | 'NUMBER_CLASH'
  | 'RECEIPT_NOT_READY'
  | 'STATUS_NOT_ALLOWED'
  | 'BALANCE_DUE'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'FILE_TOO_LARGE'
  | 'FILE_TYPE_NOT_ALLOWED'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR';

const STATUS: Record<ErrorCode, number> = {
  SIGN_IN_FAILED: 401,
  SIGN_IN_EXPIRED: 409,
  ACCOUNT_LOCKED: 423,
  TWO_STEP_FAILED: 401,
  SIGN_IN_REQUIRED: 401,
  PERMISSION_DENIED: 403,
  SHOP_BLOCKED: 403,
  VALIDATION_FAILED: 400,
  NOT_FOUND: 404,
  VERSION_CONFLICT: 409,
  ALREADY_EXISTS: 409,
  ROLE_IN_USE: 409,
  LAST_SUPER_ADMIN: 409,
  CNIC_EXISTS: 409,
  ORDER_LOCKED: 409,
  PAYMENTS_EXIST: 409,
  AMOUNT_TOO_HIGH: 422,
  NO_NUMBER_FORMAT: 409,
  PREFIX_IN_USE: 409,
  NUMBER_CLASH: 409,
  RECEIPT_NOT_READY: 409,
  STATUS_NOT_ALLOWED: 409,
  BALANCE_DUE: 409,
  IDEMPOTENCY_KEY_REUSED: 422,
  FILE_TOO_LARGE: 413,
  FILE_TYPE_NOT_ALLOWED: 422,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
};

/** Short English titles. Screens show their own text for each code. */
const TITLE: Record<ErrorCode, string> = {
  SIGN_IN_FAILED: 'The shop code, username or password is wrong',
  SIGN_IN_EXPIRED: 'This sign-in has expired. Start again',
  ACCOUNT_LOCKED: 'Too many failed attempts. The account is locked for a while',
  TWO_STEP_FAILED: 'The code is wrong or has expired',
  SIGN_IN_REQUIRED: 'Sign-in is required',
  PERMISSION_DENIED: 'You do not have permission for this action',
  SHOP_BLOCKED: 'This shop is blocked. Contact Fintizan support',
  VALIDATION_FAILED: 'Some fields are missing or wrong',
  NOT_FOUND: 'Not found',
  VERSION_CONFLICT: 'Someone else changed this record. Reload and try again',
  ALREADY_EXISTS: 'This already exists',
  ROLE_IN_USE: 'The role is still given to users',
  LAST_SUPER_ADMIN: 'The last active Super Admin cannot be removed',
  CNIC_EXISTS: 'Another customer already has this CNIC',
  ORDER_LOCKED: 'This order is submitted and can no longer be changed here',
  PAYMENTS_EXIST: 'Reverse the payments of this order before deleting it',
  AMOUNT_TOO_HIGH: 'The amount is more than allowed',
  NO_NUMBER_FORMAT: 'Set the receipt number format for this branch first',
  PREFIX_IN_USE: 'Another branch already uses this prefix',
  NUMBER_CLASH: 'This format could repeat a receipt number already used',
  RECEIPT_NOT_READY: 'The PDF is being prepared. Try again in a few seconds',
  STATUS_NOT_ALLOWED: 'This change is not allowed in the current status',
  BALANCE_DUE: 'The order balance must be paid before hand-over',
  IDEMPOTENCY_KEY_REUSED: 'The Idempotency-Key was already used for a different request',
  FILE_TOO_LARGE: 'The file is larger than 10 MB',
  FILE_TYPE_NOT_ALLOWED: 'Only JPEG, PNG and WebP images are accepted',
  RATE_LIMITED: 'Too many requests. Wait a moment and try again',
  INTERNAL_ERROR: 'Something went wrong on our side',
};

export interface FieldError {
  field: string;
  message: string;
}

export class AppError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    readonly detail?: string,
    readonly errors?: FieldError[],
    /** Extra members for the problem answer, such as `existing` with CNIC_EXISTS. */
    readonly extra?: Record<string, unknown>,
  ) {
    super(detail ?? TITLE[code]);
    this.status = STATUS[code];
  }

  get title(): string {
    return TITLE[this.code];
  }

  static validation(errors: FieldError[]): AppError {
    return new AppError('VALIDATION_FAILED', undefined, errors);
  }
}

export function titleFor(code: ErrorCode): string {
  return TITLE[code];
}
