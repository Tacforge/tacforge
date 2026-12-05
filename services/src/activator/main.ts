import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getAddress, isAddress } from "viem";
import { assertChain, publicClientFor, walletClientFor } from "../shared/chain.js";
import { loadConfig } from "../shared/config.js";
import { log } from "../shared/log.js";
import { RateLimiter } from "../relayer/queue.js";
import { ActivatorBot } from "./bot.js";
import { RecipeRejected, recipeSchema } from "./recipe.js";

const cfg = loadConfig();
await assertChain(cfg);
const bot = new ActivatorBot({ cfg, client: publicClientFor(cfg) as any, wallet: walletClientFor(cfg) });
const limiter = new RateLimiter(20, 60_000);
const app = new Hono();
const json = (v: unknown) => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)));

app.use("*", bodyLimit({ maxSize: 32 * 1024 }));
app.get("/health", (c) => c.json({ ok: true, experimental: true, enabled: cfg.EXPERIMENTAL_PRIVATE, pending: bot.pending }));
app.post("/v1/exits", async (c) => {
  if (!limiter.allow(c.req.header("x-forwarded-for") ?? "direct")) return c.json({ error: "rate_limited" }, 429);
  const parsed = recipeSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(json(await bot.submit(parsed.data)));
  } catch (e) {
    if (e instanceof RecipeRejected) return c.json({ error: "rejected", message: e.message }, 422);
    if ((e as Error).message === "experimental_disabled") return c.json({ error: "experimental_disabled" }, 503);
    if ((e as Error).message === "busy") return c.json({ error: "busy" }, 503);
    log("error", "activator internal error", { err: (e as Error).message.slice(0, 200) });
    return c.json({ error: "internal" }, 500);
  }
});
app.get("/v1/exits/:escrow", (c) => {
  const a = c.req.param("escrow");
  if (!isAddress(a)) return c.json({ error: "bad_address" }, 400);
  const e = bot.status(getAddress(a));
  return e ? c.json(json({ status: e.status, txHash: e.txHash, note: e.note })) : c.json({ error: "unknown" }, 404);
});

serve({ fetch: app.fetch, port: cfg.PORT });
log("info", "activator listening", { port: cfg.PORT, activator: cfg.ACTIVATOR_ADDRESS, experimentalPrivate: cfg.EXPERIMENTAL_PRIVATE });
let running = false;
setInterval(async () => {
  if (running) return;
  running = true;
  try {
    await bot.tick();
  } finally {
    running = false;
  }
}, cfg.POLL_SECONDS * 1000);
