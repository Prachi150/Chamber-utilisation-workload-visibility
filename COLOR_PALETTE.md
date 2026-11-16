# RTMS Dashboard Color Palette

Every color the Test Plan & Result Report Tracking (RTMS) dashboard uses, grouped by meaning, so other IOsense dashboards can match it.

Sources: `frontend/src/app/globals.css`, `frontend/src/app/_rtms/ui.tsx`, and the Tailwind classes in `frontend/src/app/_rtms/*.tsx`. Tailwind 4.3.1 defines its colors in OKLCH; the hex values below are converted from those definitions.

## Rules

1. **Slate carries the structure.** Content sits on white cards over a cool grey page (`#f1f4f8`). Text runs from slate-900 for headings down to slate-500 for labels.
2. **One hue per lifecycle phase.** A phase keeps its hue everywhere: chart series, status badge and KPI tile.
3. **Red means time risk.** Red marks overdue work and sign-offs past target. It never marks a phase, so it always reads as a warning.
4. **Dark for action, blue for focus.** Primary buttons and selected states are slate-900. Blue only marks focus rings, checkmarks and links.

## Lifecycle phases

Charts use the solid color; badges and KPI tiles use the matching Tailwind tint. KPI tile fill is the same as the badge fill.

| Phase | Chart | Badge fill | Badge text | Badge border | KPI icon | Tailwind |
|---|---|---|---|---|---|---|
| Plan Approval | `#e59a12` | `#fffbeb` | `#973c00` | `#fee685` | `#bb4d00` | amber-50 / amber-800 / amber-200, icon amber-700 |
| Testing | `#3b7ddd` | `#eff6ff` | `#1447e6` | `#bedbff` | `#1447e6` | blue-50 / blue-700 / blue-200 |
| Report Approval | `#8b5cf6` | `#f5f3ff` | `#7008e7` | `#ddd6ff` | `#7008e7` | violet-50 / violet-700 / violet-200 |
| Completed | `#12a37a` | `#ecfdf5` | `#007a55` | `#a4f4cf` | `#007a55` | emerald-50 / emerald-700 / emerald-200 |
| Rejected | `#7b8494` | `#f1f5f9` | `#45556c` | `#cad5e2` | `#45556c` | slate-100 / slate-600 / slate-300 |

Where the chart colors appear: all phase charts; the "Plans submitted" line is amber, the "Reports requested" line is violet; the health gauge reuses green and amber (see below).

## Status and risk

### Time risk

| Element | Fill | Text | Tailwind |
|---|---|---|---|
| Chart mark (bars, lines, gauge) | `#dc2626` | | `COLORS.risk` |
| Days-waiting pill, past target | `#fef2f2` | `#c10007` | red-50 / red-700 |
| Days-waiting pill, within target | border `#e2e8f0` | `#314158` | border slate-200 / slate-700 |
| Overdue count | | `#e7000b` | red-600 |

### Health gauge

Share of plans on time. Gauge track: `#eef1f5`.

| Range | Color |
|---|---|
| 80% and above | `#12a37a` |
| 60–79% | `#e59a12` |
| Below 60% | `#dc2626` |

### Chamber run status (plan detail drawer)

| Status | Fill | Text | Tailwind |
|---|---|---|---|
| Completed | `#f0fdf4` | `#008236` | green-50 / green-700 |
| In Progress | `#eff6ff` | `#1447e6` | blue-50 / blue-700 |
| In Progress · over plan | `#fef2f2` | `#e7000b` | red-50 / red-600 |
| Not closed | `#fffbeb` | `#bb4d00` | amber-50 / amber-700 |
| Not Started | `#f1f5f9` | `#45556c` | slate-100 / slate-600 |

### Test item status (plan detail drawer)

