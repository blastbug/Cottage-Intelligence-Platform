import { NextResponse, type NextRequest } from "next/server";
import { idleText, safeNext, SESSION_COOKIE } from "@/lib/auth";
import { record } from "@/lib/visitors";

/**
 * Locks the dashboard: ends the session and shows the sign-in screen. The open dashboard comes here when
 * the visitor has been idle for the set period (lib/idle.ts) or when a data request is refused (lib/api.ts).
 */
export async function GET(request: NextRequest) {
  const next = safeNext(request.nextUrl.searchParams.get("next"));
  if (request.cookies.has(SESSION_COOKIE)) {
    await record(request.headers, "lock", `Locked after ${idleText()} without activity`, next);
  }
  // A relative Location keeps the visitor on the address they came in by (localhost or the public link).
  const response = new NextResponse(null, { status: 303, headers: { Location: `/login?locked=1&next=${encodeURIComponent(next)}` } });
  response.cookies.delete(SESSION_COOKIE);
  return response;
}
