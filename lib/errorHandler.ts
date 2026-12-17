export type ApiError = {
  code: number;
  message: string;
  userMessage: string;
};

export function mapApiError(error: unknown): ApiError {
  const candidate = (
    error !== null && typeof error === 'object' ? error : null
  ) as { status?: unknown; code?: unknown; message?: unknown; context?: { status?: unknown } } | null;
  const numeric = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null;
  const code =
    numeric(candidate?.status) ??
    numeric(candidate?.context?.status) ??
    numeric(candidate?.code) ??
    500;
  // message is not guaranteed to be a string (numbers, nested objects,
  // a bare string error) — never call .includes on it unchecked.
  const message =
    typeof error === 'string' && error
      ? error
      : typeof candidate?.message === 'string' && candidate.message
        ? candidate.message
        : 'Unknown error';

  if (code === 409 || message.includes('SLOT_ALREADY_BOOKED')) {
    return {
      code: 409,
      message,
      userMessage: 'This time was just booked by someone else. Please choose another slot.',
    };
  }

  if (code === 403) {
    return { code, message, userMessage: "You don't have permission to do this." };
  }

  if (code === 401) {
    return { code, message, userMessage: 'Your session expired. Please sign in and try again.' };
  }

  // RPC refusals arrive as message text with a non-numeric code.
  if (message.includes('STUDENT_PROFILE_INCOMPLETE')) {
    return { code: 422, message, userMessage: 'Your student profile needs a name and registration number before booking.' };
  }

  if (code === 422) {
    return { code, message, userMessage: 'Your student profile needs a name and registration number before booking.' };
  }

  if (code === 429 || message.includes('RATE_LIMITED')) {
    return { code: 429, message, userMessage: 'Too many booking attempts. Please wait a minute and try again.' };
  }

  if (code === 404 || code === 503 || message.includes('SERVICE_UNAVAILABLE')) {
    return { code, message, userMessage: 'Booking is not available right now. Please try again later.' };
  }

  if (message.includes('INVALID_SLOT')) {
    return { code: 409, message, userMessage: 'This time is no longer available. Please choose another slot.' };
  }

  if (code === 400 || message.includes('INVALID_BOOKING')) {
    return { code: 400, message, userMessage: 'Please check the booking details and try again.' };
  }

  return { code: 500, message, userMessage: 'The booking service is unavailable. Please try again.' };
}