| Status | Fill | Text | Tailwind |
|---|---|---|---|
| Result uploaded | `#f0fdf4` | `#008236` | green-50 / green-700 |
| Running | `#eff6ff` | `#1447e6` | blue-50 / blue-700 |
| Tested | `#ecfeff` | `#007595` | cyan-50 / cyan-700 |
| Pending | `#f8fafc` | `#62748e` | slate-50 / slate-500 |

### Approval steps (plan detail drawer)

| Step | Fill | Icon / number | Tailwind |
|---|---|---|---|
| Approved | `#dcfce7` | `#008236` | green-100 / green-700 |
| Current | `#fef3c6` | `#bb4d00` | amber-100 / amber-700 |
| Rejected | `#e2e8f0` | `#314158` | slate-200 / slate-700 |
| Upcoming | `#ffffff` + `#e2e8f0` border | `#cad5e2` | white / slate-300 |

### Indicators and notices

| Element | Colors | Tailwind |
|---|---|---|
| Live data dot | `#00bc7d` | emerald-500 |
| Snapshot dot, neutral insight dot | `#90a1b9` | slate-400 |
| Risk insight dot | `#fb2c36` | red-500 |
| Progress bar | `#00bc7d` on `#f1f5f9` | emerald-500 on slate-100 |
| Progress bar, over plan | `#fb2c36` on `#f1f5f9` | red-500 on slate-100 |
| Warning note | `#973c00` text on `#fffbeb`, `#fee685` border | amber-800 / amber-50 / amber-200 |
| Error message | `#c10007` on `#fef2f2` | red-700 / red-50 |
| Error panel | `#ffe2e2` border, `#fb2c36` icon | red-100 / red-500 |

## Neutrals

### Slate scale

| Tailwind | Hex | Used for |
|---|---|---|
| slate-50 | `#f8fafc` | Row and button hover, pending pill |
| slate-100 | `#f1f5f9` | Segmented track, progress track, row dividers, chart cursor |
| slate-200 | `#e2e8f0` | Default border; cards use it at 80% |
| slate-300 | `#cad5e2` | Hover border, toggle off, upcoming step |
| slate-400 | `#90a1b9` | Placeholders, future dates, neutral dots |
| slate-500 | `#62748e` | Labels, subtitles, table headers, axis ticks |
| slate-600 | `#45556c` | Secondary text, ghost buttons, Rejected badge |
| slate-700 | `#314158` | Body text, values, secondary buttons |
| slate-800 | `#1d293d` | Primary button hover, date text |
| slate-900 | `#0f172b` | Headings, primary button, selected states |

### Fixed surfaces and overlays

| Name | Value | Defined as | Used for |
|---|---|---|---|
| Page | `#f1f4f8` | `--background` | Page background behind every card |
| Surface | `#ffffff` | `white` | Cards, header bar, popovers, inputs |
| Sunken | `#eef1f5` | `bg-[#eef1f5]` | Plan detail drawer, gauge track |
| Chart grid | `#e9edf3` | `COLORS.grid` | Chart gridlines |
| Ink | `#0f172a` | `--foreground` | Body color, tooltip text, selection text |
| Selection | `#c7d7f5` | `::selection` | Highlighted text |
| Scrim | `rgba(15, 23, 42, 0.3)` | `slate-900/30` | Behind the plan detail drawer |
| Keyboard row focus | `rgba(239, 246, 255, 0.5)` | `blue-50/50` | Table row reached by keyboard |

## Controls

