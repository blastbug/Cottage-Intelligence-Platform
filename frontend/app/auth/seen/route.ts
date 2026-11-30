import { NextResponse } from "next/server";
import { record, screenName } from "@/lib/visitors";

/**
 * The open dashboard reports each screen it shows (components/shell.tsx), for the visitor log.
 * proxy.ts lets this through only for a signed-in browser.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { path?: unknown } | null;
  const path = typeof body?.path === "string" ? body.path : "";
  // A dashboard address only; anything else is ignored, not stored.
  if (/^\/(?!\/)[\w\-./?=&%~+,:@]{0,199}$/.test(path)) {
    await record(request.headers, "view", `Viewed ${screenName(path)}`, path);
  }
  return new NextResponse(null, { status: 204 });
}
