import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { dashboardPassword, ENTRY_COOKIE, isValid, SESSION_COOKIE } from "@/lib/auth";
import { actionName, record, screenName, type VisitKind } from "@/lib/visitors";

/**
 * Password gate for the whole dashboard, switched on by DASHBOARD_PASSWORD (see lib/auth.ts).
 *
 * This runs before every page and before the /api/* rewrite to the backend, so neither can be reached
 * without signing in. The backend itself listens on 127.0.0.1 only, so this is the single way in from outside.
 *
 * The password is asked on every visit: a page load (opening the link, a new tab, a reload) only gets
 * through once, straight after a correct password. Moving between screens inside the open dashboard is
 * not a page load, so it carries on with the session alone.
 *
 * It also keeps the visitor log (lib/visitors.ts): links opened, and changes made through the dashboard.
 * Sign-ins and the screens viewed are recorded by app/auth/login and app/auth/seen.
 */
export async function proxy(request: NextRequest, event: NextFetchEvent) {
  const password = dashboardPassword();
  const { pathname, search } = request.nextUrl;
  const to = (path: string) => NextResponse.redirect(new URL(path, request.url));
  // Written after the response is on its way, so logging never slows a page down.
  const log = (kind: VisitKind, what: string) => event.waitUntil(record(request.headers, kind, what, pathname + search));

  if (!password) return pathname === "/login" ? to("/") : NextResponse.next();
  if (pathname === "/login" || pathname === "/auth/login") return NextResponse.next();

  const signIn = () => to(`/login?next=${encodeURIComponent(pathname + search)}`);
  const signedIn = await isValid(password, "session", request.cookies.get(SESSION_COOKIE)?.value);
  const isData = pathname.startsWith("/api/");

  if (!isData && isPageLoad(request)) {
    const justSignedIn = signedIn && (await isValid(password, "entry", request.cookies.get(ENTRY_COOKIE)?.value));
    if (!justSignedIn) {
      if (signedIn) log("reopen", `Reloaded or reopened ${screenName(pathname)}: asked for the password again`);
      else log("open", `Opened the link (${screenName(pathname)}): sign-in screen shown`);
      return signIn();
    }
    const response = NextResponse.next();
    response.cookies.delete(ENTRY_COOKIE); // the pass is spent: the next page load asks for the password again
    response.headers.set("Cache-Control", "private, no-store"); // and no browser or CDN may replay this page
    return response;
  }

  const isChange = !["GET", "HEAD", "OPTIONS"].includes(request.method);
  if (signedIn) {
    if (isData && isChange) log("action", actionName(request.method, pathname));
    return NextResponse.next();
  }
  // Data requests get a plain 401; anything else is sent to the sign-in screen.
  if (isData || isChange) {
    if (isChange) log("refused", `Refused, not signed in: ${actionName(request.method, pathname)}`);
    return NextResponse.json({ detail: "Sign in to view this dashboard." }, { status: 401 });
  }
  return signIn();
}

/** A browser loading a page into a tab (typed address, link, reload), as opposed to the open app fetching. */
function isPageLoad(request: NextRequest): boolean {
  const mode = request.headers.get("sec-fetch-mode");
  if (mode) return mode === "navigate";
  // Browsers too old to say: a page load asks for HTML, the app's own requests do not.
  return (request.headers.get("accept") ?? "").includes("text/html");
}

export const config = {
  // Everything except build assets and optimized images, which the sign-in screen itself needs.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