| Control | Colors | Tailwind |
|---|---|---|
| Primary button | `#0f172b`, hover `#1d293d`, white text | bg-slate-900 hover:bg-slate-800 text-white |
| Secondary button | `#e2e8f0` border, `#314158` text, hover `#f8fafc` | border-slate-200 text-slate-700 hover:bg-slate-50 |
| Ghost button | `#45556c` text, hover `#f1f5f9` | text-slate-600 hover:bg-slate-100 |
| Filter chip, selected | `#0f172b` fill, white text | bg-slate-900 text-white |
| Filter chip, idle | `#e2e8f0` border, `#45556c` text, hover border `#cad5e2` | border-slate-200 text-slate-600 hover:border-slate-300 |
| Segmented control | track `#f1f5f9`; active `#ffffff` + shadow-sm, `#0f172b` text; idle `#45556c` | bg-slate-100 / bg-white shadow-sm text-slate-900 / text-slate-600 |
| Toggle | on `#0f172b`, off `#cad5e2`, knob white | bg-slate-900 / bg-slate-300 |
| Active KPI card | `#0f172b` border + ring | border-slate-900 ring-1 ring-slate-900 |
| Input focus | `#2b7fff` border, ring `#2b7fff` at 15%, label `#1447e6` | border-blue-500 ring-2 ring-blue-500/15 text-blue-700 |
| Keyboard focus ring | `#2b7fff` at 40% | focus-visible:ring-2 ring-blue-500/40 |
| Dropdown checkmark, links | `#155dfc` | text-blue-600 |
| Dropdown hovered row | `#f1f5f9` | bg-slate-100 |
| Table header | `#62748e`, uppercase | text-xs font-semibold uppercase tracking-wide text-slate-500 |
| Table row | `#f1f5f9` divider, hover `#f8fafc` | border-b border-slate-100 hover:bg-slate-50 |

## Shadows

Every shadow is tinted with the ink color, `rgba(15, 23, 42)`.

| Element | Shadow |
|---|---|
| Card | `0 1px 3px rgba(15,23,42,.05), 0 1px 2px rgba(15,23,42,.04)` with `slate-200/80` border |
| KPI card | `0 1px 2px rgba(15,23,42,.04), 0 1px 3px rgba(15,23,42,.06)` |
| KPI card, hovered | `0 4px 14px rgba(15,23,42,.08)` |
| Popover, menu | `0 12px 32px rgba(15,23,42,.14)` |
| Side drawer | `-12px 0 32px rgba(15,23,42,.18)` over a `slate-900/30` scrim |
| Chart tooltip | `0 4px 16px rgba(15,23,42,.08)`, `#e2e8f0` border, 10px radius |

## Brand

| Name | Hex | Notes |
|---|---|---|
| LG red | `#A50034` | Defined as `COLORS.lg` in `ui.tsx` but nothing draws it yet. Keep it for the logo and brand marks. Used on data it would read as risk next to the reds above. |

## Inconsistencies to settle before copying

None is visible at a glance, but a second dashboard will multiply them.

1. **Three greens mean "done".** Charts and the gauge use `#12a37a`. Badges, KPI tiles, progress bars and the live dot use emerald (`#007a55`, `#00bc7d`). Run and test-item pills in the plan drawer use green (`#008236`, `PlanDetail.tsx`). Fix: switch the drawer pills to emerald, matching the badges.
2. **Plan Approval text has two shades.** The badge uses amber-800 (`#973c00`); the KPI icon, the current approval step and the "Not closed" pill use amber-700 (`#bb4d00`). Fix: use amber-700 for icons and amber-800 for text, and write that down in the shared tokens.
3. **Four reds.** Chart marks use `#dc2626`. Tailwind classes add red-500 `#fb2c36` (dots, bars), red-600 `#e7000b` (counts, over-plan pill) and red-700 `#c10007` (pill text). Fix for new dashboards: `#dc2626` for marks and fills, red-700 on red-50 for text.
4. **Hard-coded hexes are Tailwind 3 values.** `ui.tsx` and `globals.css` hard-code the old slate values (`#64748b` for axis ticks, `#cbd5e1` for scrollbars), while the classes render Tailwind 4 values (`#62748e`, `#cad5e2`). The tokens below use the Tailwind 4 values.

## Tokens

### CSS variables (any stack)

