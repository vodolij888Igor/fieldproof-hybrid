/** Redact secrets / tokens that may appear in SDK or network error strings. */
export function redactSensitive(message: string): string {
  return message
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, "Bearer [REDACTED]")
    .replace(
      /AppCheck debug token:\s*"[^"]+"/gi,
      'AppCheck debug token: "[REDACTED]"',
    )
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, "[REDACTED_API_KEY]")
    .replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
      "[REDACTED_UUID]",
    );
}
