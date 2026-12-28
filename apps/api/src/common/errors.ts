/** Domain error with a stable machine code and a user-safe message. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: unknown) => new AppError(400, 'bad_request', message, details);
export const unauthorized = (message = 'Please sign in to continue.') => new AppError(401, 'unauthorized', message);
export const forbidden = (message = "You don't have permission to do that.") => new AppError(403, 'forbidden', message);
/** A guest (see GuestsService) reached for something that needs an account. */
export const signupRequired = () => new AppError(403, 'signup_required', 'Sign up free to do that. Your video is kept for you.');
/** Someone on the team, signed in, but without their second step in this browser. */
export const secondStepNeeded = () => new AppError(403, 'second_step_needed', 'Open Admin and enter the code from your authenticator app first.');
export const notFound = (what = 'That') => new AppError(404, 'not_found', `${what} could not be found.`);
export const conflict = (message: string, code = 'conflict') => new AppError(409, code, message);
export const gone = (message: string) => new AppError(410, 'gone', message);
export const unprocessable = (message: string, code = 'unprocessable', details?: unknown) => new AppError(422, code, message, details);
export const insufficientCredits = (needed: number, balance: number) =>
  new AppError(402, 'insufficient_credits', `This needs ${needed} credits and you have ${balance}. Top up or upgrade to keep creating.`, { needed, balance });
export const quotaExceeded = (message: string) => new AppError(429, 'quota_exceeded', message);
export const tooManyRequests = (retryAfterSec: number) =>
  new AppError(429, 'rate_limited', `Easy, striker — too many requests. Try again in ${retryAfterSec}s.`, { retryAfterSec });
export const serviceUnavailable = (message: string, code = 'service_unavailable') => new AppError(503, code, message);
export const moderationBlocked = (reason: string) =>
  new AppError(422, 'moderation_blocked', `That crosses our community line: ${reason}. Keep the rivalry fun — no hate, threats or personal attacks.`);
