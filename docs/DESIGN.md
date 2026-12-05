# TacForge design notes

TacForge is built on Tacit. It is a community project, not an official Tacit product.

**r8 (2026-12-05): a dark trading terminal.** The site is the product, not a pitch: the homepage opens on one value
line and the launch board; a token page is a trading screen. Outside reviewers had found r7 generic; the critique and
the fixes are in `docs/r8/CRITIQUE.md`, before/after screenshots in `docs/r8/screenshots/`.

The tokens live in `web/src/app/globals.css`; `web/tests/contrast.test.ts` enforces contrast in both themes, the
radius limit, the five type sizes and the ban on gradients and shadows.

## Rules
- **Dark first.** Near-black `#0B0B0C` ground, `#141416` raised panels, ink `#ECECEA`. Light theme kept (warm paper
  `#F4F2EE`), chosen with the footer toggle, remembered on the device and applied before first paint.
- **One accent colour, ember:** `#FF6B21` dark / `#B23E06` light. It means "act here" or "live": the primary button
  and the progress of a live mint, nothing else. Completed progress is ink, failed progress is muted, focus rings are
  ink, notices are a grey left rule.
- **Three typefaces, one job each** (the owner's r8 direction): Bricolage Grotesque 600 for headings, Schibsted
  Grotesk for text, IBM Plex Mono with tabular figures for every price, amount, count and countdown. One accent face
  (r9): the homepage headline's second line is Instrument Serif Italic, in the muted grey. All fonts are OFL and
  self-hosted; nothing is downloaded at build time.
- **Heading tracking:** -0.02em at 24px and above, 0 below, so small headings don't run together.
- **Five type sizes only:** 12, 14, 16, 24 and a display size (32–48px, fluid). Tested.
- **8px grid** (4px only inside controls); **radius at most 4px**.
- **Hairlines instead of cards:** dense rows, tables and stat grids divided by 1px rules; the only raised boxes are
  the action panels on a token page. No gradients, glass, glow, shadows or emoji icons.
- **One button system:** primary (ember, one per screen), secondary (hairline), ghost (text); one height, one radius;
  disabled looks the same for all three, with a tooltip saying why in preview.
- **Never blank:** loading areas show skeletons shaped like the content; empty states say what will appear and offer
  the next action.
- **Motion:** 150–200ms, only for hover, progress fill and live counts; none with reduced motion.
- **WCAG AA:** every text colour at least 4.5:1 on both backgrounds in both themes. Status is never shown by colour
  alone (a marker shape plus a word).
- Works at 375px (on a token page the action comes first); fully keyboard accessible; axe WCAG 2.1 AA checks on every
  page.

## The one exception: danger red
`--danger`, a true red: `#B42318` light, `#F97066` dark (both at least 4.5:1 on page and raised surfaces in their theme, tested). It is used **only** for the warning that the Treasury owner isn't a multisig (a contract with a threshold of at
least 2), on the Treasury page and in the footer. That warning means fee custody is unsafe, so it must not look like
the ember used for actions. Nothing else may use it. The warning also starts with the word "Warning." and has
`role="alert"`, so it doesn't depend on colour. Decided by the owner, 2026-12-04.

**Second permitted use (r7, the owner's instruction for the trade panel):** price impact above 15% on a trade is shown
in `--danger`, with a confirmation box. Price impact above 5% uses `--warn`, an amber (`#855000` light, `#E2A33A` dark,
both AA on page and raised surfaces, checked in `web/tests/contrast.test.ts`), used nowhere else. Both warnings also
say "High price impact" / "Very high price impact" in words, so they don't depend on colour.

## Labels for team-run things
- The team's test launches carry the tag "Test launch, run by the TacForge team" (in ink, not the accent: it is
  information, not a warning) and are hidden on the board unless the visitor ticks "Show the team's test launches".
- Relayer surplus sweeps appear in the Treasury ledger as "Relayer surplus".
- Both lists of addresses are fixed in code, `web/src/lib/team.ts`.
