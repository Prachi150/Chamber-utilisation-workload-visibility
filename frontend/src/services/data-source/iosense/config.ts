import { runtimeConfig } from "@/lib/runtimeConfig";

/**
 * IOsense configuration for LG's reliability lab – the only file that knows
 * host names, device IDs, sensor IDs and endpoint paths.
 *
 * Everything here ships to the browser. No token, password or other secret may ever be
 * added to this file, to the env it reads, or to dashboard-config.json.
 */

const env = (v: string | undefined, fallback: string) => (v && v.trim() ? v.trim() : fallback);

/** Read at call time: the site's dashboard-config.json wins over build-time env, then the defaults. */
export const IOSENSE = {
  /** IOsense backend (on-prem, http, reachable only inside LG's network). */
  get apiUrl() {
    return (runtimeConfig().iosenseApiUrl ?? env(process.env.NEXT_PUBLIC_IOSENSE_API_URL, "http://10.102.120.46:3002")).replace(/\/+$/, "");
  },
  /** Sent as the `organisation` header: the IOsense web origin, not the API origin. Users get SSO tokens there. */
  get organisation() {
    return runtimeConfig().iosenseOrganisation ?? env(process.env.NEXT_PUBLIC_IOSENSE_ORGANISATION, "http://10.102.120.46");
  },
  /** Rows per testLogs page. The LG web app uses 50 and 100. */
  pageSize: Number(env(process.env.NEXT_PUBLIC_IOSENSE_PAGE_SIZE, "100")),
};

/**
 * Fills a chamber page address: {devID}, {from} / {to} (ISO) and {fromMs} / {toMs} (epoch ms)
 * become the chamber and the selected range. Only http(s) addresses are accepted.
 */
