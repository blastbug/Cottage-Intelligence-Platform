import { NextResponse } from "next/server";
import { dashboardPassword, ENTRY_COOKIE, ENTRY_MAX_AGE_SECONDS, isPassword, issue, safeNext, SESSION_COOKIE } from "@/lib/auth";
import { record, screenName } from "@/lib/visitors";

const WRONG_PASSWORD_DELAY_MS = 800; // slows down guessing

// A relative Location keeps the visitor on the address they came in by (localhost or the public link).
function seeOther(location: string) {
  return new NextResponse(null, { status: 303, headers: { Location: location } });
}

/** The sign-in form posts here. A correct password opens one visit and returns to the page asked for. */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const submitted = String(form?.get("password") ?? "").trim();
  const next = safeNext(String(form?.get("next") ?? ""));

  const password = dashboardPassword();
  if (!password) return seeOther("/");

  if (!(await isPassword(submitted, password))) {
    await record(request.headers, "wrong", "Entered a wrong password", next);
    await new Promise((resolve) => setTimeout(resolve, WRONG_PASSWORD_DELAY_MS));
    return seeOther(`/login?error=1&next=${encodeURIComponent(next)}`);
  }

  await record(request.headers, "signin", `Signed in with the password, going to ${screenName(next)}`, next);
  const response = seeOther(next);
  const cookie = {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    // The public link is HTTPS (the tunnel says so in this header); plain localhost is not.
    secure: request.headers.get("x-forwarded-proto") === "https",
  };
  // No expiry date on the session: the browser drops it when it closes (lib/auth.ts caps it at 12 hours anyway).
  response.cookies.set(SESSION_COOKIE, await issue(password, "session"), cookie);
  // Lets the page load that follows this redirect through, once (see proxy.ts).
  response.cookies.set(ENTRY_COOKIE, await issue(password, "entry"), { ...cookie, maxAge: ENTRY_MAX_AGE_SECONDS });
  return response;
}
