# r8 critique of the preview site (commit 2c5aa6e)

Screenshots: `docs/r8/screenshots/before/` (every page, light and dark, 1440 and 375). Blunt, biggest first.

1. **The homepage has no front door.** It opens on a plain "Launches" heading and a two-line paragraph about fees.
   Nothing says what TacForge is or why it's different, the wordmark is plain body text, and there is no
   primary action. It reads like an admin table, not a product.
2. **On mobile the action is buried.** On a launch page the mint button sits about 1,400px down, after the facts, the
   five-item rug check and three full contract addresses. The trade panel is last, under that. Anyone on a phone has
   to scroll past everything to do the one thing the page is for.
3. **Flat type hierarchy, too many sizes.** There are 8 sizes in use (12, 14, 16, 20, 24, plus the big-number and
   heading sizes). Headings are the body face at a slightly larger size, so nothing leads the eye. Numbers are
   inconsistent: "1050 / 1,050" on the board, mono in some rows and sans in others.
4. **Everything is the same label/value row.** Mint facts, pool stats, the quote, the Treasury and the contracts are
   all identical hairline `dl` rows. Key figures (price, mints left, time left) carry no more weight than the deadline
   timestamp, so the page is a wall of rows, not a dashboard.
5. **Too much text.** The mint panel has three explanatory sentences before the button, every rug-check line has a
   paragraph, the pool has a footnote, and the board has an explanatory intro. The explanations belong on How it works
   and the FAQ; the product screens should be scannable.
6. **The ember accent is used as decoration.** It marks focus rings, notice bars, example labels, and the progress bars of
   launches that are finished (graduated) or failed (refunding). So it no longer means "act here" or "live".
7. **Inconsistent components.** Filled ink buttons, outlined buttons, a segmented control and chips each have their
   own height and weight. Status uses tiny squares, the rug check uses ASCII "[✓]", and the "Opens at launch" tooltip
   overlaps the header. There is no single primary/secondary/ghost system.
8. **Noisy example labels and placeholder monograms.** Each board row stacks ticker, name and a boxed example tag on three lines.
   The grey four-letter squares ("EXMO") look like missing images.
9. **Weak empty and loading states.** Loading is a line of grey text ("Reading launches from chain…") that pops into a
   table. The disabled trade panel shows a full form with six "—" rows. Empty sections give no next step.
10. **The dark theme is an afterthought.** It is slate-navy (#131417), not near-black. The preview banner is a light
    bar on a dark page, which clashes. The footer's three columns are ragged, and on mobile the six-item nav wraps onto
    two lines. Light is still the effective default.

## What r8 does about each

| # | Fix |
|---|---|
| 1 | One-line value statement, Explore launches / How it works, then the board directly underneath; a 3-step strip and a compact numbers block below it |
| 2 | The token page becomes a trading screen: chart and pool stats left, trade (or mint) panel right; on mobile the action panel comes first |
| 3 | Five sizes only (12 / 14 / 16 / 24 / display). A display face for headings, a clean sans for body, and tabular monospace for every price, amount and countdown |
| 4 | Stat blocks: large mono figures with small labels for the 3–4 numbers that matter; rows only for secondary detail |
| 5 | Panels keep one line of context; long explanations move to How it works / FAQ, linked from where they apply |
| 6 | Ember only for the primary button and live progress. Finished bars are ink, refunding bars are muted; focus rings and notices are neutral |
| 7 | One button system (primary, secondary, ghost) with shared height, radius, hover and focus; status pills; check marks as glyphs, not ASCII; the tooltip sits below the button |
| 8 | Board rows: ticker and name on one line, a single compact "Example" pill, no monogram squares |
| 9 | Skeleton placeholders matching the final layout; the disabled trade panel collapses to a short message; empty states have a sentence and an action |
| 10 | Near-black #0B0B0C as the default, light theme kept behind a toggle; a banner that sits in the theme; tidy footer grid; single-row scrollable mobile nav |

## Status after r8

All ten are fixed in r8. Checks: web unit tests 105/105, preview page suite 36/36 (every page, 1440 and 375, both
themes, axe AA, no console errors, no wallet calls), normal page suite 24/24 (2 desktop-only skips), Lighthouse
accessibility and best practices 100 on every page, mobile performance 97–100 (`docs/r8/lighthouse.txt`). After
screenshots: `docs/r8/screenshots/after/`.
