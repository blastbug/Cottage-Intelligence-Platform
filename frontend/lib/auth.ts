// Shared-password gate for the dashboard. Set DASHBOARD_PASSWORD in frontend/.env.local to switch it on
// (do this before sharing a public link); leave it unset for an open dashboard on your own machine.
// Used by proxy.ts (checks every request) and app/auth/login/route.ts (checks the password).
//
// Signing in hands the browser a session cookie: a time stamp of the visitor's last activity, signed.
// It stays good while the visitor uses the dashboard (reloads and new tabs included) and is renewed on
// activity: a page load, a screen change, or mouse and keyboard use (lib/idle.ts). After
// DASHBOARD_IDLE_MINUTES without any, it is no longer accepted and the dashboard locks. Data the open
// page fetches by itself in the background does not count as activity.

export const SESSION_COOKIE = "cottage_session";

const DEFAULT_IDLE_MINUTES = 30;
const CLOCK_SLACK_MS = 5000;

export function dashboardPassword(): string {
  return (process.env.DASHBOARD_PASSWORD ?? "").trim();
}

/** How long the dashboard stays open without activity, in seconds. DASHBOARD_IDLE_MINUTES, default 30. */
export function idleSeconds(): number {
  const minutes = Number(process.env.DASHBOARD_IDLE_MINUTES);
  const valid = Number.isFinite(minutes) && minutes > 0 ? Math.min(minutes, 24 * 60) : DEFAULT_IDLE_MINUTES;
  return Math.max(15, Math.round(valid * 60));
}

/** "30 minutes", "1 hour", "45 seconds": the idle limit in words, for the sign-in screen and the visitor log. */
export function idleText(): string {
  const seconds = idleSeconds();
  const [n, unit] = seconds < 60 ? [seconds, "second"] : seconds % 3600 === 0 ? [seconds / 3600, "hour"] : [Math.round(seconds / 60), "minute"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

/** Options for the session cookie. The browser drops it at the same moment the server stops accepting it. */
export function sessionCookie(headers: Headers) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    // The public link is HTTPS (the tunnel says so in this header); plain localhost is not.
    secure: headers.get("x-forwarded-proto") === "https",
    maxAge: idleSeconds(),
  };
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
    encoder.encode(`cottage-dashboard:v3:${password}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

/** A session cookie value stamped now: "<time>.<signature>". It carries nothing about the password itself. */
export async function issue(password: string): Promise<string> {
  const stamp = Date.now().toString(36);
  return `${stamp}.${await sign(password, `session:${stamp}`)}`;
}

/** True when the cookie value was issued by this server and the last activity is within the idle limit. */
export async function isValid(password: string, value: string | undefined): Promise<boolean> {
  const [stamp, signature, ...rest] = (value ?? "").split(".");
  if (!stamp || !signature || rest.length || !/^[0-9a-z]{1,12}$/.test(stamp)) return false;
  if (!sameText(signature, await sign(password, `session:${stamp}`))) return false;
  const age = Date.now() - parseInt(stamp, 36);
  // A few seconds of slack below zero: the computer's clock may be nudged back just after a sign-in.
  return age > -CLOCK_SLACK_MS && age < idleSeconds() * 1000;
}

/** Where to go after signing in: a page of this dashboard only, never an address on another site. */
export function safeNext(value: string | null | undefined): string {
  if (!value || !/^\/(?!\/)[\w\-./?=&%~+,:@]*$/.test(value)) return "/";
  if (value.startsWith("/login") || value.startsWith("/auth/") || value.startsWith("/api/")) return "/";
  return value;
}
