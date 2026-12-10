/** Fixed-window rate limits, kept in memory because the server is one process. */

import { createHmac, randomBytes } from "node:crypto";

export interface Limit {
  readonly max: number;
  readonly windowMs: number;
}

const MINUTE = 60_000;
export const LIMITS = {
  read: { max: 300, windowMs: MINUTE },
  search: { max: 180, windowMs: MINUTE },
  signIn: { max: 20, windowMs: 10 * MINUTE },
  vote: { max: 30, windowMs: MINUTE },
  submit: { max: 5, windowMs: 60 * MINUTE },
  report: { max: 10, windowMs: 60 * MINUTE },
} as const satisfies Record<string, Limit>;

export class RateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  /** Seconds to wait, or 0 when the request is allowed. */
  hit(name: keyof typeof LIMITS, client: string, now = Date.now()): number {
    const limit = LIMITS[name];
    if (this.windows.size > 50_000) for (const [key, entry] of this.windows) if (entry.resetAt <= now) this.windows.delete(key);
    const key = `${name}:${client}`;
    const current = this.windows.get(key);
    if (current === undefined || current.resetAt <= now) {
      this.windows.set(key, { count: 1, resetAt: now + limit.windowMs });
      return 0;
    }
    current.count += 1;
    return current.count > limit.max ? Math.ceil((current.resetAt - now) / 1000) : 0;
  }
}

/**
 * Turns an address into a pseudonym. The key lives in memory and changes daily, so
 * addresses are never stored and cannot be linked across days.
 */
export class ClientHasher {
  private key = randomBytes(32);
  private day = 0;

  hash(address: string, now = Date.now()): string {
    const day = Math.floor(now / 86_400_000);
    if (day !== this.day) {
      this.day = day;
      this.key = randomBytes(32);
    }
    // One IPv6 customer usually controls a whole /64.
    const subject = address.includes(":") && !address.startsWith("::ffff:") ? address.split(":").slice(0, 4).join(":") : address;
    return createHmac("sha256", this.key).update(subject).digest("base64url").slice(0, 22);
  }
}
