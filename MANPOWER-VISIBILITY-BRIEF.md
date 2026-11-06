# Manpower Visibility dashboard: IOsense integration brief (LG reliability lab)

This brief is for the coding agent that builds the Manpower Visibility dashboard on LG's IOsense data. Read all of it before writing code.

It covers what data exists, how to read it, how to turn it into the dashboard's numbers, what is still unknown, and what you must never do. Section 12 lists the questions to ask the user before you guess.

## 0. Summary

- **Feasible, with gaps.** Every test logged in LG's IOsense names an **inspector**, so tests can be counted, timed and broken down by person. The IOsense contact list adds names and a **Department** (section 3.2, now recorded).
- **Not available in the data yet:**
  - A defined "utilization" (see section 6).
  - The statuses **Cancelled**, **Downtime** and **Not Started** (see section 5).
  - A clean link from the typed inspector name to a contact (see section 4).
- **On-premises only.** IOsense runs at `http://10.102.120.46:3002` and is reachable only inside LG's network, so you cannot call it from your development machine. Build against recorded responses and deploy inside LG, as the Chamber Utilisation dashboard does (section 10).
- **Read-only.** Never call a write endpoint (see section 9).

## 1. Context

- **IOsense** is LG's on-premises platform. Its web app runs at `http://10.102.120.46` and its API at `:3002`. Users are in India (IST).
- **Two dashboards already run on IOsense data and can be reused:**
  - **Chamber Utilisation.** It is live at `http://10.102.120.46:8424/`. The code is in the GitHub repository `Prachi150/Chamber-utilisation-workload-visibility`, with the app in `frontend/`. `iosense.md` is the integration record and `DEPLOY-LG.md` is the deployment guide.
  - **RTMS**, the test plan and report dashboard. The user has `IOSENSE_INTEGRATION_GUIDE.md`, the playbook written from it. Its section 4 contains the authentication and API code.
- **The target screen** is a mock-up at `manpower-visibility.iocompute.ai`:
  - **Summary figures:** Total Inspectors, Active Inspectors and Average Utilization.
  - **Filters:** a search box, a date range (default **Today**) and All Designations.
  - **One card per person**, showing:
    - initials, name and designation;
    - "N Active Tests";
    - utilization % and an "Assigned Hours x / 24 hrs" bar;
    - a Test Status Breakdown, with expandable rows of status and count;
    - a "View task board" link.

## 2. Access and sign-in

Do this exactly as Chamber Utilisation does.

- **Every call** goes to `http://10.102.120.46:3002` with these headers:
  - `Authorization: Bearer <session>`
  - `organisation: http://10.102.120.46`
  - `ngsw-bypass: true`
  - `Content-Type: application/json`

  CORS is open (`Access-Control-Allow-Origin: *`).
- **Sign-in:**
  1. IOsense opens the dashboard with `?token=<SSO token>` in the address (for testing: IOsense → Profile → Generate Token).
  2. Exchange it with `GET /api/retrieve-sso-token/{sso}`, sending the `organisation` header. The answer is `{success, token: "Bearer eyJ…"}`.
  3. Strip `Bearer ` and keep the result in **sessionStorage only**.

- **Sign-in links use IOsense's format:** `http://10.102.120.46:<port>/?token=<SSO token>`, for example `http://10.102.120.46:8425/?token=<SSO token>`.
  - Read `token` from the query string and exchange it **before anything loads**, so the sign-in card never flashes.
  - Remove `token` from the address with `history.replaceState`, keeping every other parameter.
  - **There is no sign-in form and no Sign out.** Without a valid token (none in the link, rejected, or an expired session), show only a message, "Open this dashboard from IOsense", with the reason. Don't offer a field to paste a token into.
  - Links carry only the one-time SSO token, never a session token, because the address can stay in browser history.
  - `IOSENSE_INTEGRATION_GUIDE.md` still describes the older `#sso=` format. Don't use it.
- **An expired session** often arrives as **HTTP 200** with `{"success":false,"errors":["Invalid Authorization Bearer! …"]}`. Treat it, and 401/403, as "sign in again".
- **No passwords or tokens** go in code, `.env`, `NEXT_PUBLIC_*` variables or config files. Build a static site, served over **http**, because an https page cannot call the http API.
- **Copy these files from the Chamber Utilisation repository** rather than rewriting them:

| File | What it gives you |
|---|---|
| `frontend/src/services/data-source/iosense/auth.ts` | SSO exchange, session storage, `?token=` links, IOsense error text |
| `frontend/src/services/data-source/iosense/source.ts` | `put()` with time limits and sign-in error mapping; `fetchTestLogs()` with paging |
| `frontend/src/services/data-source/iosense/adapter.ts` | Tolerant field readers; `toTestRun()`, which holds the status rule |
| `frontend/src/services/data-source/iosense/config.ts` | Chamber device IDs and names; endpoints; `fillChamberPageUrl()` |
| `frontend/src/components/dashboard/ChamberUtilisationDashboard.tsx` (`signInFromLink`) | Signing in from a `?token=` link before the first load, and keeping the rejection reason |
| `frontend/src/lib/runtimeConfig.ts` | `dashboard-config.json` read at runtime, so a site changes settings without a rebuild |
| `frontend/src/tests/replay.ts`, `frontend/src/tests/fixtures/testLogs.ts` | A stand-in IOsense API for Playwright, serving made-up rows |
| `frontend/scripts/serve-static.mjs`, `frontend/scripts/package-lg.mjs`, `DEPLOY-LG.md` | Web server, LG package and deployment steps |

## 3. Data sources

### 3.1 Test logs: who is doing which test (available now)

- **Call:** `PUT /api/account/LGEC/testLogs/{page}/{limit}`
  - Body: `{startTime, endTime, devID, search: {}}`, with ISO times.
  - It returns the tests **overlapping** that window, plus `totalCount`. Fetch page 1, then the remaining pages, using a page size of 100.
- **Devices.** Call it once per device, using all 13 devices below.

| devID | Name on LG's screens |
|---|---|
| LGPLC_J1 | Chamber 01 |
| LGPLC_K1 | Chamber 04 |
| LGPLC_H1 | Chamber 05 |
| LGPLC_E1 | Chamber 07 |
| LGPLC_N1 | Chamber 08 |
| LGPLC_M1 | Chamber 09 |
| LGPLC_L1 | Chamber 11 |
| LGPLC_A1 | Chamber 12 |
| LGPLC_G1 | Chamber B |
| LGPLC_D1 | Chamber C |
| LGPLC_B1 | Chamber D |
| LGPLC_C1 | Chamber F |
| Non_Chamber_Tests | Bench tests, not in a chamber. It has the same device type and the same 32 columns, including Inspector. **Check that it answers `testLogs`.** It is left out of Chamber Utilisation, but people do these tests. |

- **Fields in each row:**
  - `_id`, `devID`, `planId`, `itemId`
  - `productCategory`, `categoryId`, `testType` (`MP` / `Reliability`)
  - `partName`, `supplierName`, `partNumber`, `rndTesting`
  - `testName`, **`inspector`**
  - `sampleQuantityTested`, `sampleQuantityDestroyed`
  - `startDateTime`, `endDateTime` (ISO); `plannedDuration` (hours, sometimes null)
  - `status` (`Not Started` / `In Progress` / `Completed`), `createdAt`
- **The `inspector` field** is free text typed into LG's form. The recordings have 94 rows with 8 different values:
  - 67 are a single name;
  - 13 are a full name;
  - 14 are an email address.

  You must map these to people (section 4).
- **`planId`** is set on 80 of the 94 rows. It links the test to the RTMS Test_Plan table.

### 3.2 Contact list: who exists, and their department (recorded 2 Nov 2026)

**`GET /api/account/contact`** returns `{success, data: [contact, …]}`. The whole list comes in one answer; there was no paging, with around 100 contacts. It uses the same headers as every other call. The recording shows `304 Not Modified` because the browser had it cached; a fresh request gets `200` with the same body.

| Field | Use | Notes |
|---|---|---|
| `_id` | Contact ID | |
| `name.first`, `name.last` | Display name | Usually the whole name is in `first` and `last` is `" "`; sometimes the name is split properly. Build `first + " " + last`, then trim and collapse spaces. Trailing spaces are common. |
| `emails[]` | Matching | Zero, one or two addresses, in mixed case (`Name.surname@lge.com`). Always compare lower-cased. |
| `customColumnValues[<Department column key>]` | Department / designation | The only role-like field that is usually filled. Missing on many older contacts: show "Not set". |
| `jobTitle` | Designation fallback | Usually `""`; only a few are filled (for example "Team Leader", "Part Leader", "Sr.Eng II"). |
| `organisation` | Do not filter on it | Free text that varies: "LG", "LG Electronics India Ltd.", "Faclon Labs", "", … |
| `mobiles`, `gender`, `tags`, `notes`, `star` | **Do not use** | `mobiles` holds phone numbers. Never show them, store them or put them in fixtures. |

**`GET /api/account/contact/customColumns`** returns the custom column definitions.
- Find the column whose `columnName` is `"Department"`, then read its `columnKey`. That key is `custom_department_<uuid>`; look it up, don't hard-code the UUID.
- Read its `options.choices`. On 2 Nov 2026 they were: QA Lab, TL Lab, Engineer, HOD, Admin, RAC, REF, REF R&D, WA QA Member.
- One choice begins with an invisible U+2060 character. Strip zero-width characters from choices and values before you compare or display them.

