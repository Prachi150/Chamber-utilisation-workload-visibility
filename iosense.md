# IOsense integration – Chamber Utilisation (LG reliability lab)

Data comes from LG's on-prem IOsense (`http://10.102.120.46:3002`), which is reachable only inside the LG network. The browser reads it **live**, signed in with the IOsense SSO token in the page's address (`?token=`); there is no sign-in form. The dashboard has no built-in data, so outside LG's network it shows only the "Open this dashboard from IOsense" message. The pattern follows `IOSENSE_INTEGRATION_GUIDE.md` (RTMS): one config file, SSO sign-in, a static site.

Code: `frontend/src/services/data-source/iosense/` (`config.ts`, `auth.ts`, `source.ts`, `adapter.ts`, `iosenseDataSource.ts`).

**Preview mode** (made-up data) is for working on the dashboard outside LG: our server's web server is started with `PREVIEW=1`, which adds `"preview": true` to the settings it serves, and `next dev` turns it on by itself. The dashboard then answers its own IOsense calls from the test fixtures, moved forward so today always has data, and shows "Preview · made-up data" in the header. Never set `PREVIEW=1` at LG.

Tests cannot reach IOsense either. They run against a stand-in (`frontend/src/tests/replay.ts`, and a `fetch` stub in `iosense.test.ts`) that follows the recorded API contract and serves made-up rows (`frontend/src/tests/fixtures/testLogs.ts`). None of this ships in the app.

The API was mapped from cURL dumps of LG's web app, kept in the repo root and git-ignored (`/*.txt`, `/*.csv`): they hold a bearer token and customer data.

## API calls

Read-only. Headers on every call: `Authorization: Bearer <session>`, `organisation: http://10.102.120.46`, `ngsw-bypass: true`. CORS is open (`Access-Control-Allow-Origin: *`).

| Call | Used for | Notes |
|---|---|---|
| `GET /api/retrieve-sso-token/{ssoToken}` | Sign-in | Returns `{success, token: "Bearer eyJ…"}`. The session token is kept in `sessionStorage` only. |
| `PUT /api/account/LGEC/testLogs/{page}/{limit}` | Every test run on the timeline | Body `{startTime, endTime, devID, search: {}}` (ISO). Returns runs **overlapping** the window, with `totalCount` for paging. One call per chamber; page size 100. |
| `PUT /api/account/deviceData/lastDP` | Latest temperature and humidity per chamber, and its **Runtime signal** | Body `{devID, sensors: ["D0", "D1", "D2", "D3", "D20"]}` → `{devID, data: {D0: {time, value}, …}}`. Values are text; a sensor without readings is `[]`. **D20** is 1 while the chamber runs and 0 when it is switched off; with LG's test logs it gives each chamber's status **right now**: **Running** = D20 1 and a test In Progress or in Downtime; **Idle** = D20 1 and no test running; **Inactive** = D20 0, whatever the logs say. The latest D20 value counts however old it is. The Idle and Inactive KPI cards count these; for a period that does not include today they show "—". A chamber whose controller stopped reporting still returns its last climate values (31 Oct: Chamber 12's were from 28 Oct, Chamber 11's from January); they are shown as LG's cards show them, with the time they were taken in the chamber panel. Loaded on open, sign-in and Refresh. |
| `PUT /api/account/LGEC/runTimeDownTime` | Runtime and Downtime per chamber | Body as above, for exactly the selected date range. LG sends an inclusive end (`…T18:29:59.999Z` = 23:59:59.999 IST), and so do we. Returns `{runTime, downTime}` in **seconds**. Shown as LG shows it: whole hours, rounded down. |
| `GET /api/account/LGEC/testplans?skip={n}&limit=25&categoryId={id}` | Suggested tests (the bulb by each chamber, and **Suggestions** in the header) | Returns `{success, totalCount, data[]}`: one category's reliability test plans, **newest first** (`createdAt`). Each plan has `testItems[]` with `status` ("Not Started" until booked) and `suggestedChambers[]`, worked out on request: `{devID, devName, category, reason, startTime, availableAt?, remainingTimeMs?, runningTest?}` where `category` is `clubbing` (an identical test is running; `runningTest.testName`, `endDateTime`), `idle`, or `busy` (`availableAt`). Read for the 7 categories below, 2 at a time, 25 plans a page, until a page reaches back before the selected range. Only **approved** plans **created** in the range, and their items still Not Started, are shown: a plan awaiting approval (`status` "Test Plan Under Approval : …") cannot be tested yet, so its items get no suggestions although LG lists some. `clubbing` means the item can run alongside the identical test already in the chamber. `Non_Chamber_Tests` is dropped. A page of 25 is about 160 KB. Approvers, requester, watchers and `approvalData` (names and e-mail addresses) are never read. |

