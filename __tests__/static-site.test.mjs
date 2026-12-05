import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, before } from "node:test";
import { hooks } from "./fixtures/register-app.mjs";
import { resolveSiteFile } from "../lib/static-site.ts";

let directory;
let site;
before(async () => {
  directory = await mkdtemp(join(tmpdir(), "template-static-site-"));
  site = join(directory, "site");
  await mkdir(join(site, "dir"), { recursive: true });
  await mkdir(join(site, ".hidden"));
  await mkdir(join(site, ".well-known"));
  await writeFile(join(site, "index.html"), "<h1>Home</h1>");
  await writeFile(join(site, "dir/index.html"), "<h1>Directory</h1>");
  await writeFile(join(site, "style.css"), "body { color: navy; }");
  await writeFile(join(site, "download.unknown"), new Uint8Array([0, 1, 255]));
  await writeFile(join(site, ".env"), "not public");
  await writeFile(join(site, ".hidden/file.txt"), "not public");
  await writeFile(join(site, ".well-known/x"), "not served from site");
  await writeFile(join(directory, "outside.txt"), "outside the tree");
  await symlink(join(directory, "outside.txt"), join(site, "escape.txt"));
  await symlink(directory, join(site, "escape-dir"));
  await symlink(join(site, ".env"), join(site, "hidden-alias.txt"));
  await symlink(join(site, "style.css"), join(site, "style-alias.css"));
  await mkdir(join(site, "escaping-index"));
  await symlink(join(directory, "outside.txt"), join(site, "escaping-index/index.html"));
});
after(async () => { await rm(directory, { recursive: true, force: true }); hooks.deregister(); });

const resolve = (path, method = "GET") => resolveSiteFile(path, method, site);

test("plain files carry a fixed content type, private cache policy and nosniff", async () => {
  const response = await resolve("style.css");
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "body { color: navy; }");
  assert.equal(response.headers.get("content-type"), "text/css; charset=utf-8");
  assert.equal(response.headers.get("cache-control"), "private, no-cache");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
});

test("root and both directory URL forms serve index.html", async () => {
  for (const path of ["", "dir", "dir/"]) {
    const response = await resolve(path);
    assert.equal(response.status, 200, path);
    assert.equal(await response.text(), path === "" ? "<h1>Home</h1>" : "<h1>Directory</h1>");
  }
});

test("missing files, indexes and a missing tree defer to the app or Next's 404", async () => {
  assert.equal(await resolve("missing.txt"), null);
  assert.equal(await resolveSiteFile("", "GET", join(directory, "absent")), null);
  const emptySite = join(directory, "empty");
  await mkdir(emptySite);
  assert.equal(await resolveSiteFile("", "GET", emptySite), null);
});

test("traversal, absolute paths, NUL and backslashes are 404", async () => {
  for (const path of [
    "../outside.txt", "%2e%2e/outside.txt", "%252e%252e/outside.txt",
    "a/%2e%2e/b", ".well-known/%2e%2e/style.css", ".well-known/x%00",
    "dir/%2e%2e/style.css", "%2fetc/passwd", "/etc/passwd", "//etc/passwd",
    "C:/Windows/file.txt", "style.css\0", "style.css%00", "dir\\index.html",
    "dir%5cindex.html", "%ZZ",
  ]) {
    assert.equal((await resolve(path)).status, 404, path);
  }
});

test("dot-prefixed paths defer to app routes even when a matching site file exists", async () => {
  for (const path of [".well-known/x", "%2ewell-known/x", ".env", "%2eenv", ".hidden/file.txt"]) {
    assert.equal(await resolve(path), null, path);
  }
});

test("symlinks cannot escape the tree or expose hidden files", async () => {
  for (const path of ["escape.txt", "escape-dir/outside.txt", "hidden-alias.txt", "escaping-index/"]) {
    assert.equal((await resolve(path)).status, 404, path);
  }
  assert.equal(await (await resolve("style-alias.css")).text(), "body { color: navy; }");
});

test("unknown extensions are inert binary downloads, not inferred HTML", async () => {
  const response = await resolve("download.unknown");
  assert.equal(response.headers.get("content-type"), "application/octet-stream");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new Uint8Array([0, 1, 255]));
});

test("HEAD has GET's metadata without a body; other methods are 405", async () => {
  const response = await resolve("style.css", "HEAD");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-length"), String(Buffer.byteLength("body { color: navy; }")));
  assert.equal(await response.text(), "");
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
    const denied = await resolve("style.css", method);
    assert.equal(denied.status, 405, method);
    assert.equal(denied.headers.get("allow"), "GET, HEAD");
  }
});

test("a symlink cannot replace the site root", async () => {
  const alias = join(directory, "site-alias");
  await symlink(site, alias);
  assert.equal((await resolveSiteFile("style.css", "GET", alias)).status, 404);
});