```css
/* RTMS dashboard palette. Paste into globals.css. */
:root {
  /* Surfaces */
  --rtms-page: #f1f4f8;           /* page background */
  --rtms-surface: #ffffff;        /* cards, header, popovers, inputs */
  --rtms-sunken: #eef1f5;         /* side drawer, gauge track */
  --rtms-hover: #f8fafc;          /* row and button hover */
  --rtms-track: #f1f5f9;          /* segmented track, progress track, dividers */
  --rtms-border: #e2e8f0;
  --rtms-border-strong: #cad5e2;  /* hover borders, toggle off */
  --rtms-chart-grid: #e9edf3;
  --rtms-selection: #c7d7f5;
  --rtms-scrim: rgba(15, 23, 42, 0.3);

  /* Text */
  --rtms-ink: #0f172a;            /* headings, values */
  --rtms-text: #314158;           /* body */
  --rtms-text-secondary: #45556c;
  --rtms-muted: #62748e;          /* labels, subtitles, axis ticks */
  --rtms-faint: #90a1b9;          /* placeholders, disabled */

  /* Lifecycle phases: chart series */
  --rtms-plan: #e59a12;
  --rtms-testing: #3b7ddd;
  --rtms-report: #8b5cf6;
  --rtms-completed: #12a37a;
  --rtms-rejected: #7b8494;

  /* Lifecycle phases: badge fill / text / border */
  --rtms-plan-bg: #fffbeb;       --rtms-plan-fg: #973c00;       --rtms-plan-border: #fee685;
  --rtms-testing-bg: #eff6ff;    --rtms-testing-fg: #1447e6;    --rtms-testing-border: #bedbff;
  --rtms-report-bg: #f5f3ff;     --rtms-report-fg: #7008e7;     --rtms-report-border: #ddd6ff;
  --rtms-completed-bg: #ecfdf5;  --rtms-completed-fg: #007a55;  --rtms-completed-border: #a4f4cf;
  --rtms-rejected-bg: #f1f5f9;   --rtms-rejected-fg: #45556c;   --rtms-rejected-border: #cad5e2;

  /* Time risk (overdue, past target). Never a phase. */
  --rtms-risk: #dc2626;
  --rtms-risk-bg: #fef2f2;
  --rtms-risk-fg: #c10007;

  /* Other status */
  --rtms-live: #00bc7d;
  --rtms-warning-bg: #fffbeb;
  --rtms-warning-border: #fee685;
  --rtms-warning-fg: #973c00;

  /* Actions */
  --rtms-primary: #0f172b;
  --rtms-primary-hover: #1d293d;
  --rtms-focus-ring: rgba(43, 127, 255, 0.4);
  --rtms-link: #155dfc;

  /* Brand mark only, not for data */
  --rtms-brand-lg: #a50034;

  /* Shadows */
  --rtms-shadow-card: 0 1px 3px rgba(15, 23, 42, 0.05), 0 1px 2px rgba(15, 23, 42, 0.04);
  --rtms-shadow-raised: 0 4px 14px rgba(15, 23, 42, 0.08);
  --rtms-shadow-popover: 0 12px 32px rgba(15, 23, 42, 0.14);
  --rtms-shadow-drawer: -12px 0 32px rgba(15, 23, 42, 0.18);
}
```

### Tailwind 4 (Next.js + Tailwind, like this app)

