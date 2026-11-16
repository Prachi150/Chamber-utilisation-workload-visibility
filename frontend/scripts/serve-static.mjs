#!/usr/bin/env node
/**
 * Serves the dashboard's static files. Plain Node.js 18+, nothing to install – suitable for a
 * server inside LG's network with no internet access. Shipped in the LG package as serve.mjs.
 *
 *   node serve.mjs                 # serves ./site next to this file (the LG package layout)
 *   node serve-static.mjs out      # serves a given folder (our own server)
 *   PORT=8424 HOST=0.0.0.0 node serve.mjs
 *   PREVIEW=1 node serve-static.mjs out   # our server only: made-up data, see preview.ts. Never at LG.
 *
 * Routing follows Next's static-export guide: a path maps to that file, `<path>.html` or
 * `<path>/index.html`; anything else is 404.html with status 404.
 * Fingerprinted assets (/_next/static/…) are cached for a year; everything else, including
 * dashboard-config.json, is revalidated on every load, so edits show up on the next reload.
 */
import { createServer } from "node:http";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const besideScript = join(dirname(fileURLToPath(import.meta.url)), "site");
const root = resolve(process.argv[2] ?? (existsSync(besideScript) ? besideScript : "out"));
const port = Number(process.env.PORT ?? 8424);
const host = process.env.HOST ?? "0.0.0.0";
const preview = process.env.PREVIEW === "1";

if (!existsSync(join(root, "index.html"))) {
  console.error(`No index.html in ${root}. Pass the dashboard folder, e.g. node serve.mjs ~/chamber-utilisation-lg/site`);
  process.exit(1);
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

const isFile = (path) => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

/** The file a URL path maps to, or null. Never resolves outside root. */
function fileFor(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const candidate = resolve(root, "." + decoded);
  if (candidate !== root && !candidate.startsWith(root + sep)) return null;
  return [candidate, candidate + ".html", join(candidate, "index.html")].find(isFile) ?? null;
}

const notFoundPage = join(root, "404.html");

const server = createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  let pathname;
  try {
    pathname = new URL(req.url ?? "/", "http://localhost").pathname;
  } catch {
    res.writeHead(400).end();
    return;
  }
  const found = fileFor(pathname);
  // Preview: the site's settings, with "preview": true added (the file on disk stays as it is).
  if (preview && found && pathname === "/dashboard-config.json") {
    const body = JSON.stringify({ ...JSON.parse(readFileSync(found, "utf8")), preview: true });
    res.writeHead(200, { "Content-Type": TYPES[".json"], "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
    res.end(req.method === "HEAD" ? undefined : body);
    return;
  }
  const file = found ?? (isFile(notFoundPage) ? notFoundPage : null);
  const status = found ? 200 : 404;
  if (!file) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found");
    return;
  }
  res.writeHead(status, {
    "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
    "Content-Length": statSync(file).size,
    "Cache-Control": found && pathname.startsWith("/_next/static/") ? "public, max-age=31536000, immutable" : "no-cache",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  createReadStream(file)
    .on("error", () => res.destroy())
    .pipe(res);
});

server.on("error", (err) => {
  console.error(
    err.code === "EADDRINUSE"
      ? `Port ${port} is already in use. Stop the other program, or start on another port: PORT=<port> node serve.mjs`
      : `Could not start: ${err.message}`,
  );
  process.exit(1);
});

server.listen(port, host, () => {
  const addresses =
    host === "0.0.0.0"
      ? Object.values(networkInterfaces())
          .flat()
          .filter((a) => a && a.family === "IPv4" && !a.internal)
          .map((a) => a.address)
      : [host];
  console.log(`Chamber Utilisation dashboard – serving ${root}${preview ? " (PREVIEW: made-up data)" : ""}`);
  for (const address of addresses.length ? addresses : ["localhost"]) console.log(`  http://${address}:${port}/`);
});