**The data needs these rules:**

- **Department mixes roles and teams.** Engineer, HOD and Admin are roles; QA Lab, TL Lab, REF R&D, RAC, REF and WA QA Member are teams. Show it as **Department** on the cards and in the filter (the mock-up's "All Designations"). Use `jobTitle` when Department is missing, else "Not set". Ask the user whether LG wants a separate designation list (section 12).
- **The list includes people who are not LG lab staff:** Faclon staff and test accounts with `iosense.io` or `faclon.com` addresses, and names containing "Test". Filter them with config:
  - `"people": {"includeEmailDomains": ["lge.com", "lgepartner.com"]}`
  - `"people": {"excludeContactIds": [ … ]}`
- **The same person can have two contact records.** For example, one record lists two addresses and a second record has one of them. Merge contacts that share any email (lower-cased) into one person. Use the record with a Department, or else the older record, for the name and Department.

### 3.3 RTMS test plan and report tables (optional)

- **Use these only if** LG wants supervisors or HODs credited for approvals, or if "Cancelled" is stored on the plan.
- **Reading them:**
  - IOsense tables are devices. Read their rows with `PUT /api/account/table/getRows3` and the body `{devID, limit: 200, page, rawData: true, exactMatch: false}`.
  - Column names come from `PUT /api/account/devices/1/20` (`sensors[].sensorId → sensorName`).
  - Known `Test_Plan` columns: id `D0`, name `D2`, uploaded date `D7` (epoch ms), status `D13`, stages JSON `D19` (approvals).
- **Record the second page of the devices list.** The device list has 27 entries, but only page 1 (20 entries) was recorded. Page 2 will show every table devID.

### 3.4 Chamber state (optional, for "Downtime")

- **`PUT /api/account/deviceData/lastDP`** with the body `{devID, sensors: ["D20", "D19"]}` returns the latest readings. `D20` is the Runtime flag (`"1"` means running) and `D19` is Downtime.
- **Some controllers have stopped reporting.** The last values can be days or months old; check `time`.
- **Avoid `LGEC/runTimeDownTime`.** It computes on request, takes about 20 s per chamber for four months, and is much slower when several calls run at once.

## 4. Matching inspectors to people (the most important rule)

1. **Build people first.** Use contacts filtered by domain and exclusions, merged by shared email (section 3.2). Each person has an ID, a display name, every email (lower-cased) and a department.
2. **Normalise every value** (both the test log's `inspector` and the names): trim, collapse spaces, lower-case and strip zero-width characters.
3. **Match each test's `inspector` value in this order:**
   1. **Email** equals any of a person's emails.
   2. **Alias map** from `dashboard-config.json`, for example `"people": {"aliases": {"<raw value>": "<contact id>"}}`, maintained by LG.
   3. **Exact full name** equals a person's display name.
   4. **First name** that matches the first word of exactly **one** person's name.
4. **Never guess.** A value that matches no one, or more than one person, is **unmatched**:
   - Show it under "Unmatched names" with its test count, in a notice on the page.
   - Never drop it, and never assign it to the first candidate.

   This contact list has many repeated first names, so step 3.4 will often be ambiguous. Expect the alias map to do much of the work, and make it easy for LG to fill: list every unmatched raw value with its test count.
5. **Department** comes from the merged person (section 3.2). It can be overridden in config with `"people": {"departments": {"<contact id>": "…"}}`.

## 5. Statuses

Copy the status rule from `adapter.ts` (`toTestRun`). It is LG's own rule: LG's chamber pages show "Completed" for rows that are stored as "Not Started" but whose end date has passed.

| Card status | Rule | Source |
|---|---|---|
| In Progress | start ≤ now < end, and not stored "Completed" | Test logs |
| Completed | stored "Completed", or end ≤ now | Test logs |
| Scheduled | start > now | Test logs |
| Not Started | **No reliable source.** A stored "Not Started" just lags behind (see above). Don't show it unless LG defines it. | n/a |
| Cancelled | **Not in the test logs**, which store only the three statuses above. Use `Test_Plan` status (`D13`) or its stages, if LG uses those for cancellations. | Ask |
| Downtime | **Not a test status.** Possible meaning: a running test whose chamber's Runtime flag (`lastDP` `D20`) is 0, shown as "Chamber stopped". | Ask |

## 6. Hours and utilization (needs a decision)

**A test's duration is chamber time, not person time.** A THB test runs for 21 days, but the inspector is not busy for 21 days. Adding up test durations gives more than 24 hours a day for anyone with parallel tests. Offer the user these two options and do not invent a third.

- **A. Coverage (recommended first version; needs no new data).**
  - Assigned hours = the hours in the selected range during which the person has **at least one** running test: the union of their tests' spans, clipped to the range.
  - Utilization = assigned hours ÷ hours in the range (24 per day).
  - This matches the mock-up's "15 / 24 hrs". Say on screen what it means, for example "time with tests running".
  - Chamber Utilisation uses the same union, so it can never exceed 100%.
- **B. Effort.** Hours per test from LG's own norms, for example by test type: setup, daily checks and teardown. Divide by working hours, for example 8 h × working days. Use this only when LG provides the norms.

Keep the formula in **one function** with its settings in config.

**Definitions to confirm with the user:**
- **Active inspector:** at least one test overlapping the range.
- **Total inspectors:** contacts whose designation is in the inspector list, plus anyone matched to a test in the range.
- **Average utilization:** the mean over active inspectors.

## 7. Screen mapping

| Mock-up element | Data |
|---|---|
| Total / Active Inspectors, Average Utilization | Section 6 definitions |
| Card: initials, name, designation | Merged person (3.2, section 4): display name and Department |
| "N Active Tests" | Tests In Progress in the range (or now, if the user prefers) |
| Utilization %, "Assigned Hours x / y" | Section 6 |
| Test Status Breakdown | Counts by section 5 status, for tests overlapping the range |
| View task board | The person's tests, newest first, **paged** ("Items per page 10/25/50/100 · 1 – 10 of N · ‹ ›", like IOsense tables). Each row links to its chamber's IOsense page: `http://10.102.120.46/devices/lg_env_chmbr_tst?devID={devID}` |
| Search | Name or email |
| All Designations | Designation |
| Date range | Default Today; presets as in Chamber Utilisation |

## 8. Performance

What worked in Chamber Utilisation:
- **Load only the selected range,** widened to whole days, weeks or months. Don't also load the previous period.
- **Isolate failures:** use `Promise.allSettled` per device. If one device fails, show a notice naming it, not a blank page.
- **Time limits:** 60 s per call, with a clear message when one is hit.
- **On a range change,** keep the old view fully drawn with a loading bar until the new data arrives. Don't dim the page or show old data on the new dates.
- **Refresh** reloads every time. There is no timer-based reloading.

## 9. Never

- **Never call a write endpoint:** `PUT /api/account/LGEC/updateTestLogs`, or anything that saves, updates or deletes. It appears in the recordings only because LG's app saved a test while they were being made.
- **Never put a token or password** in code, config or the build. The session lives in sessionStorage only.
- **The recordings (`*.txt`, `*.csv`) contain a live bearer token and people's names and emails:**
  - Keep them git-ignored (`/*.txt`, `/*.csv` in the root `.gitignore`).
  - Never commit them, print them or paste them into logs.
- **Never commit real names, emails or phone numbers.** Tests and screenshots use made-up people. The contact list includes phone numbers, so don't keep them anywhere in the app.
- **Never guess an identity match** (see section 4).

## 10. Testing and tracking

- **You cannot reach IOsense from your machine.** Use a stand-in with Playwright `page.route` that answers with made-up rows in the recorded shapes. Copy `replay.ts`, and add a made-up contact list once its shape is known.
- **Unit tests:** identity matching (including ambiguous and unmatched values), the status rule, the utilization formula and paging.
- **End-to-end tests:**
  - cards, summary figures and filters;
  - the task board and its paging;
  - sign-in, an expired session and a failed device.
- **Track every IOsense call in `iosense.md`**, as the project's CLAUDE.md requires: the endpoint, body, response shape, what it is used for, and the rules and evidence.
- **Run unit and Playwright tests** before saying something works.

## 11. Deployment

- **Same pattern as Chamber Utilisation:**
  - Use `output: "export"` and `npm run package:lg`, which produces the site plus `serve.mjs` and a README.
  - Run it with pm2 on LG's server (10.102.120.46), using **Node 20.9 or newer** (`nvm use 22`).
  - Settings go in `dashboard-config.json`: addresses, aliases and designations.
- **Port 8424 is taken** by Chamber Utilisation. Use another port, such as 8425, and confirm it with the user.
- **Alternative:** build it as a second page of the Chamber Utilisation app. It would then share the same address and sign-in, so users sign in once for both. Ask the user which they prefer.

## 12. Ask the user before building

1. **Department:** is it the "designation" to show and filter by (3.2)? If not, where does LG keep designations?
2. **Who counts as an "inspector"** in the totals? This could be some departments (for example Engineer, QA Lab), only people who appear on tests, or both.
3. **Utilization:** Coverage (A) or Effort (B), and if B, LG's hours per test and working hours.
4. **What should Cancelled, Downtime and Not Started mean,** and where does LG record them?
5. **Credit approvals:** should supervisors and HODs get credit for RTMS approvals (3.3), or only for tests they inspect?
6. **Bench tests:** include `Non_Chamber_Tests`?
7. **App structure:** a separate app on its own port, or a page inside Chamber Utilisation?
