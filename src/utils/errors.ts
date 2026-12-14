/** Display known localized validation errors without exposing browser/runtime messages. */
export function localizedError(error: unknown, fallback: string): string {
  return error instanceof Error && /[\u10a0-\u10ff]/.test(error.message)
    ? error.message
    : fallback;
}
