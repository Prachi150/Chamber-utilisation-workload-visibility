import { ENDPOINTS, IOSENSE } from "./config";

/**
 * IOsense sign-in with an SSO token (IOsense → Profile → Generate Token → Sso Token Copy).
 * The one-time SSO token is exchanged for a session token, which is kept in
 * sessionStorage only – never in the build, never in localStorage.
 */
const KEY = "chamberUtil.iosense.accessToken";

export const getToken = (): string | null => {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
};

export const setToken = (token: string) => {
  try {
    sessionStorage.setItem(KEY, token.trim().replace(/^Bearer\s+/i, ""));
  } catch {
    /* storage unavailable: the user signs in again next load */
  }
};

export const clearToken = () => {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
};

/** IOsense error bodies look like {"success":false,"errors":["…"]} – sometimes with HTTP 200. */
export function iosenseError(json: unknown, fallback: string): string {
  const j = json as { errors?: unknown; message?: unknown } | null;
  if (Array.isArray(j?.errors) && j.errors.length) return j.errors.map(String).join("; ");
  if (typeof j?.message === "string" && j.message) return j.message;
  return fallback;
}

/** Session tokens are JWE strings ("eyJ…"); SSO tokens are 64 hex characters. */
export const looksLikeSessionToken = (v: string) => /^(Bearer\s+)?eyJ/i.test(v.trim());

/** Accepts an SSO token (exchanged) or, for debugging, a pasted session token (stored as is). */
export async function signIn(value: string): Promise<void> {
  const token = value.trim();
  if (!token) throw new Error("Paste your IOsense SSO token.");
  if (looksLikeSessionToken(token)) {
    setToken(token);
    return;
  }
  let res: Response;
  try {
    res = await fetch(`${IOSENSE.apiUrl}${ENDPOINTS.retrieveSsoToken(token)}`, {
      headers: { Accept: "application/json", organisation: IOSENSE.organisation, "ngsw-bypass": "true" },
    });
  } catch {
    throw new Error(`Could not reach IOsense at ${IOSENSE.apiUrl}. It is only reachable inside the LG network.`);
  }
  const json = (await res.json().catch(() => null)) as { success?: boolean; token?: string } | null;
  if (!res.ok || !json?.success || typeof json.token !== "string") {
    throw new Error(`SSO token was not accepted: ${iosenseError(json, `HTTP ${res.status}`)}`);
  }
  setToken(json.token);
}

/** A link may carry the token as `?token=<token>`, IOsense's format. Read once, then removed from the address bar; the rest stays. */
export function takeSsoFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const token = params.get("token");
  if (!token) return null;
  params.delete("token");
  const rest = params.toString();
  window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash);
  return token;
}
