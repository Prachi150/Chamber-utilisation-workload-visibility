/**
 * Per-site settings, read from /dashboard-config.json next to index.html.
 *
 * The same static build serves every site; each site's web server holds its own JSON
 * (the IOsense address). Editing it needs no rebuild.
 * JSON rather than a script, so the file can never run code.
 */
export interface RuntimeConfig {
  /** IOsense API, e.g. http://10.102.120.46:3002 */
  iosenseApiUrl?: string;
  /** IOsense web origin, sent as the `organisation` header, e.g. http://10.102.120.46 */
  iosenseOrganisation?: string;
  /** A chamber's own IOsense page, e.g. "http://10.102.120.46/…?devID={devID}"; links appear when set. */
  chamberPageUrl?: string;
  /** Made-up data instead of IOsense, for working on the dashboard outside LG. Never set at LG. */
  preview?: boolean;
}

let current: RuntimeConfig = {};
let loading: Promise<RuntimeConfig> | null = null;

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** Loads the site's settings once. A missing or broken file falls back to the build defaults. */
export function loadRuntimeConfig(): Promise<RuntimeConfig> {
  loading ??= fetch("/dashboard-config.json", { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : {}))
    .catch(() => ({}))
    .then((json: Record<string, unknown>) => {
      current = { iosenseApiUrl: text(json?.iosenseApiUrl), iosenseOrganisation: text(json?.iosenseOrganisation), chamberPageUrl: text(json?.chamberPageUrl), preview: json?.preview === true };
      return current;
    });
  return loading;
}

/** Settings loaded so far (empty until loadRuntimeConfig resolves, and on the server). */
export const runtimeConfig = (): RuntimeConfig => current;

/** Preview mode (made-up data): on when the site's settings say so, and always under `next dev`. */
export const previewOn = (): boolean => current.preview === true || process.env.NODE_ENV === "development";
