import { log } from "../shared/log.js";

export type Severity = "critical" | "warning" | "info";
export type Alert = { key: string; severity: Severity; title: string; detail: string };

/**
 * Sends each alert to the log and, if configured, a webhook (Discord-compatible `content` field; Slack and most chat
 * hooks accept it too). The same key is repeated at most once per cooldown, except critical alerts, which repeat every
 * 10 minutes while the condition lasts.
 */
export class Alerter {
  private lastSent = new Map<string, number>();
  constructor(
    private readonly webhook: string | undefined,
    private readonly cooldownMs = 6 * 60 * 60 * 1000,
    private readonly now: () => number = Date.now,
    private readonly post: (url: string, body: string) => Promise<unknown> = (url, body) =>
      fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(10_000) }),
  ) {}

  async send(a: Alert): Promise<boolean> {
    const t = this.now();
    const wait = a.severity === "critical" ? 10 * 60 * 1000 : this.cooldownMs;
    const last = this.lastSent.get(a.key);
    if (last !== undefined && t - last < wait) return false;
    this.lastSent.set(a.key, t);
    log(a.severity === "critical" ? "error" : a.severity === "warning" ? "warn" : "info", `ALERT ${a.title}`, { key: a.key, detail: a.detail });
    if (this.webhook) {
      const icon = a.severity === "critical" ? "🚨" : a.severity === "warning" ? "⚠️" : "ℹ️";
      const content = `${icon} **${a.title}**\n${a.detail}`.slice(0, 1900);
      try {
        await this.post(this.webhook, JSON.stringify({ content }));
      } catch (e) {
        log("warn", "alert webhook failed", { err: (e as Error).message.slice(0, 200) });
      }
    }
    return true;
  }

  /** Forget a condition once it clears, so it alerts again if it comes back. */
  clear(key: string) {
    this.lastSent.delete(key);
  }
}
