 iosense integratio# Connecting a dashboard to real IOsense data

A reusable playbook written from the RTMS 3.0 dashboard (LG, Oct 2026). It covers what went wrong when we moved from mock data to real IOsense data, the process that worked, and the code pattern to copy into the next dashboard.

Reference implementation: `frontend/src/app/_rtms/` in this repo. The four files that matter are `iosense.config.ts`, `auth.ts`, `source.ts` and `data.ts`. Everything else is UI.

---

## 1. Where we started and what the problems were

The first version (`rtms-demo/`) rendered a deterministic mock dataset. Switching to real data hit six problems. Each one will come back on any new dashboard, so they are listed with the fix we settled on.

| # | Problem | Why it happened | How we resolved it |
|---|---|---|---|
| 1 | **Build machine cannot reach IOsense.** The LG server (`http://10.102.120.46:3002`) is on-prem, reachable only inside the LG network or over SSH. The dashboard could not be developed against the API. | Network isolation, no VPN from the build box. | Two data sources behind one interface: `live` (browser calls the API) and `snapshot` (a JSON export bundled at build time). Both return the same row shape, so the UI never knows which one it got. See section 4. |
| 2 | **Username/password login was not usable.** The CLAUDE.md template assumes a login page with credentials from `.env`. The customer would not hand over credentials, and a static site cannot keep a secret anyway. | Static export: anything in `NEXT_PUBLIC_*` ships to the browser. | Sign in with an **IOsense SSO token** (IOsense → Profile → Generate Token → Sso Token Copy). The browser exchanges it with `GET /api/retrieve-sso-token/{ssoToken}` and keeps the returned session token in `sessionStorage` only. No credential is ever in the build. |
| 3 | **The SSO token does not work as a bearer token.** First attempts sent it as `Authorization: Bearer <sso>` and as `authToken` and got `Invalid Authorization Bearer!`. | The SSO token is a one-time 64-hex exchange token, not a session. | Always exchange first. The exchange response is `{success, token: "Bearer eyJ…", organisation, userId}`; strip the `Bearer ` prefix before storing. |
| 4 | **Nothing documents which device / sensor holds which field.** Table data comes back as `{D0: …, D1: …}` with no names. Guessing columns from CSV headers was wrong in several places (e.g. Result_Upload has `F1–F5` sitting between `D19` and `D20`). | IOsense tables are devices; column names live in the device's sensor config, not in the row payload. | Read each table's **Sensors Config** screen (Edit Device → Sensors Config), or the `devices/1/20` response (`sensors[].sensorId → sensorName`), and write the map once into `iosense.config.ts`. All other code refers to `DEVICES.testPlan.sensors.name`, never to `"D2"`. |
| 5 | **Exports are partial and lossy.** UI CSV exports cap at 50/200 rows, drop `createdAt`, drop JSON columns (Result_Plan `D7`), and format dates as `dd/mm/yyyy HH:MM:SS` in IST. | CSV export is meant for humans. | Prefer "Copy as cURL + response" dumps from browser devtools (they are real `getRows3` responses). Use CSV only as a fill-in. The snapshot builder normalises CSV back to API form (dates → epoch ms, JSON text → objects) and lets API rows win over CSV rows on merge. |
| 6 | **Stored data lags reality.** The "current stage" label keeps naming a stage after it has approved. Test-run `status` stays "Not Started" after the run finished. Result reports point at plans that were deleted. | Application-level fields are written by the IOsense app at certain moments only. | Derive state in the adapter instead of trusting labels: approvals on record decide the stage, result uploads and timestamps decide run status, a report with no plan row is an orphan and is not counted. Every such rule is written down in `iosense.md` with the evidence. |

Two things that were **not** problems and that we should not re-solve: CORS (the server replies `Access-Control-Allow-Origin: *`, so the browser can call it directly) and pagination (`getRows3` returns `totalCount`, so page 1 tells you how many more pages to fetch).

