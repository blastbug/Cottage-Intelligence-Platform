import { NextResponse } from "next/server";
import { dashboardPassword, isPassword, issue, safeNext, sessionCookie, SESSION_COOKIE } from "@/lib/auth";
import { record, screenName } from "@/lib/visitors";

const WRONG_PASSWORD_DELAY_MS = 800; // slows down guessing

// A relative Location keeps the visitor on the address they came in by (localhost or the public link).
function seeOther(location: string) {
  return new NextResponse(null, { status: 303, headers: { Location: location } });
}

/** The sign-in form posts here. A correct password starts a session and returns to the page asked for. */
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
  // Good until the visitor has been idle for the set period; proxy.ts renews it on activity.
  response.cookies.set(SESSION_COOKIE, await issue(password), sessionCookie(request.headers));
  return response;
}
