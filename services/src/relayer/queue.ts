/** Runs async jobs one at a time, so the bot's transactions get consecutive nonces and never race each other. */
export class SerialQueue {
  private tail: Promise<unknown> = Promise.resolve();
  private depth = 0;
  constructor(private readonly maxDepth: number) {}

  get size() {
    return this.depth;
  }

  run<T>(job: () => Promise<T>): Promise<T> {
    if (this.depth >= this.maxDepth) return Promise.reject(new QueueFullError());
    this.depth++;
    const result = this.tail.then(job, job);
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result.finally(() => {
      this.depth--;
    });
  }
}

export class QueueFullError extends Error {
  constructor() {
    super("relayer busy");
  }
}

/** Fixed-window rate limiter keyed by caller (IP) or signer. */
export class RateLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();
  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  allow(key: string): boolean {
    const t = this.now();
    const h = this.hits.get(key);
    if (!h || t >= h.resetAt) {
      this.hits.set(key, { count: 1, resetAt: t + this.windowMs });
      if (this.hits.size > 50_000) this.prune(t);
      return true;
    }
    h.count++;
    return h.count <= this.limit;
  }

  private prune(t: number) {
    for (const [k, h] of this.hits) if (t >= h.resetAt) this.hits.delete(k);
  }
}