---

## 2. The process that worked

Follow this order. Each step produced something the next step needs.

1. **Collect evidence from the real UI before writing code.** On a machine inside the network, open the IOsense web app with devtools → Network. For every screen the dashboard will replicate, right-click the request → Copy as cURL (cmd), and save the response body under it in a `.txt` file. Also export each table as CSV. Copy those files to the repo root.
2. **Git-ignore the raw dumps immediately.** The cURL text contains a live bearer token. Our `.gitignore` has `/*.txt` and `/data_entry_*.csv` for exactly that reason.
3. **Map every field.** Open each device's Sensors Config and write the `devID → {fieldName: "Dn"}` table into `iosense.config.ts`. Note the quirks in comments (gaps, F-columns, epoch-ms vs ISO, JSON stored as text).
4. **Write the three plumbing files** (`config`, `auth`, `source`) against the recorded responses. Keep rows in the raw API shape; do not reshape them here.
5. **Build the snapshot** from the dumps (`node scripts/build-snapshot.mjs ..`) so the dashboard runs offline with real rows. Commit `snapshot.json`; it carries no auth data.
6. **Write the adapter** (`data.ts`) that turns raw rows into domain objects. Every interpretation rule goes into `iosense.md` with the example that justified it.
7. **Stand in for the server.** We verified live mode against a local server that replays the recorded responses through the same contracts (paging, 401 handling, CORS preflight). The real server was only called for the SSO exchange, from inside the network.
8. **Record the API usage** in `iosense.md`: every endpoint, method, body, what it is used for, and which calls are write calls that must never be made (for LG: `LGEC/updateTestLogs`).
9. **Deploy as a static site over plain http** inside the customer network. The API is http, so an https page cannot call it (mixed content). Set `NEXT_PUBLIC_RTMS_DATA_SOURCE=live` in `.env.production.local` and build.

---

## 3. Configuration

`frontend/.env.example` (copy to `.env.production.local`; everything here is public in the browser):

```env
# "live" calls the IOsense API from the browser; anything else uses the bundled snapshot.json
NEXT_PUBLIC_RTMS_DATA_SOURCE=live
# IOsense backend and the organisation header its web app sends
NEXT_PUBLIC_IOSENSE_API_URL=http://10.102.120.46:3002
NEXT_PUBLIC_IOSENSE_ORGANISATION=http://10.102.120.46
# How far back to load time-windowed calls, in days
NEXT_PUBLIC_RTMS_TESTLOG_DAYS=180
```

`iosense.config.ts` is the only file that knows device IDs, sensor IDs and paths:

```ts
export const IOSENSE = {
  apiUrl: (process.env.NEXT_PUBLIC_IOSENSE_API_URL ?? "http://10.102.120.46:3002").replace(/\/+$/, ""),
  organisation: process.env.NEXT_PUBLIC_IOSENSE_ORGANISATION ?? "http://10.102.120.46",
  dataSource: process.env.NEXT_PUBLIC_RTMS_DATA_SOURCE === "live" ? ("live" as const) : ("snapshot" as const),
  pageSize: 200,
  testLogDays: Number(process.env.NEXT_PUBLIC_RTMS_TESTLOG_DAYS ?? 180),
};

// Read-only calls only. Write endpoints are listed in iosense.md and never referenced here.
export const ENDPOINTS = {
  retrieveSsoToken: (sso: string) => `/api/retrieve-sso-token/${encodeURIComponent(sso)}`,
  getRows: "/api/account/table/getRows3",                       // PUT {devID, limit, page, rawData, exactMatch}
  testLogs: (page: number, limit: number) => `/api/account/LGEC/testLogs/${page}/${limit}`, // PUT {startTime, endTime, devID, search}
};

export const DEVICES = {
  testPlan: {
    devID: "Test_Plan",
    sensors: { id: "D0", name: "D2", uploadedDate: "D7" /* epoch ms */, status: "D13", stagesJson: "D19" /* JSON text */ },
  },
  // … one entry per table/device, every sensor commented with its screen name
} as const;

export const TABLE_DEVICES = [DEVICES.testPlan /* , … */] as const;
```

