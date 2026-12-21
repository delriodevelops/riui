/** In-process concurrency and sliding-window rate limiter with safe 429 backoff. */
export interface LimiterOptions {
  maxConcurrent?: number;
  maxPerMinute?: number;
  retries?: number;
  baseDelayMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

interface RetryLike { status?: number; retryAfterMs?: number }

export class KeyedLimiter {
  private active = new Map<string, number>();
  private queues = new Map<string, (() => void)[]>();
  private stamps = new Map<string, number[]>();
  private maxConcurrent: number;
  private maxPerMinute: number;
  private retries: number;
  private baseDelayMs: number;
  private now: () => number;
  private sleep: (ms: number) => Promise<void>;

  constructor(options: LimiterOptions = {}) {
    this.maxConcurrent = Math.max(1, options.maxConcurrent ?? 2);
    this.maxPerMinute = Math.max(1, options.maxPerMinute ?? 60);
    this.retries = Math.max(0, options.retries ?? 2);
    this.baseDelayMs = options.baseDelayMs ?? 500;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  private async acquire(key: string) {
    while ((this.active.get(key) ?? 0) >= this.maxConcurrent) {
      await new Promise<void>((resolve) => {
        const queue = this.queues.get(key) ?? [];
        queue.push(resolve);
        this.queues.set(key, queue);
      });
    }
    this.active.set(key, (this.active.get(key) ?? 0) + 1);
    const window = 60_000;
    for (;;) {
      const now = this.now();
      const recent = (this.stamps.get(key) ?? []).filter((stamp) => now - stamp < window);
      if (recent.length < this.maxPerMinute) {
        recent.push(now);
        this.stamps.set(key, recent);
        break;
      }
      const wait = Math.max(1, window - (now - recent[0]) + 1);
      this.stamps.set(key, recent);
      await this.sleep(wait);
    }
  }

  private release(key: string) {
    const next = Math.max(0, (this.active.get(key) ?? 1) - 1);
    this.active.set(key, next);
    const queue = this.queues.get(key);
    const resume = queue?.shift();
    if (resume) resume();
  }

  /** Run work under a key; retry only safe failures (429 or, when safe=true, 5xx). */
  async run<T>(key: string, fn: () => Promise<T>, safe = false): Promise<T> {
    let attempt = 0;
    for (;;) {
      await this.acquire(key);
      let released = false;
      try {
        return await fn();
      } catch (error) {
        const failure = error as RetryLike;
        const retryable = failure?.status === 429 || (safe && typeof failure?.status === "number" && failure.status >= 500);
        if (!retryable || attempt >= this.retries) throw error;
        const wait = Math.min(30_000, Math.max(this.baseDelayMs * 2 ** attempt, failure.retryAfterMs ?? 0));
        attempt++;
        this.release(key);
        released = true;
        await this.sleep(wait);
        continue;
      } finally {
        if (!released) this.release(key);
      }
    }
  }
}

const envInt = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
};

/** Shared limiter for remote provider calls (per provider key). */
export const providerLimiter = new KeyedLimiter({
  maxConcurrent: envInt("RIUI_PROVIDER_CONCURRENCY", 2),
  maxPerMinute: envInt("RIUI_PROVIDER_RPM", 60),
});