**Never call:** `PUT /api/account/LGEC/updateTestLogs`. It is a write call; it appears in the recordings because the LG UI saved a test while they were captured.

Recorded but **not used**:

- `GET /api/account/LGEC/suggestedChambers?planId&itemId&categoryId`: one item's suggested chambers, the same list `testplans` already carries per item (plus `itemName`, `specification`, `sampleQuantity`, `fetchedAt`). Using it would mean one call per item.
- `PUT /api/account/table/getRows3` with `{devID: "Test_Item", limit, page, rawData: true}`: every test item ever planned (4,852 on 20 Nov 2026) as `D0` itemId, `D1` planId, `D2` category, `D3` type, `D4` name, `D5`/`D6` condition and specification, `D7` samples. It has no status and no dates, so it cannot tell which items are pending.

- `devices`, `devices/1/20`: device list and sensor names.
- `GET /api/account/deviceData/lastDataPoints`: every device's latest data time, `{devID: {time, value}}` (what LG's device page shows). On 31 Oct, 11:49 IST, 11 chambers had reported within the minute and Chamber 05 not since 23 Oct. Not used: a chamber's status comes from D20 alone.
- `userEntity/fetch`, `notif/all`.

## Test plan categories (`categoryId`)

`testplans` is asked per category. These are LG's product categories as its category list had them on 20 Nov 2026 (`{success, data: [{id, name, description, testPlanStages, resultReportStages, …}]}`; only `id` and `name` are used, the approvers in the stages never). They are configured in `PLAN_CATEGORIES` in `config.ts`; a new category in LG needs adding there. The list's "Testing Category", "Testing Category 2" and "Testing Category 3" are test entries and left out.

| categoryId | Category |
|---|---|
| ae96a52b-2452-4c1d-913b-1c24ca162adf | WashingMachine |
| f451c173-3f02-46c9-ba01-f8e978fcfeb3 | W/P - Water Purifier |
| bedfe577-fa22-4e33-839a-32f48678f6ee | C/F - Ceiling Fan |
| cd57d1a7-b86a-459f-a184-1138ca75c344 | MWO - Microwave |
| 2db5f316-30e8-4fcb-9259-adcdba03cf65 | AC - Air Conditioner |
| d8ac8fae-9afc-40e4-a33a-7674a2df0b61 | REF - Refrigerator |
| cba67dd0-de40-468f-8261-cf6399cc3b5f | Others |

## Chambers (`devID` → name)

All 12 devices of type "Environmental Chamber Test Machine" (from `GET /api/account/devices`, 31 Oct 2026) are on the dashboard, in the Overview dashboard's order. They are configured in `CHAMBERS` in `config.ts`.

| devID | Name (as on the Overview) | IOsense device name | Format |
|---|---|---|---|
| LGPLC_J1 | Chamber 01 | Chamber 1 (tag "Chamber 7") | 1 |
| LGPLC_K1 | Chamber 04 | Chamber 4 | 1 |
| LGPLC_H1 | Chamber 05 | Chamber 5 | 1 |
| LGPLC_E1 | Chamber 07 | Chamber 7 (tag "Chamber 1") | 1 |
| LGPLC_N1 | Chamber 08 | Chamber 8 | 2 |
| LGPLC_M1 | Chamber 09 | Chamber 9 | 2 |
| LGPLC_L1 | Chamber 11 | Chamber 11 | 2 |
| LGPLC_A1 | Chamber 12 | Chamber 12 | 2 |
| LGPLC_G1 | Chamber B | Chamber B | 2 |
| LGPLC_D1 | Chamber C | Chamber C | 2 |
| LGPLC_B1 | Chamber D | Chamber D | 2 |
| LGPLC_C1 | Chamber F | Chamber F | 2 |

- **Names** follow the Overview ("Chamber 01"). In IOsense they have no leading zero, and some carry trailing spaces.
- **J1/E1 tags are swapped.** The Overview shows J1's tests under Chamber 01, so names win over tags. The Overview's link for Chamber 09 opens `devID=LGPLC_M1`, which matches.
- `Non_Chamber_Tests` shares the device type but is not a chamber, so it is left out.
- **Chamber pages in IOsense:** `http://10.102.120.46/devices/lg_env_chmbr_tst?devID=<devID>` (Chamber 01: `devID=LGPLC_J1`). The dashboard links to them through `chamberPageUrl` in `dashboard-config.json`. The page keeps its own Duration, which is not in the address.
- **A chamber IOsense doesn't answer for** shows "No data for this range", never 0%, does not count in any total, and is named in a note above the timeline. A chamber IOsense answers for with no tests is idle: 0%.

## Sensor map (all chambers, Format 1 and Format 2)

