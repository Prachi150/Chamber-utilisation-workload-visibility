# IOsense / on-prem API tracking

## Current state – Chamber Utilisation dashboard (prototype)

**No IOsense or on-prem API calls are made yet.** As requested, the dashboard
runs on a synthetic, deterministic data layer while it is designed separately
from the on-prem application. The UI shows a "Prototype · synthetic data" badge
whenever the active source is synthetic.

| Function ID | Purpose | Status |
|---|---|---|
| — | Chamber master list | Mock (`src/services/data-source/mock`) |
| — | Test runs (planned / running / completed) | Mock |
| — | Chamber downtime (maintenance / calibration / breakdown) | Mock |

## Integration contract

All data enters through one port: `ChamberDataSource.getWorkload({ from, to }, { asOf })`
in `frontend/src/services/data-source/types.ts`. It must return a `WorkloadDataset`
(`frontend/src/types/domain.ts`):

- `chambers[]`: id, name, model, bay, supported test types, in-service window
- `tests[]`: planned start/end, actual start/end, expected end, status, part/category/type
- `downtime[]`: start/end, reason, scheduled flag
- `coverage`: `historyFrom` / `planningHorizon` (periods outside this window render as **N/A**, never 0%)

To connect real data:

1. Implement an adapter (for example `data-source/onprem/onpremDataSource.ts`) that maps the
   on-prem chamber, test-log and downtime APIs onto `WorkloadDataset`.
2. Register it in `data-source/index.ts` and set `NEXT_PUBLIC_WORKLOAD_SOURCE`.
3. Record every function ID used in the table above.

## Open business questions

- **Utilisation denominator.** It currently uses calendar in-service hours, and downtime is *not*
  removed. An alternative (`NET_OF_DOWNTIME_BASIS`) is already in
  `frontend/src/lib/utilisation/definition.ts`; switch `ACTIVE_DEFINITION` once the rule is confirmed.
- **Planned vs actual source.** The prototype compares each test's planned slot with its recorded
  run time. Confirm which planning system field holds the planned schedule.
- **Plant time zone.** Buckets currently use the browser's local time zone.
