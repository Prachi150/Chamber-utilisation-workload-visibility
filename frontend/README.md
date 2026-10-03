# Chamber Utilisation dashboard

A plant-level capacity and workload dashboard for the reliability test lab. It answers how much
chamber capacity is in use, which chambers are occupied or idle, how much capacity is free, and
what work is coming next. It complements the existing Overview, Chamber Detail and Test Detail
screens and does not duplicate them.

The page is a Gantt timeline of every chamber's planned, running and completed tests, plus
downtime. You can switch between Daily, Weekly and Monthly scales, and clicking a bar opens that test.

**Export Excel** downloads an `.xlsx` with every test plan in the selected range and filters,
plus a per-chamber summary sheet.

All commands use port **8424**.

```bash
npm install
npm run dev          # http://localhost:8424
npm run build && npm run start
npm test             # unit tests for the utilisation engine (vitest)
npm run test:e2e     # Playwright end-to-end tests (starts the server on 8424)
```

Append `?now=2026-10-01T10:00` to pin the reference clock for demos. Filters are kept in the URL
(`range` or `from`/`to`, `chamber`, `type`, `category`, `status`), so any view can be shared.

## Architecture

```
mock data source ─┐
(on-prem adapter) ┴► ChamberDataSource ► workloadService ► utilisation engine ► dashboard model ► components
                       services/data-source     services/      lib/utilisation      buildDashboardModel  components/dashboard
```

| Layer | Location | Notes |
|---|---|---|
| Domain types | `src/types/domain.ts` | Chamber, TestRun, DowntimeEvent, DataCoverage |
| Data source port | `src/services/data-source/types.ts` | The only interface to swap for real APIs |
| Mock data | `src/services/data-source/mock/` | Seeded, deterministic, 20 chambers, internally consistent |
| Utilisation rule | `src/lib/utilisation/definition.ts` | `ACTIVE_DEFINITION`, a single switch for the business formula |
| Periods & buckets | `src/lib/utilisation/periods.ts` | Day → hours, Week → days, Month → weeks |
| Aggregation | `src/lib/utilisation/aggregate.ts` | Per-chamber hours, utilisation and live state for the timeline, drill-down and export |
| Timeline axis | `src/lib/timeline/scale.ts` | Daily / Weekly / Monthly columns and bar lane packing |
| UI | `src/components/dashboard/` | Pure components that take model slices as props |

### Calculation rules (prototype)

- In-service hours = occupied + downtime + idle, with no overlaps (covered by unit tests).
- Utilisation % = occupied ÷ capacity × 100. Capacity is in-service calendar hours; downtime is
  **not** removed until the business confirms the rule.
- Time after "now" counts the current plan and is drawn hatched or dashed.
- Test-type, category and status filters narrow *occupied* hours only. Idle time and downtime stay
  physical, and other tests appear as their own segment.
- Periods outside data coverage, or before a chamber was commissioned, show **N/A**, never 0%.

### Hand-off to existing pages

`<ChamberUtilisationDashboard navigation={{ openChamberDetail, openTestDetail }} />`. With no
`navigation` prop, the drill-down drawer shows the hand-off buttons disabled. No routes are invented.

See `../iosense.md` for the integration contract and open business questions.
