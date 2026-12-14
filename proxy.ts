import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/lib/app-access";
import { accessErrorResponse } from "@/lib/access-response";
import { isPublicRead } from "@/lib/public-routes";

export async function proxy(request: NextRequest) {
  if (isPublicRead(request.nextUrl.pathname, request.method)) {
    return NextResponse.next();
  }
  try {
    await requireUser();
    const next = NextResponse.next();
    next.headers.set("Cache-Control", "private, no-store");
    return next;
  } catch (error) {
    return accessErrorResponse(error, request);
  }
}

export const config = { matcher: "/:path*" };
