import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from "@/lib/supabase/env";

// Deny by default: every route needs a session except these. New pages are protected automatically.
const PUBLIC_PATHS = ["/login", "/signup", "/auth/callback"];
const AUTH_PAGES = ["/login", "/signup"];

const isPublic = (path: string) => PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + "/"));

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const redirectTo = (pathname: string) => {
    const url = request.nextUrl.clone();
    url.pathname = pathname;
    url.search = "";
    return NextResponse.redirect(url);
  };

  // DEMO MODE (only when Supabase is not configured): there is no sign-in or sign-up screen. Every page opens directly and the
  // browser starts the sample session by itself (see AppShell), so the preview lands on the Dashboard. This is a routing
  // convenience, not authentication: the demo has no real security. With Supabase configured, the deny-by-default rule below applies.
  if (!isSupabaseConfigured) {
    if (AUTH_PAGES.includes(path) || path === "/") return redirectTo("/dashboard");
    return NextResponse.next({ request });
  }

  // API routes answer for themselves (the AI routes return a JSON 401 when there is no session) instead of redirecting to the login page.
  if (path.startsWith("/api/")) return NextResponse.next({ request });

  let response = NextResponse.next({ request });
  const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list: { name: string; value: string; options: CookieOptions }[]) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && !isPublic(path)) return redirectTo("/login");
  if (user && (AUTH_PAGES.includes(path) || path === "/")) return redirectTo("/dashboard");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
