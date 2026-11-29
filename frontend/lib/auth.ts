// Shared-password gate for the dashboard. Set DASHBOARD_PASSWORD in frontend/.env.local to switch it on
// (do this before sharing a public link); leave it unset for an open dashboard on your own machine.
// Used by proxy.ts (checks every request) and app/auth/login/route.ts (checks the password).
//
// The password is asked on every visit. Signing in hands the browser two cookies:
//   - a session, which lets the open page move between screens and load its data;
//   - a one-time entry pass, which lets the single page load that follows the sign-in through.
// Opening or reloading the dashboard later is a page load without an entry pass, so it goes back to
// the sign-in screen. Both cookies are time-stamped and signed, so they cannot be forged or kept alive.

export const SESSION_COOKIE = "cottage_session";
export const ENTRY_COOKIE = "cottage_entry";

type Purpose = "session" | "entry";

const MAX_AGE_MS: Record<Purpose, number> = {
  session: 12 * 60 * 60 * 1000, // a page left open stops working 12 hours after signing in
  entry: 60 * 1000, // time allowed between a correct password and the page load that follows it
};
export const ENTRY_MAX_AGE_SECONDS = MAX_AGE_MS.entry / 1000;
const CLOCK_SLACK_MS = 5000;

export function dashboardPassword(): string {
  return (process.env.DASHBOARD_PASSWORD ?? "").trim();
}

const encoder = new TextEncoder();
const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");

/** Compare two strings without stopping at the first character that differs. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** True when the submitted text is the password. Both sides are hashed first, so timing reveals nothing. */
export async function isPassword(submitted: string, password: string): Promise<boolean> {
  const digest = async (text: string) => hex(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
  return sameText(await digest(submitted), await digest(password));
}

// The signing key comes from the password, so changing the password ends every open session.
async function sign(password: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(`cottage-dashboard:v2:${password}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

/** A cookie value for now: "<time>.<signature>". It carries nothing about the password itself. */
export async function issue(password: string, purpose: Purpose): Promise<string> {
  const stamp = Date.now().toString(36);
  return `${stamp}.${await sign(password, `${purpose}:${stamp}`)}`;
}

/** True when the cookie value was issued by this server, for this purpose, and is not too old. */
export async function isValid(password: string, purpose: Purpose, value: string | undefined): Promise<boolean> {
  const [stamp, signature, ...rest] = (value ?? "").split(".");
  if (!stamp || !signature || rest.length || !/^[0-9a-z]{1,12}$/.test(stamp)) return false;
  if (!sameText(signature, await sign(password, `${purpose}:${stamp}`))) return false;
  const age = Date.now() - parseInt(stamp, 36);
  // A few seconds of slack below zero: the computer's clock may be nudged back just after a sign-in.
  return age > -CLOCK_SLACK_MS && age < MAX_AGE_MS[purpose];
}

/** Where to go after signing in: a page of this dashboard only, never an address on another site. */
export function safeNext(value: string | null | undefined): string {
  if (!value || !/^\/(?!\/)[\w\-./?=&%~+,:@]*$/.test(value)) return "/";
  if (value.startsWith("/login") || value.startsWith("/auth/") || value.startsWith("/api/")) return "/";
  return value;
}
