import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { log } from "../shared/log.js";
import { QueueFullError, RateLimiter } from "./queue.js";
import { QUOTE_GAS, RelayError, type Relayer } from "./relayer.js";
import { launchRequest, mintRequest, refundRequest } from "./schemas.js";

const json = (v: unknown) => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)));

export function relayerApp(relayer: Relayer, opts: { experimental: boolean; ipLimit?: RateLimiter; ipFrom?: (c: any) => string }) {
  const app = new Hono();
  const limiter = opts.ipLimit ?? new RateLimiter(30, 60_000);
  const ipOf = opts.ipFrom ?? ((c: any) => c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "direct");

  app.use("*", bodyLimit({ maxSize: 16 * 1024 }));
  app.use("/v1/*", async (c, next) => {
    if (!limiter.allow(ipOf(c))) return c.json({ error: "rate_limited" }, 429);
    await next();
  });

  app.get("/health", (c) =>
    c.json({ ok: true, experimental: true, enabled: opts.experimental, queue: relayer.queue.size }),
  );

  app.get("/v1/quote", async (c) => {
    const action = z.enum(Object.keys(QUOTE_GAS) as [keyof typeof QUOTE_GAS]).safeParse(c.req.query("action"));
    if (!action.success) return c.json({ error: "bad_action", actions: Object.keys(QUOTE_GAS) }, 400);
    return handle(c, () => relayer.quote(action.data));
  });

  const route = <T>(schema: z.ZodType<T>, fn: (r: T) => Promise<unknown>) => async (c: any) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "bad_json" }, 400);
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "bad_request", fields: [...new Set(parsed.error.issues.map((i) => i.path.join(".")))] }, 400);
    }
    return handle(c, () => fn(parsed.data));
  };

  app.post("/v1/mint", route(mintRequest, (r) => relayer.mint(r)));
  app.post("/v1/refund", route(refundRequest, (r) => relayer.refund(r)));
  app.post("/v1/launch", route(launchRequest, (r) => relayer.launch(r)));
  return app;
}

async function handle(c: any, fn: () => Promise<unknown>) {
  try {
    return c.json(json(await fn()));
  } catch (e) {
    if (e instanceof RelayError) return c.json({ error: e.code, message: e.message, ...e.details }, e.status);
    if (e instanceof QueueFullError) return c.json({ error: "busy", message: e.message }, 503);
    log("error", "relayer internal error", { err: e instanceof Error ? e.message.slice(0, 300) : String(e) });
    return c.json({ error: "internal" }, 500);
  }
}
