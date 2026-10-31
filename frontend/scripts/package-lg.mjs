#!/usr/bin/env node
/**
 * Packages the static build for LG's network (guide: ../DEPLOY-LG.md). Run `npm run package:lg`,
 * which builds first. Produces:
 *
 *   release/chamber-utilisation-lg/
 *     site/          the dashboard, with dashboard-config.json (the IOsense address)
 *     serve.mjs      zero-dependency web server, port 8424
 *     README.md      the deployment guide
 *     BUILD.txt      when this package was built
 *   release/chamber-utilisation-lg.tar.gz
 *
 * Nothing secret goes in: every user signs in to IOsense with their own SSO token.
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const frontend = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(frontend, "out");
const release = join(frontend, "release");
const name = "chamber-utilisation-lg";
const target = join(release, name);

if (!existsSync(join(out, "index.html"))) {
  console.error("No static build in out/. Run: npm run package:lg");
  process.exit(1);
}

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
cpSync(out, join(target, "site"), { recursive: true });

cpSync(join(frontend, "scripts", "serve-static.mjs"), join(target, "serve.mjs"));
cpSync(join(frontend, "..", "DEPLOY-LG.md"), join(target, "README.md"));
writeFileSync(join(target, "BUILD.txt"), `Chamber Utilisation dashboard\nBuilt ${new Date().toISOString()}\n`);

const archive = join(release, `${name}.tar.gz`);
execFileSync("tar", ["-czf", archive, "-C", release, name]);

console.log(`LG package ready (${Math.round(statSync(archive).size / 1024)} KB):`);
console.log(`  ${archive}`);
