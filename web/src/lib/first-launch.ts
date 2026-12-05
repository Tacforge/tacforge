import type { Launch } from "./data";

/** TacForge's first launch, made by the owner through the same factory and rules as everyone else (0% creator share). */
export const FIRST_LAUNCH = { name: "Forge", symbol: "FORGE" } as const;

export type FirstLaunchState = { kind: "planned" } | { kind: "live"; launch: Launch } | { kind: "hidden" };

/**
 * The spot shows "planned" until the factory's first launch exists, then links to it, but only if that launch really
 * is Forge / FORGE. If anyone else's launch came first, the spot disappears rather than point at the wrong token.
 */
export function firstLaunchState(launches: Launch[], preview: boolean): FirstLaunchState {
  if (preview) return { kind: "planned" };
  const own = launches.filter((l) => !l.shortWindow);
  if (own.length === 0) return { kind: "planned" };
  const first = own.reduce((a, b) => (b.createdAt < a.createdAt ? b : a));
  return first.name === FIRST_LAUNCH.name && first.symbol === FIRST_LAUNCH.symbol ? { kind: "live", launch: first } : { kind: "hidden" };
}