```css
/* RTMS palette for Tailwind 4. Paste under @import "tailwindcss" in globals.css.
   Neutrals and badge tints stay on Tailwind's built-in scales. */
:root {
  --background: #f1f4f8;
  --foreground: #0f172a;
}

@theme {
  /* Surfaces: bg-page, bg-sunken, stroke-chart-grid */
  --color-page: #f1f4f8;
  --color-sunken: #eef1f5;
  --color-chart-grid: #e9edf3;

  /* Lifecycle phases: bg-plan, text-testing, fill-report ... */
  --color-plan: #e59a12;
  --color-testing: #3b7ddd;
  --color-report: #8b5cf6;
  --color-completed: #12a37a;
  --color-rejected: #7b8494;

  /* Time risk only */
  --color-risk: #dc2626;

  /* Brand mark only */
  --color-brand-lg: #a50034;

  /* shadow-card, shadow-raised, shadow-popover, shadow-drawer */
  --shadow-card: 0 1px 3px rgba(15, 23, 42, 0.05), 0 1px 2px rgba(15, 23, 42, 0.04);
  --shadow-raised: 0 4px 14px rgba(15, 23, 42, 0.08);
  --shadow-popover: 0 12px 32px rgba(15, 23, 42, 0.14);
  --shadow-drawer: -12px 0 32px rgba(15, 23, 42, 0.18);
}

::selection { background: #c7d7f5; color: #0f172a; }
```

Class recipes used across the RTMS components:

| Element | Classes |
|---|---|
| Plan Approval badge | `bg-amber-50 text-amber-800 border-amber-200` |
| Testing badge | `bg-blue-50 text-blue-700 border-blue-200` |
| Report Approval badge | `bg-violet-50 text-violet-700 border-violet-200` |
| Completed badge | `bg-emerald-50 text-emerald-700 border-emerald-200` |
| Rejected badge | `bg-slate-100 text-slate-600 border-slate-300` |
| Past-target pill | `bg-red-50 text-red-700` |
| Card | `bg-white border border-slate-200/80 rounded-2xl shadow-card` |
| Primary button | `bg-slate-900 text-white hover:bg-slate-800` |
| Secondary button | `border border-slate-200 text-slate-700 hover:bg-slate-50` |
| Selected chip | `bg-slate-900 text-white` |
| Segmented control | `bg-slate-100 p-1`, active `bg-white shadow-sm text-slate-900` |
| Focus ring | `focus-visible:ring-2 focus-visible:ring-blue-500/40` |
| Table header | `text-xs font-semibold uppercase tracking-wide text-slate-500` |
| Table row | `border-b border-slate-100 hover:bg-slate-50` |

### TypeScript (Recharts)

Matches `frontend/src/app/_rtms/ui.tsx`, with `muted` updated to the Tailwind 4 slate-500 that the text classes render.

```ts
// One meaning per hue. Phases are the lifecycle series; red is reserved for time risk
// (overdue, sign-offs past target) and never marks a phase.
export const COLORS = {
  ink: "#0f172a",
  muted: "#62748e",
  grid: "#e9edf3",
  amber: "#e59a12",
  blue: "#3b7ddd",
  violet: "#8b5cf6",
  green: "#12a37a",
  graphite: "#7b8494",
  risk: "#dc2626",
  lg: "#a50034",
};

export const PHASE_COLOR: Record<string, string> = {
  "Plan Approval": COLORS.amber,
  Testing: COLORS.blue,
  "Report Approval": COLORS.violet,
  Completed: COLORS.green,
  Rejected: COLORS.graphite,
};

export const PHASE_BADGE: Record<string, string> = {
  "Plan Approval": "bg-amber-50 text-amber-800 border-amber-200",
  Testing: "bg-blue-50 text-blue-700 border-blue-200",
  "Report Approval": "bg-violet-50 text-violet-700 border-violet-200",
  Completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Rejected: "bg-slate-100 text-slate-600 border-slate-300",
};

export const healthColor = (pct: number) =>
  pct >= 80 ? COLORS.green : pct >= 60 ? COLORS.amber : COLORS.risk;

export const AXIS_TICK = { fontSize: 12, fill: COLORS.muted };
export const CURSOR_FILL = "#f1f5f9";
export const GAUGE_TRACK = "#eef1f5";
export const TOOLTIP_STYLE = {
  borderRadius: 10,
  border: "1px solid #e2e8f0",
  fontSize: 13,
  boxShadow: "0 4px 16px rgba(15,23,42,0.08)",
};
```
