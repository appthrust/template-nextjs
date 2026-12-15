import { toResponse } from "@appthrust/app-access";
import { PlatformConfigurationError } from "@/lib/app-access";

export function accessErrorResponse(error: unknown, request: Request): Response {
  // The SDK offers a link only for a verified app:use denial on a document.
  if (!(error instanceof PlatformConfigurationError)) return toResponse(error, request);
  const pathname = new URL(request.url).pathname;
  if (pathname === "/api" || pathname.startsWith("/api/")) return toResponse(error);

  const status = 503;
  const japanese = "現在、利用者と権限を確認できません。管理者はプラットフォーム接続の設定を確認してください。しばらくしてから再度お試しください。";
  const english = "App access is unavailable. An administrator should check the platform connection. Please try again later.";

  return new Response(
    `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${status} — App access</title></head><body><main><h1>${status}</h1><p>${japanese}</p><p lang="en">${english}</p></main></body></html>`,
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "x-appthrust-access": "unavailable",
      },
    },
  );
}
