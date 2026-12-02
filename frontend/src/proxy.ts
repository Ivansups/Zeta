import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_PATHS = ["/login", "/tg-app", "/invite"];
const SKIP_PREFIXES = ["/api", "/_next"];
const SESSION_MARKER = "zeta-session";
const SESSION_MARKER_MAX_AGE = 30 * 24 * 60 * 60;

/**
 * Auth cookies are httpOnly, so the page cannot tell whether a refresh is
 * worth trying. Mirror the session into a readable cookie: without it the
 * client would POST /auth/refresh for every visitor, and a burst of those
 * 401s gets the visitor banned by the crowdsec bouncer.
 */
function withSessionMarker<T extends NextResponse>(response: T, hasSession: boolean): T {
  if (hasSession) {
    response.cookies.set(SESSION_MARKER, "1", {
      path: "/",
      sameSite: "lax",
      maxAge: SESSION_MARKER_MAX_AGE,
    });
  } else {
    response.cookies.delete(SESSION_MARKER);
  }
  return response;
}

function isPublic(pathname: string): boolean {
  if (SKIP_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return true;
  }
  return PUBLIC_PATHS.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );
}

/**
 * Optimistic auth check: pages require a session cookie (access or refresh).
 * Token validity is still verified by the backend on every API call.
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;

  // A valid refresh cookie means the session is recoverable client-side.
  const hasSession = Boolean(
    request.cookies.get("access_token")?.value ||
      request.cookies.get("refresh_token")?.value,
  );

  if (isPublic(pathname) || hasSession) {
    return withSessionMarker(NextResponse.next(), hasSession);
  }

  const loginUrl = new URL("/login", request.url);
  if (pathname !== "/") {
    loginUrl.searchParams.set("next", pathname);
  }
  return withSessionMarker(NextResponse.redirect(loginUrl), false);
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
