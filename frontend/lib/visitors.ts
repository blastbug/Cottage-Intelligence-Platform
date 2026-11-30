// Visitor log: who opened the dashboard, when, and what they did. Server-side only.
//
// proxy.ts and the routes under app/auth (login, seen, lock) write one line per event to frontend/data/visitor-log.jsonl
// (ignored by git). app/visitors shows it, and only to the owner: a browser on this computer itself.
// Nothing here is sent anywhere else.

import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";

const LOG_DIR = path.join(process.cwd(), "data");
const LOG_FILE = path.join(LOG_DIR, "visitor-log.jsonl");

export type VisitKind = "open" | "signin" | "wrong" | "view" | "action" | "refused" | "lock";

export type Visit = {
  /** When, ISO 8601 UTC. */
  t: string;
  /** Internet address of the visitor, or "this-pc" for a browser on this computer. */
  ip: string;
  local: boolean;
  /** Two-letter country of the address, when the tunnel reports it. */
  country?: string;
  /** Browser identification string, as sent. */
  ua?: string;
  kind: VisitKind;
  /** What was done, in words. */
  what: string;
  path?: string;
};

// Headers the Cloudflare tunnel adds to every request it relays. A visitor cannot remove them.
const TUNNEL_HEADERS = ["cf-connecting-ip", "cf-ray", "cdn-loop", "cf-ipcountry", "cf-visitor"];
const LOOPBACK = new Set(["", "::1", "127.0.0.1", "::ffff:127.0.0.1"]);
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** True for a browser on this computer, opened at localhost: the owner. Never true through the public link. */
export function isOwner(headers: Headers): boolean {
  if (TUNNEL_HEADERS.some((name) => headers.has(name))) return false;
  const host = (headers.get("host") ?? "").toLowerCase().replace(/:\d+$/, "");
  const from = (headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  return LOCAL_HOSTS.has(host) && LOOPBACK.has(from);
}

function who(headers: Headers): Pick<Visit, "ip" | "local" | "country" | "ua"> {
  const local = isOwner(headers);
  const address = headers.get("cf-connecting-ip") ?? (headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  const country = headers.get("cf-ipcountry") ?? undefined;
  return {
    ip: local ? "this-pc" : (address || "unknown").slice(0, 64),
    local,
    country: country && /^[A-Za-z]{2}$/.test(country) ? country.toUpperCase() : undefined,
    ua: headers.get("user-agent")?.slice(0, 300) || undefined,
  };
}

let ready: Promise<unknown> | null = null;

/** Add one line to the log. Never throws: a logging problem must not break the page being served. */
export async function record(headers: Headers, kind: VisitKind, what: string, pathname?: string): Promise<void> {
  try {
    ready ??= mkdir(LOG_DIR, { recursive: true });
    await ready;
    const visit: Visit = { t: new Date().toISOString(), ...who(headers), kind, what, path: pathname?.slice(0, 200) };
    await appendFile(LOG_FILE, JSON.stringify(visit) + "\n", "utf8");
  } catch (error) {
    ready = null;
    console.error("visitor log: could not write", error);
  }
}

/** The most recent events, newest first. */
export async function readVisits(limit = 2000): Promise<Visit[]> {
  let text = "";
  try {
    text = await readFile(LOG_FILE, "utf8");
  } catch {
    return []; // nothing recorded yet
  }
  const visits: Visit[] = [];
  for (const line of text.split("\n").slice(-limit - 1)) {
    if (!line.trim()) continue;
    try {
      visits.push(JSON.parse(line) as Visit);
    } catch {
      // a line cut short by a crash: skip it
    }
  }
  return visits.reverse();
}

const SCREENS: Record<string, string> = {
  "/": "Dashboard",
  "/performance": "SEO & AEO Performance",
  "/aeo": "SEO & AEO Performance (AI answers)",
  "/keywords": "Keyword Intelligence",
  "/competitors": "Competitor Analysis",
  "/gaps": "Content Gap Analysis",
  "/regions": "Regional Opportunities",
  "/recommendations": "Page Recommendations",
  "/runs": "Reports",
  "/analyze": "Data Pipeline",
  "/agents": "AI Agents",
  "/integrations": "Integrations",
  "/settings": "Settings",
  "/visitors": "Visitor log",
};

/** The sidebar name of a dashboard address, e.g. "/runs/5?tab=gaps" -> "Report #5". */
export function screenName(pathname: string): string {
  const clean = pathname.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  const report = /^\/runs\/(\d+)$/.exec(clean);
  if (report) return `Report #${report[1]}`;
  return SCREENS[clean] ?? clean.slice(0, 80);
}

/** A change made through the dashboard, in words. `pathname` is the backend address, e.g. "/api/runs". */
export function actionName(method: string, pathname: string): string {
  if (method === "POST" && pathname === "/api/runs") return "Started a new analysis";
  if (method === "PUT" && pathname === "/api/project") return "Saved the business settings";
  if (method === "POST" && pathname === "/api/competitors") return "Added a competitor";
  if (method === "DELETE" && pathname.startsWith("/api/competitors/")) return "Removed a competitor";
  return `${method} ${pathname.slice(0, 80)}`;
}

/** "Chrome on Windows", or a note that the request came from a program and not a person. */
export function device(ua: string | undefined): string {
  if (!ua) return "Unknown";
  if (/discordbot/i.test(ua)) return "Discord link preview (automatic)";
  if (/bot|crawl|spider|preview|slurp|facebookexternalhit|whatsapp|curl|wget|python|node-fetch|headless|gate-check|speed-check/i.test(ua)) {
    return "Automated program, not a person";
  }
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const system = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "unknown system";
  return `${browser} on ${system}`;
}
