import { serve } from "@hono/node-server";
import { assertChain, publicClientFor, walletClientFor } from "../shared/chain.js";
import { loadConfig } from "../shared/config.js";
import { log } from "../shared/log.js";
import { Relayer } from "./relayer.js";
import { relayerApp } from "./server.js";

const cfg = loadConfig();
await assertChain(cfg);
const client = publicClientFor(cfg);
const wallet = walletClientFor(cfg);
const relayer = new Relayer({ cfg, client: client as any, wallet });
serve({ fetch: relayerApp(relayer, { experimental: cfg.EXPERIMENTAL_GASLESS }).fetch, port: cfg.PORT });
log("info", "relayer listening", {
  port: cfg.PORT, chain: cfg.CHAIN_ID, factory: cfg.FACTORY_ADDRESS, bot: wallet.account.address,
  experimentalGasless: cfg.EXPERIMENTAL_GASLESS,
});
if (!cfg.EXPERIMENTAL_GASLESS) log("warn", "gasless relaying is OFF (EXPERIMENTAL_GASLESS=0): only quotes are served");
