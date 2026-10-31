import type { ChamberDataSource } from "./types";
import { iosenseLiveSource } from "./iosense/iosenseDataSource";

export type { ChamberDataSource } from "./types";
export { AuthRequiredError } from "./errors";

/** The workload provider: LG's IOsense, read live from the browser after an SSO sign-in. */
export function getDataSource(): ChamberDataSource {
  return iosenseLiveSource;
}
