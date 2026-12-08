import type { RawTableRow } from "@/services/data-source/iosense/adapter";

/**
 * Made-up rows of LG's Result_Plan table device, as table/getRows3 answers a search – for tests
 * and preview only. A plan whose number is even has a result report, uploaded twice (the newer
 * one counts); an odd one has none. Like LG's search, the answer also holds a plan ID that merely
 * contains the one asked for – the newest row of all – which must never be taken for it.
 */
export function resultPlanRows(body: { devID?: string; search?: { data?: Record<string, string[]> } }): { totalCount: number; rows: RawTableRow[] } {
  const id = body.search?.data?.D1?.[0] ?? "";
  if (body.devID !== "Result_Plan" || !id) return { totalCount: 0, rows: [] };
  const row = (planId: string, version: number, createdAt: string): RawTableRow => ({
    _id: `result-${planId}-${version}`,
    devID: "Result_Plan",
    data: { D0: `RESULT-${planId}-${version}`, D1: planId, D2: `http://10.102.120.46:9000/faclonreports/${planId}%20Result%20Report%20v${version}.xlsx` },
    createdAt,
  });
  const rows = [row(`${id}0`, 1, "2026-10-30T10:00:00.000Z")];
  if (Number(id.match(/(\d+)$/)?.[1]) % 2 === 0) rows.push(row(id, 2, "2026-10-20T10:00:00.000Z"), row(id, 1, "2026-10-10T10:00:00.000Z"));
  return { totalCount: rows.length, rows };
}