| Sensor | Field | Sensor | Field |
|---|---|---|---|
| D0 | Set Temperature | D21 | Product |
| D1 | Actual Temperature | D22 | TestType |
| D2 | Set Humidity | D23 | PartName |
| D3 | Actual Humidity | D24 | SupplierName |
| D8 | Upper limit Temperature | D25 | PartNumber |
| D9 | Lower limit Temperature | D26 | RndTesting |
| D11 | Lower limit Humidity | D27 | TestName |
| D13 | Mode | D28 | SampleQuantityTested |
| D14 | Count of Alarm | D29 | SampleQuantityDestroyed |
| D15 | Alarm Code | D30 | StartDateTime |
| D19 | Downtime | D31 | EndDateTime |
| D20 | Runtime | D32 | Planned Duration |
| D35 | MachinewithoutLog | D33 | Status |
| D36–D40 | Extra (unused) | D34 | Inspector |

The timeline does not need these, because `LGEC/testLogs` returns named fields. D0–D3 (set/actual temperature and humidity) are read with `deviceData/lastDP`. LG's Overview cards take Test Name, Start Time and Time Remaining from D27/D30/D32, which are empty on these controllers (hence "N/A" there); the dashboard's "Time remaining" comes from the test logs instead: until the chamber's running tests end.

## Interpretation rules (`adapter.ts`)

| Rule | Evidence |
|---|---|
| **Status comes from the dates unless IOsense says "Completed"**: end before now → completed; spans now → running; starts later → planned. This is LG's own rule. | LG's Chamber 12 page shows "Completed" for rows the API stores as "Not Started" (e.g. Durability, 16 Sep – 13 Oct). When a row is saved in the LG app, it writes "Completed" back (`updateTestLogs` in the recordings: Chamber 12 "Durability" was "Not Started", Chamber 11 "Hot & Cold" was "In Progress"). The Overview shows Chamber 11 with no current test, although four of its tests are still stored as "In Progress". |
| **Every test logged in a chamber counts**, however short, and whatever kind of test it is. | Confirmed by the Faclon team (31 Oct). Chamber 12 logs bench tests (bend, pencil hardness, lipstick); some last seconds. |
| **Parallel tests count once.** Occupancy is the union of test time, so utilisation cannot pass 100%. | Chamber 11 ran 4 tests together on 10 Oct; Chamber 01 had up to 7 overlapping in October. |
| **Planned end** = start + `plannedDuration` (hours) when given, else `endDateTime`. | `plannedDuration` is null on Reliability-plan items. |
| **Text is cleaned** (whitespace and newlines collapsed). | "Oil Test \n(Olive oil / vegetable oil)", " PCB Assembly,Main  ". |
| **Capacity starts** at the device's `addedOn` (24 Jan 2025 for all 12). | `GET /api/account/devices`. |
| **Runtime and downtime are totals, not time slots.** They are shown per chamber for the selected range (timeline label, chamber panel, Excel), not as bars. They do not change utilisation. | `runTimeDownTime` returns one pair per window. Chamber 12, October: 572,895 s = 6 days 15 hrs and 488,923 s = 5 days 15 hrs, the same as the Runtime and Downtime cards on its IOsense page. |

## Open questions for LG

1. **What fills the rest of the month?** Chamber 12's October runtime (159 h) plus downtime (136 h) is 295 h of 744 h. If the remaining 449 h is "powered off / not connected", or is counted by MachinewithoutLog (D35), that changes how runtime should be read next to test-log utilisation (473 h).
2. **"Today" reads 0 / 0** for Chambers 01 and 11 at 12:15 IST, although Chamber 01's Runtime sensor (D20) is 1. LG may total runtime after the fact. The dashboard shows what LG returns.
3. **Future bookings.** No test in the recordings starts after 31 Oct, so upcoming work appears only once LG enters it in IOsense.

## Deployment (live)

Full guide: [DEPLOY-LG.md](DEPLOY-LG.md). In short:

- `npm run package:lg` (in `frontend/`) builds the static site (`output: "export"`) and writes `frontend/release/chamber-utilisation-lg.tar.gz`. It holds the site, `serve.mjs` (a Node web server with no dependencies, port 8424) and the guide.
- `dashboard-config.json` next to the page holds the IOsense addresses (`iosenseApiUrl`, `iosenseOrganisation`). It is read at runtime, so a site can change them without a rebuild; it overrides `NEXT_PUBLIC_IOSENSE_*` from the build.
- Serve over **http inside the LG network**. The API is http, so an https page cannot call it (mixed content).
- Users sign in only through a link of the form `http://<host>:8424/?token=<token>`, the format IOsense uses when it opens the dashboard. There is no sign-in form and no Sign out. The link signs in before anything loads, and the token is removed from the address bar after use. The address reaches the web server and can stay in browser history, so links carry only the one-time SSO token, never a session token. `serve.mjs` does not log addresses.