Rule: code outside this file never contains a `"D<n>"` string or a `devID` literal.

---

## 4. The data layer (copy these three pieces)

### 4.1 Auth: SSO token → session token in `sessionStorage`

```ts
const KEY = "rtms.iosense.accessToken";

export const getToken = () => { try { return sessionStorage.getItem(KEY); } catch { return null; } };
export const setToken = (t: string) => { try { sessionStorage.setItem(KEY, t.trim().replace(/^Bearer\s+/i, "")); } catch {} };
export const clearToken = () => { try { sessionStorage.removeItem(KEY); } catch {} };

// IOsense error bodies look like {"success":false,"errors":["…"]}
export function iosenseError(json: unknown, fallback: string): string {
  const j = json as { errors?: unknown; message?: unknown } | null;
  if (Array.isArray(j?.errors) && j.errors.length) return j.errors.map(String).join("; ");
  if (typeof j?.message === "string" && j.message) return j.message;
  return fallback;
}

export async function signInWithSso(ssoToken: string): Promise<void> {
  const res = await fetch(`${IOSENSE.apiUrl}${ENDPOINTS.retrieveSsoToken(ssoToken.trim())}`, {
    headers: { Accept: "application/json", organisation: IOSENSE.organisation, "ngsw-bypass": "true" },
  });
  const json = (await res.json().catch(() => null)) as { success?: boolean; token?: string } | null;
  if (!res.ok || !json?.success || typeof json.token !== "string")
    throw new Error(`SSO token was not accepted: ${iosenseError(json, `HTTP ${res.status}`)}`);
  setToken(json.token);
}

// Session tokens are JWE strings ("eyJ…"); SSO tokens are 64 hex characters.
export const looksLikeSessionToken = (v: string) => /^(Bearer\s+)?eyJ/i.test(v.trim());
```

Extras that proved useful:
- A link can carry the token as a URL fragment: `http://<host>/#sso=<token>`. Fragments never reach a server. Read it once with `takeSsoFromUrl()` and `history.replaceState` it away.
- The sign-in form accepts either an SSO token or a pasted session token (`looksLikeSessionToken`), which saves a round trip when debugging.

### 4.2 Source: one `put()` helper, one pager, one `fetchTables()`

```ts
export interface TableRow { devID: string; data: Record<string, unknown>; createdAt?: string }
export class AuthRequiredError extends Error {}

async function put<T>(path: string, body: unknown, token: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${IOSENSE.apiUrl}${path}`, {
      method: "PUT",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        organisation: IOSENSE.organisation,
        "ngsw-bypass": "true",
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(`Could not reach IOsense at ${IOSENSE.apiUrl}. The API is http and only reachable inside the network.`);
  }
  const json = (await res.json().catch(() => null)) as { success?: boolean; data?: T } | null;
  const error = iosenseError(json, `IOsense ${path} returned HTTP ${res.status}`);
  // A bad/expired session comes back as {"success":false,"errors":["Invalid Authorization Bearer! …"]}, not always as 401.
  if (res.status === 401 || res.status === 403 || /authori[sz]ation|authentication|log+ing-?in/i.test(error))
    throw new AuthRequiredError(`Your IOsense session has expired or was rejected (${error}). Sign in again.`);
  if (!res.ok || !json || json.success === false || json.data === undefined) throw new Error(error);
  return json.data;
}

// Page 1 gives the total; fetch the rest 4 pages at a time.
async function allPages<R>(fetchPage: (page: number) => Promise<{ total: number; rows: R[] }>, pageSize: number) {
  const first = await fetchPage(1);
  const pages = Math.ceil(first.total / pageSize);
  const rest: R[][] = [];
  for (let p = 2; p <= pages; p += 4) {
    const batch = Array.from({ length: Math.min(4, pages - p + 1) }, (_, i) => fetchPage(p + i).then((r) => r.rows));
    rest.push(...(await Promise.all(batch)));
  }
  return [...first.rows, ...rest.flat()];
}

