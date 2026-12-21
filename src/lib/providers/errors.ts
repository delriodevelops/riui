/** Structured provider failure so callers can distinguish rate limits from rejection or uncertainty. */
export class ProviderError extends Error {
  status: number;
  retryAfterMs?: number;
  retryable: boolean;
  constructor(message: string, status: number, options: { retryAfterMs?: number; retryable?: boolean } = {}) {
    super(message);
    this.name = "ProviderError";
    this.status = status;
    this.retryAfterMs = options.retryAfterMs;
    this.retryable = options.retryable ?? (status === 429 || status >= 500);
  }
}

export function retryAfterMs(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 60_000);
  const date = Date.parse(header);
  if (Number.isFinite(date)) return Math.max(0, Math.min(date - Date.now(), 60_000));
  return undefined;
}

/**
 * Whether a failed submit may have reached the provider and produced a paid job.
 * 4xx answers (except timeout-less network errors) mean it was rejected before work.
 */
export function submitOutcomeUncertain(error: unknown): boolean {
  if (error instanceof ProviderError) {
    if (error.status === 429 || (error.status >= 400 && error.status < 500)) return false;
    return true;
  }
  return true;
}
