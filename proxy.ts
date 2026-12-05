import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/lib/app-access";
import { accessErrorResponse } from "@/lib/access-response";
import { isPublicRead } from "@/lib/public-routes";
import { resolveSiteFile } from "@/lib/static-site";

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (!isPublicRead(pathname, request.method)) {
    try {
      await requireUser();
    } catch (error) {
      return accessErrorResponse(error);
    }
  }
  // Framework assets, health and APIs keep their existing handlers, even if
  // site/ contains a colliding file. All other existing files take precedence.
  if (pathname === "/healthz" || pathname === "/favicon.ico" ||
    pathname === "/_next" || pathname.startsWith("/_next/") ||
    pathname === "/api" || pathname.startsWith("/api/")) {
    return NextResponse.next();
  }
  return await resolveSiteFile(pathname.slice(1), request.method) ?? NextResponse.next();
}

export const config = { matcher: "/:path*" };