function getTableRows(devID: string, token: string) {
  const limit = IOSENSE.pageSize;
  return allPages(async (page) => {
    const d = await put<{ totalCount: number; rows: TableRow[] }>(ENDPOINTS.getRows, { devID, limit, page, rawData: true, exactMatch: false }, token);
    return { total: d.totalCount, rows: d.rows ?? [] };
  }, limit);
}

export function fetchTables(): Promise<TableSet> {
  return IOSENSE.dataSource === "live" ? fetchLive() : fetchSnapshot();
}
```

Design points to keep:
- **Same row shape for live and snapshot.** `{devID, data: {D0..}, createdAt}` is what `getRows3` returns; the snapshot builder writes exactly that. The adapter has one code path.
- **Per-device fault isolation.** Secondary devices (13 chambers) are fetched with `Promise.allSettled`; one failure becomes a warning banner, not a blank page. An `AuthRequiredError` from any of them still signs the user out.
- **Snapshot loader validates.** It throws if a configured table is missing from `snapshot.json`, so a stale snapshot fails loudly at load rather than silently showing zeros.

### 4.3 App wiring (load → sign-in → error states)

```ts
useEffect(() => {
  (async () => {
    try {
      const sso = IOSENSE.dataSource === "live" ? takeSsoFromUrl() : null;
      if (sso) await signInWithSso(sso);
      const data = buildDataset(await fetchTables());
      setLoad({ status: "ready", data });
    } catch (e) {
      if (e instanceof AuthRequiredError) { clearToken(); setLoad({ status: "signin", message: e.message }); }
      else setLoad({ status: "error", message: String(e) });
    }
  })();
}, [attempt]);
```

Three load states: `signin` (show the SSO form), `error` (show the message with a Retry), `ready`. "Reload" bumps `attempt`; "Sign out" clears the token and returns to `signin`.

---

## 5. The adapter (`data.ts`): rules for turning rows into facts

Keep the raw rows out of components. One function, `buildDataset(set: TableSet): Dataset`, produces typed domain objects. Patterns that carried over cleanly:

- **Tolerant readers.** `str()` turns `null`, `"N/A"`, `"None"`, `":"` into `""`; `num()` and `epoch()` (epoch ms, must be `> 1e11`) return `null` on junk; `obj()` accepts a JSON object or JSON text; `list()` accepts an array or JSON-array text. Every field read goes through one of these.
- **Join on IDs, not names.** Test_Item → Test_Plan on plan ID, Result_Plan_Approval → Result_Plan on result ID, test-run logs → items on `planId`/`itemId`.
- **Trust records over labels.** Stage = first stage in the configured chain without an `APPROVED` record. Run status = uploaded result > stored closed status > stored "In Progress" > inferred from start/end times.
- **Count only what exists.** Live: every Test_Plan row and nothing else. Reports whose plan has no row are listed as orphans and shown in a notice, not counted.
- **Surface data gaps in the UI.** `missingHistory`, `warnings`, `orphanReports`, `planRowMissing` and `loggedStatus` vs shown status are all carried on the dataset so the screen can say "this may be stale" instead of looking authoritative.
- **Placeholders are named.** `WAIT_TARGET_DAYS = 7` with a comment that the lab has not set a target.

---

## 6. Snapshot mode: `scripts/build-snapshot.mjs`

Takes the raw dumps from the repo root and writes `src/app/_rtms/snapshot.json` (no auth data copied).

```
cd frontend && node scripts/build-snapshot.mjs ..     # exportDir defaults to .., out to src/app/_rtms/snapshot.json
npm run build
```

What it does, in order:
1. Splits each `.txt` on `curl --url`, decodes Windows `^` escaping, parses the first JSON value after the headers.
2. From `devices/1/20` responses builds `columnNames[devID]["Sensor Name"] = "Dn"`.
3. From `getRows3` responses collects rows in API shape. From `LGEC/testLogs` responses collects run logs by `_id`.
4. Parses CSVs with a proper quoted-field parser, matches a CSV to a table by exact header-set match, converts IST display dates back to epoch ms and JSON text to objects.
5. Merges per table on a key (`D0` for most, composite keys for approval tables); API rows win.
6. `exportedAt` = newest CSV timestamp in the filename, else newest `createdAt`.

Its limits are the snapshot's limits: whatever was exported is what the dashboard shows, and the UI says so with an "exported on" badge and a missing-history notice.

---

## 7. Checklist for the next dashboard

Before coding:
- [ ] cURL + response dumps for every call, saved to `*.txt`; CSV exports as backup; both git-ignored.
- [ ] Sensors Config screenshots/notes for every device; `iosense.config.ts` written and reviewed.
- [ ] Write endpoints identified and listed in `iosense.md` as "never call".

Plumbing:
- [ ] `.env.example` with `NEXT_PUBLIC_*` only; no token, no password, ever.
- [ ] `auth.ts`: SSO exchange, sessionStorage, `iosenseError`, `AuthRequiredError` mapping (status 401/403 **and** the "Invalid Authorization Bearer" body).
- [ ] `source.ts`: `put()`, `allPages()`, `fetchLive()`, `fetchSnapshot()`, identical row shape.
- [ ] Partial-failure handling with `Promise.allSettled` for secondary devices.
- [ ] `snapshot.json` built and committed; loader throws on a missing table.

Adapter & UI:
- [ ] All field access via `DEVICES.x.sensors.y`; no `"D7"` literals in components.
- [ ] Interpretation rules written in `iosense.md` with the evidence row that justified each.
- [ ] Data gaps (missing history, orphans, stale statuses, failed devices) shown on screen.

Deployment:
- [ ] Static export, served over **http** inside the customer network (http API cannot be called from an https page).
- [ ] `NEXT_PUBLIC_RTMS_DATA_SOURCE=live` in the production env; snapshot stays the default for dev/demo builds.
- [ ] Verified live load, expired-session → sign-in, one-device failure → warning, sign out → sign-in.

---

## 8. IOsense API facts worth remembering

| Call | Shape | Notes |
|---|---|---|
| `GET /api/retrieve-sso-token/{sso}` | → `{success, token: "Bearer eyJ…", organisation, userId}` | Needs header `organisation`. Only way to turn an SSO token into a session. |
| `PUT /api/account/table/getRows3` | body `{devID, limit, page, rawData: true, exactMatch: false}` → `data.totalCount`, `data.rows[] {devID, data{D0..}, createdAt}` | Tables are devices. `limit` 200 worked. Dates are epoch-ms strings; JSON columns are JSON text. |
| `PUT /api/account/devices/1/20` | body `{search:{all:[…]}, filter:[], order:"default", sort:"AtoZ"}` → `data.data[] {devID, sensors[] {sensorId, sensorName}}` | The column-name source. |
| `PUT /api/account/LGEC/testLogs/{page}/{limit}` | body `{startTime, endTime, devID, search:{}}` → `data.totalCount`, `data.data[]` | LG-specific custom endpoint; time-windowed, named fields. |
| Headers on every call | `Authorization: Bearer <session>`, `organisation: <org url>`, `ngsw-bypass: true` | `organisation` is the IOsense web origin, not the API origin. |
| Error body | `{"success":false,"errors":["…"]}` | Can arrive with HTTP 200. Always check `success` and `errors`, not only the status. |

Server-specific values (host, org, device IDs, chamber list, column maps, interpretation rules) live in `iosense.md` and `iosense.config.ts` and must be re-collected for each customer.
