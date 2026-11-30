import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { dashboardPassword, idleSeconds, issue, isValid, safeNext, sessionCookie, SESSION_COOKIE } from "@/lib/auth";
import { actionName, record, screenName, type VisitKind } from "@/lib/visitors";

/**
 * Password gate for the whole dashboard, switched on by DASHBOARD_PASSWORD (see lib/auth.ts).
 *
 * This runs before every page and before the /api/* rewrite to the backend, so neither can be reached
 * without signing in. The backend itself listens on 127.0.0.1 only, so this is the single way in from outside.
 *
 * A signed-in visitor stays signed in while they use the dashboard, and is locked out after
 * DASHBOARD_IDLE_MINUTES without activity. Activity renews the session here: a page load, a screen change
 * (/auth/seen) and mouse or keyboard use (/auth/touch, sent by lib/idle.ts). The data an open page fetches
 * by itself does not renew it, so a tab left open still locks.
 *
 * It also keeps the visitor log (lib/visitors.ts): links opened, and changes made through the dashboard.
 * Sign-ins, locks and the screens viewed are recorded by the routes under app/auth.
 */
export async function proxy(request: NextRequest, event: NextFetchEvent) {
  const password = dashboardPassword();
  const { pathname, search } = request.nextUrl;
  const to = (path: string) => NextResponse.redirect(new URL(path, request.url));
  // Written after the response is on its way, so logging never slows a page down.
  const log = (kind: VisitKind, what: string) => event.waitUntil(record(request.headers, kind, what, pathname + search));

  if (!password) {
    // No password set: an open dashboard with no lock.
    if (pathname === "/auth/touch") return NextResponse.json({ idleSeconds: 0 });
    return pathname === "/login" || pathname === "/auth/lock" ? to("/") : NextResponse.next();
  }
  if (pathname === "/auth/login" || pathname === "/auth/lock") return NextResponse.next();

  const signedIn = await isValid(password, request.cookies.get(SESSION_COOKIE)?.value);
  // The visitor did something: the idle period starts again from now.
  const renewed = async (response: NextResponse) => {
    response.cookies.set(SESSION_COOKIE, await issue(password), sessionCookie(request.headers));
    return response;
  };
  const refused = () => NextResponse.json({ detail: "Sign in to view this dashboard." }, { status: 401 });

  if (pathname === "/login") {
    // Already signed in: no need to ask again.
    return signedIn ? to(safeNext(request.nextUrl.searchParams.get("next"))) : NextResponse.next();
  }
  if (pathname === "/auth/touch") {
    // The open dashboard reports mouse or keyboard use, and learns how long it may sit idle.
    return signedIn ? renewed(NextResponse.json({ idleSeconds: idleSeconds() })) : refused();
  }

  const signIn = () => to(`/login?next=${encodeURIComponent(pathname + search)}`);
  const isData = pathname.startsWith("/api/");
  const isChange = !["GET", "HEAD", "OPTIONS"].includes(request.method);
  const isPage = !isData && isPageLoad(request);

  if (signedIn) {
    if (isData && isChange) log("action", actionName(request.method, pathname));
    const response = NextResponse.next();
    if (isPage) {
      response.headers.set("Cache-Control", "private, no-store"); // no browser or CDN may replay this page after a lock
      return renewed(response);
    }
    return pathname === "/auth/seen" ? renewed(response) : response;
  }

  if (isPage) {
    log("open", `Opened the link (${screenName(pathname)}): sign-in screen shown`);
    return signIn();
  }
  // Data requests get a plain 401; anything else is sent to the sign-in screen.
  if (isData || isChange) {
    if (isData && isChange) log("refused", `Refused, not signed in: ${actionName(request.method, pathname)}`);
    return refused();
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
