import { constants } from "node:fs";
import { lstat, open, realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, join, relative, sep, win32 } from "node:path";

const contentTypes: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".pdf": "application/pdf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
};

const fileHeaders = {
  "Cache-Control": "private, no-cache",
  "X-Content-Type-Options": "nosniff",
};

function notFound(): Response {
  return new Response(null, { status: 404, headers: fileHeaders });
}

function withinSite(root: string, path: string): boolean {
  const local = relative(root, path);
  return !isAbsolute(local) && !local.split(sep).some((part) => part.startsWith("."));
}

/** Resolve a URL-relative path, never an absolute filesystem path. Null preserves Next routing. */
export async function resolveSiteFile(
  path: string,
  method: string,
  directory = join(process.cwd(), "site"),
): Promise<Response | null> {
  try {
    const tree = await lstat(directory);
    if (!tree.isDirectory() || tree.isSymbolicLink()) return notFound();
    let decoded: string;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      return notFound();
    }
    const segments = decoded.split("/");
    // Reject residual escapes rather than ever interpreting a path a second time.
    if (decoded.includes("%") || decoded.includes("\0") || decoded.includes("\\") ||
      isAbsolute(decoded) || win32.isAbsolute(decoded) ||
      segments.includes("..")) return notFound();
    // A dot-prefixed URL may belong to an app route; never read its site file.
    if (segments.some((part) => part.startsWith("."))) return null;

    const root = await realpath(directory);
    let file = await realpath(join(root, decoded));
    if (!withinSite(root, file)) return notFound();
    if ((await stat(file)).isDirectory()) {
      file = await realpath(join(file, "index.html"));
      if (!withinSite(root, file)) return notFound();
    }
    // The deployed site is an immutable artifact. Resolve symlinks before opening;
    // O_NOFOLLOW also refuses a final-component symlink replaced after realpath.
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const metadata = await handle.stat();
      if (!metadata.isFile()) return notFound();
      if (method !== "GET" && method !== "HEAD") {
        return new Response(null, { status: 405, headers: { ...fileHeaders, Allow: "GET, HEAD" } });
      }
      const bytes = method === "HEAD" ? null : await handle.readFile();
      return new Response(bytes === null ? null : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), {
        headers: {
          ...fileHeaders,
          "Content-Type": contentTypes[extname(file).toLowerCase()] ?? "application/octet-stream",
          "Content-Length": String(metadata.size),
        },
      });
    } finally {
      await handle.close();
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    if (code === "ELOOP") return notFound();
    throw error;
  }
}