export function fillChamberPageUrl(template: string, devID: string, window: { from: number; to: number }): string | null {
  if (!/^https?:\/\//i.test(template)) return null;
  const values: Record<string, string> = {
    devID,
    from: new Date(window.from).toISOString(),
    to: new Date(window.to).toISOString(),
    fromMs: String(window.from),
    toMs: String(window.to),
  };
  return template.replace(/\{(devID|fromMs|toMs|from|to)\}/g, (_, key: string) => encodeURIComponent(values[key]));
}

/** The chamber's own IOsense page for the selected range, from dashboard-config.json's "chamberPageUrl"; null when unset. */
export function chamberPageUrl(devID: string, window: { from: number; to: number }): string | null {
  const template = runtimeConfig().chamberPageUrl;
  return template ? fillChamberPageUrl(template, devID, window) : null;
}

/**
 * Read-only calls used by this dashboard.
 * Write calls seen in the recordings – e.g. PUT /api/account/LGEC/updateTestLogs – are
 * listed in iosense.md and must never be referenced here.
 */
export const ENDPOINTS = {
  /** GET → {success, token: "Bearer eyJ…"}; exchanges a one-time SSO token for a session. */
  retrieveSsoToken: (sso: string) => `/api/retrieve-sso-token/${encodeURIComponent(sso)}`,
  /** PUT {startTime, endTime, devID, search: {}} → {totalCount, data[]}; test runs overlapping the window. */
  testLogs: (page: number, limit: number) => `/api/account/LGEC/testLogs/${page}/${limit}`,
  /**
   * PUT {startTime, endTime, devID, search: {}} → {runTime, downTime} in SECONDS – the Runtime and
   * Downtime cards on the chamber page. endTime is inclusive (…23:59:59.999), as the LG web app sends it.
   */
  runTimeDownTime: "/api/account/LGEC/runTimeDownTime",
  /**
   * PUT {devID, sensors: ["D0", …]} → {devID, data: {D0: {time, value}, …}}: each sensor's latest
   * reading (value as text; [] when the sensor has none). A read, despite the PUT.
   */
  lastDP: "/api/account/deviceData/lastDP",
  /**
   * GET → {totalCount, data[]}: one category's reliability test plans, newest first, each with its
   * test items and, per item, the chambers LG suggests for it right now (worked out on request).
   */
  /**
   * PUT {devID, limit, page, rawData: true, search: {data: {D1: [value]}}, exactMatch: false} ->
   * {totalCount, rows: [{data: {D0...}, createdAt}]}: rows of an IOsense table device. The search
   * also matches values that merely contain the one asked for. A read, despite the PUT.
   */
  tableRows: "/api/account/table/getRows3",
  testPlans: (categoryId: string, skip: number, limit: number) =>
    `/api/account/LGEC/testplans?skip=${skip}&limit=${limit}&categoryId=${encodeURIComponent(categoryId)}`,
} as const;

/**
 * The table device holding test plans' result reports, read with table/getRows3:
 * D1 = the test plan ID, D2 = the report's address. A plan can have several rows; the newest counts.
 */
export const RESULT_PLAN = { devID: "Result_Plan", planId: "D1", reportUrl: "D2" } as const;

/** Plans per testplans page, as the LG web app asks. A page of 25 is about 160 KB. */
export const PLANS_PAGE_SIZE = 25;

/**
 * Product categories of LG's test plans (the categoryId testplans is asked by), as LG's category
 * list has them on 20 Nov 2026. Its "Testing Category", "Testing Category 2" and "Testing
 * Category 3" are test entries and left out. A new category in LG needs adding here.
 */
export const PLAN_CATEGORIES = [
  { id: "ae96a52b-2452-4c1d-913b-1c24ca162adf", name: "WashingMachine" },
  { id: "f451c173-3f02-46c9-ba01-f8e978fcfeb3", name: "W/P - Water Purifier" },
  { id: "bedfe577-fa22-4e33-839a-32f48678f6ee", name: "C/F - Ceiling Fan" },
  { id: "cd57d1a7-b86a-459f-a184-1138ca75c344", name: "MWO - Microwave" },
  { id: "2db5f316-30e8-4fcb-9259-adcdba03cf65", name: "AC - Air Conditioner" },
  { id: "d8ac8fae-9afc-40e4-a33a-7674a2df0b61", name: "REF - Refrigerator" },
  { id: "cba67dd0-de40-468f-8261-cf6399cc3b5f", name: "Others" },
] as const;

/** A configured category's id, by its name in LG's list. */
export const planCategoryId = (name: (typeof PLAN_CATEGORIES)[number]["name"]) => PLAN_CATEGORIES.find((c) => c.name === name)!.id;

/**
 * Sensor map of the "Environmental Chamber Test Machine" device type
 * (Edit Device → Sensors Config; identical for every chamber, Format 1 and Format 2).
 * The timeline reads test runs from LGEC/testLogs, which returns named fields, so
 * these IDs are not needed for it; they are recorded for live readings (deviceData/lastDP).
 */
export const CHAMBER_SENSORS = {
  setTemperature: "D0",
  actualTemperature: "D1",
  setHumidity: "D2",
  actualHumidity: "D3",
  upperLimitTemperature: "D8",
  lowerLimitTemperature: "D9",
  lowerLimitHumidity: "D11",
  mode: "D13",
  alarmCount: "D14",
  alarmCode: "D15",
  downtime: "D19",
  runtime: "D20",
  product: "D21",
  testType: "D22",
  partName: "D23",
  supplierName: "D24",
  partNumber: "D25",
  rndTesting: "D26",
  testName: "D27",
  sampleQuantityTested: "D28",
  sampleQuantityDestroyed: "D29",
  startDateTime: "D30",
  endDateTime: "D31",
  plannedDuration: "D32",
  status: "D33",
  inspector: "D34",
  machineWithoutLog: "D35",
  // D36–D40 are named "Extra" and carry nothing yet.
} as const;

export interface ChamberDevice {
  devID: string;
  /** Display name as on LG's Overview dashboard ("Chamber 01"). */
  name: string;
  /** Device property "deviceformat". The sensor map is the same for both formats. */
  format: "Format 1" | "Format 2";
  /** When the device was added to IOsense; capacity counts from here. */
  addedOn: string;
}

/**
 * The 12 chambers, in the Overview dashboard's order. All are of device type
 * "Environmental Chamber Test Machine" (GET /api/account/devices, 31 Oct 2026); Non_Chamber_Tests
 * shares that type but is not a chamber and is left out.
 *
 * Names follow the Overview ("Chamber 01"). In IOsense the device names have no leading zero
 * ("Chamber 1", some with trailing spaces), and LGPLC_J1 / LGPLC_E1 have their tags swapped
 * (J1 is tagged "Chamber 7"). The Overview shows J1's tests under Chamber 01, so names win.
 */
export const CHAMBERS: ChamberDevice[] = [
  { devID: "LGPLC_J1", name: "Chamber 01", format: "Format 1", addedOn: "2025-01-24T06:50:13.590Z" },
  { devID: "LGPLC_K1", name: "Chamber 04", format: "Format 1", addedOn: "2025-01-24T07:01:27.768Z" },
  { devID: "LGPLC_H1", name: "Chamber 05", format: "Format 1", addedOn: "2025-01-24T06:49:41.920Z" },
  { devID: "LGPLC_E1", name: "Chamber 07", format: "Format 1", addedOn: "2025-01-24T06:45:21.416Z" },
  { devID: "LGPLC_N1", name: "Chamber 08", format: "Format 2", addedOn: "2025-01-24T07:04:30.958Z" },
  { devID: "LGPLC_M1", name: "Chamber 09", format: "Format 2", addedOn: "2025-01-24T07:03:42.064Z" },
  { devID: "LGPLC_L1", name: "Chamber 11", format: "Format 2", addedOn: "2025-01-24T06:54:05.566Z" },
  { devID: "LGPLC_A1", name: "Chamber 12", format: "Format 2", addedOn: "2025-01-24T06:45:49.046Z" },
  { devID: "LGPLC_G1", name: "Chamber B", format: "Format 2", addedOn: "2025-01-24T07:02:32.818Z" },
  { devID: "LGPLC_D1", name: "Chamber C", format: "Format 2", addedOn: "2025-01-24T06:46:19.816Z" },
  { devID: "LGPLC_B1", name: "Chamber D", format: "Format 2", addedOn: "2025-01-24T06:46:49.078Z" },
  { devID: "LGPLC_C1", name: "Chamber F", format: "Format 2", addedOn: "2025-01-24T06:49:15.270Z" },
];
