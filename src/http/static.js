// @ts-check
// Static files with content-hashed names, built in memory at start-up (no build step).
//
//   /assets/app.js            -> no-cache (always check)
//   /assets/app.3f9a1c2b.js   -> immutable for a year (the name changes when the file does)
//
// The page gets an import map from plain names to hashed names, so modules can keep
// importing "./store.js" and still get the cached, hashed file.
// Only files found at start-up are served, so paths like /assets/../server.js cannot escape.
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

/** @typedef {{ bytes: Buffer, type: string, hashed: string }} Asset */

/** @param {string} publicDir */
export async function buildAssets(publicDir = fileURLToPath(new URL("../../public", import.meta.url))) {
  const assetsDir = join(publicDir, "assets");
  /** @type {Map<string, Asset>} plain URL -> asset */
  const byPlain = new Map();
  /** @type {Map<string, Asset>} hashed URL -> asset */
  const byHashed = new Map();

  for (const file of await walk(assetsDir)) {
    const bytes = await readFile(file);
    const url = "/assets/" + relative(assetsDir, file).split(sep).join("/");
    const ext = extname(file);
    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 10);
    const hashed = url.slice(0, -ext.length) + "." + hash + ext;
    const asset = { bytes, type: TYPES[/** @type {keyof typeof TYPES} */ (ext)] ?? "application/octet-stream", hashed };
    byPlain.set(url, asset);
    byHashed.set(hashed, asset);
  }

  const importMap = {
    imports: Object.fromEntries([...byPlain].filter(([u]) => u.endsWith(".js")).map(([u, a]) => [u, a.hashed])),
  };
  const precache = [...byPlain.values()].map((a) => a.hashed);
  const template = await readFile(join(publicDir, "index.html"), "utf8");
  const sw = await readFile(join(publicDir, "sw.js"));
  const manifestFile = await readFile(join(publicDir, "manifest.webmanifest")).catch(() => null);

  /** Resolve "/assets/x" in the template to its hashed URL. @param {string} plain */
  const href = (plain) => byPlain.get(plain)?.hashed ?? plain;

  return {
    /** @param {string} nonce */
    page(nonce) {
      return template
        .replaceAll("{{nonce}}", nonce)
        .replace("{{importmap}}", JSON.stringify(importMap).replace(/</g, "\\u003c"))
        .replace(/\{\{asset:([^}]+)\}\}/g, (_, p) => href(p));
    },
    sw,
    manifestFile,
    precache,
    /** @param {string} path @returns {{ asset: Asset, immutable: boolean } | null} */
    lookup(path) {
      const hashed = byHashed.get(path);
      if (hashed) return { asset: hashed, immutable: true };
      const plain = byPlain.get(path);
      return plain ? { asset: plain, immutable: false } : null;
    },
  };
}

/** @param {string} dir @returns {Promise<string[]>} */
async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else if (!entry.name.startsWith(".")) out.push(full);
  }
  return out.sort();
}

/** @typedef {Awaited<ReturnType<typeof buildAssets>>} Assets */

/** @param {Assets} assets @returns {import("./kernel.js").Middleware} */
export function staticFiles(assets) {
  return async (ctx, next) => {
    if (ctx.method !== "GET" && ctx.method !== "HEAD") return next();
    if (ctx.path === "/" || ctx.path === "/index.html") {
      ctx.route = "/";
      ctx.status = 200;
      ctx.set("content-type", TYPES[".html"]);
      ctx.set("cache-control", "no-cache");
      ctx.body = assets.page(ctx.state.nonce);
      return;
    }
    if (ctx.path === "/sw.js") {
      ctx.route = "/sw.js";
      ctx.status = 200;
      ctx.set("content-type", TYPES[".js"]);
      ctx.set("cache-control", "no-cache");
      ctx.set("service-worker-allowed", "/");
      ctx.body = assets.sw;
      return;
    }
    if (ctx.path === "/assets-manifest.json") {
      ctx.route = "/assets-manifest.json";
      ctx.status = 200;
      ctx.set("cache-control", "no-cache");
      ctx.body = { precache: assets.precache };
      return;
    }
    if (ctx.path === "/manifest.webmanifest" && assets.manifestFile) {
      ctx.route = "/manifest.webmanifest";
      ctx.status = 200;
      ctx.set("content-type", TYPES[".webmanifest"]);
      ctx.body = assets.manifestFile;
      return;
    }
    if (ctx.path.startsWith("/assets/")) {
      const hit = assets.lookup(ctx.path);
      if (hit) {
        ctx.route = "/assets/*";
        ctx.status = 200;
        ctx.set("content-type", hit.asset.type);
        ctx.set("cache-control", hit.immutable ? "public, max-age=31536000, immutable" : "no-cache");
        ctx.body = hit.asset.bytes;
        return;
      }
    }
    await next();
  };
}
