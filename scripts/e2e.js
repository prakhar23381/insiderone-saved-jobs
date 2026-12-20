// End-to-end test in a real browser, with no packages: starts the app, launches headless
// Chromium (Chrome, Brave, Edge or Chromium) and drives it over the DevTools protocol using
// Node's built-in WebSocket (Node 22+).
//
//   npm run e2e                       finds a browser in the usual places
//   CHROME_PATH=/path/to/chrome npm run e2e
//   E2E_SCREENSHOTS=dir npm run e2e   saves screenshots there
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app.js";
import { createConfig } from "../src/config/index.js";

const CANDIDATES = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);

if (typeof WebSocket === "undefined") {
  console.log("skip: e2e needs Node 22+ (built-in WebSocket)");
  process.exit(0);
}
const browserPath = CANDIDATES.find((p) => existsSync(p));
if (!browserPath) {
  console.log("skip: no Chromium-based browser found (set CHROME_PATH)");
  process.exit(0);
}

const shotsDir = process.env.E2E_SCREENSHOTS;
const work = await mkdtemp(join(tmpdir(), "e2e-"));
const config = createConfig({ NODE_ENV: "test", DATA_DIR: join(work, "data"), LOG_LEVEL: "silent", RATE_LIMIT_CAPACITY: "1000" });
const app = await createApp({ config });
const port = await app.listen(0, "127.0.0.1");
const url = `http://127.0.0.1:${port}/`;

const browser = spawn(browserPath, [
  "--headless=new",
  "--disable-gpu",
  "--no-first-run",
  "--no-default-browser-check",
  "--remote-debugging-port=0",
  `--user-data-dir=${join(work, "profile")}`,
  "--window-size=900,1200",
  "about:blank",
]);
const wsUrl = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("browser did not start")), 15_000);
  let buf = "";
  browser.stderr.on("data", (d) => {
    buf += d;
    const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf);
    if (m) {
      clearTimeout(timer);
      resolve(m[1]);
    }
  });
});

// ----- a tiny DevTools protocol client -----
const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let nextId = 0;
const waiting = new Map();
const problems = [];
ws.addEventListener("message", (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id && waiting.has(msg.id)) {
    const { resolve, reject } = waiting.get(msg.id);
    waiting.delete(msg.id);
    msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
  } else if (msg.method === "Fetch.requestPaused") {
    // Offline test: fail API calls the way a dropped connection does.
    ws.send(JSON.stringify({ id: ++nextId, method: "Fetch.failRequest", params: { requestId: msg.params.requestId, errorReason: "InternetDisconnected" }, sessionId: msg.sessionId }));
  } else if (msg.method === "Runtime.exceptionThrown") {
    problems.push(`exception: ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`);
  } else if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
    problems.push(`console.error: ${msg.params.args.map((a) => a.value ?? a.description).join(" ")}`);
  } else if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error") {
    problems.push(`log: ${msg.params.entry.text}`);
  }
});
const send = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    const id = ++nextId;
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });

const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
const cmd = (method, params) => send(method, params, sessionId);
await cmd("Page.enable");
await cmd("Runtime.enable");
await cmd("Log.enable");

/** Run code in the page. A helper $$ finds elements inside shadow roots too. */
const evaluate = async (code) => {
  const wrapped = `(async () => {
    const $$ = (sel, root = document) => {
      const out = [...root.querySelectorAll(sel)];
      for (const el of root.querySelectorAll("*")) if (el.shadowRoot) out.push(...$$(sel, el.shadowRoot));
      return out;
    };
    const $ = (sel) => $$(sel)[0];
    return (${code});
  })()`;
  const r = await cmd("Runtime.evaluate", { expression: wrapped, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const waitFor = async (code, what, timeoutMs = 5000) => {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await evaluate(code).catch(() => undefined);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
};
const goto = async (target) => {
  await cmd("Page.navigate", { url: target });
  await waitFor(`$$("job-card").length > 0`, "job cards");
};
const shot = async (name) => {
  if (!shotsDir) return;
  const { data } = await cmd("Page.captureScreenshot", { format: "png" });
  await writeFile(join(shotsDir, `${name}.png`), Buffer.from(data, "base64"));
};
const key = async (k, code = k) => {
  await cmd("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, text: k.length === 1 ? k : undefined });
  await cmd("Input.dispatchKeyEvent", { type: "keyUp", key: k, code });
};

// ----- the checks -----
const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(["ok", name]);
  } catch (err) {
    results.push(["FAIL", `${name}: ${err.message}`]);
  }
};
const savedCount = `$$("saved-list")[0].shadowRoot.querySelectorAll(".saved > li").length`;

await check("page loads with 8 jobs and no saved jobs", async () => {
  await goto(url + "?debug=1");
  await waitFor(`$$("job-card").length === 8`, "8 cards");
  await waitFor(`$("saved-list") && $("saved-list").shadowRoot.textContent.includes("No saved jobs")`, "empty state");
  await shot("1-loaded");
});

await check("Save puts the job in the saved list and presses the button", async () => {
  await evaluate(`$$("button.save").find(b => b.dataset.jobId === "j2").click()`);
  await waitFor(`${savedCount} === 1`, "1 saved");
  await waitFor(`$$("button.save").find(b => b.dataset.jobId === "j2").getAttribute("aria-pressed") === "true"`, "pressed");
  await waitFor(`$("job-board").shadowRoot.querySelector("#saved-h").textContent.includes("(1)")`, "heading count");
});

await check("saved jobs survive a reload", async () => {
  await goto(url + "?debug=1");
  await waitFor(`${savedCount} === 1`, "1 saved after reload");
});

await check("note and tags can be edited", async () => {
  await evaluate(`$$("saved-list")[0].shadowRoot.querySelector('[data-action="edit"]').click()`);
  await waitFor(`$$("saved-list")[0].shadowRoot.querySelector("textarea")`, "editor");
  await evaluate(`(() => { const r = $$("saved-list")[0].shadowRoot;
    r.querySelector("textarea").value = "Apply by Friday";
    r.querySelector('input[name="tags"]').value = "Remote  urgent";
    r.querySelector("form").requestSubmit(); return true; })()`);
  await waitFor(`$$("saved-list")[0].shadowRoot.querySelector(".note")?.textContent === "Apply by Friday"`, "note shown");
  await waitFor(`$$("saved-list")[0].shadowRoot.querySelector(".tags")?.textContent === "#remote#urgent"`, "tags shown");
  await shot("2-saved-with-note");
});

await check("Remove shows an Undo toast, and Undo brings the job back with its note", async () => {
  await evaluate(`$$("saved-list")[0].shadowRoot.querySelector('[data-action="remove"]').click()`);
  await waitFor(`${savedCount} === 0`, "removed");
  await waitFor(`$("toast-stack").shadowRoot.querySelector('[data-action="undo"]')`, "undo button");
  await shot("3-undo-toast");
  await evaluate(`$("toast-stack").shadowRoot.querySelector('[data-action="undo"]').click()`);
  await waitFor(`${savedCount} === 1`, "restored");
  await waitFor(`$$("saved-list")[0].shadowRoot.querySelector(".note")?.textContent === "Apply by Friday"`, "note kept");
});

await check("search filters the list (debounced)", async () => {
  await evaluate(`(() => { const i = $("#search"); i.focus(); i.value = "remote"; i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  await waitFor(`$$("job-card").length === 4`, "4 remote jobs");
});

await check("'/' focuses search and 't' changes the theme", async () => {
  await evaluate(`(document.activeElement.blur(), $("job-board").shadowRoot.activeElement?.blur(), true)`);
  await key("/", "Slash");
  await waitFor(`$("job-board").shadowRoot.activeElement?.id === "search"`, "search focused");
  await evaluate(`($("job-board").shadowRoot.activeElement.blur(), true)`);
  await key("t", "KeyT");
  await waitFor(`document.documentElement.dataset.theme === "dark"`, "dark theme");
  await shot("4-dark");
});

await check("Hindi translation", async () => {
  await evaluate(`$("job-board").shadowRoot.querySelector('[data-action="locale"]').click()`);
  await waitFor(`$("job-board").shadowRoot.querySelector("h1").textContent === "नौकरियाँ"`, "Hindi title");
  await waitFor(`document.documentElement.lang === "hi"`, "lang=hi");
  await shot("5-hindi");
  await evaluate(`$("job-board").shadowRoot.querySelector('[data-action="locale"]').click()`);
});

await check("a second tab sees changes live (Server-Sent Events)", async () => {
  const other = await send("Target.createTarget", { url: url });
  const s2 = (await send("Target.attachToTarget", { targetId: other.targetId, flatten: true })).sessionId;
  await send("Runtime.enable", {}, s2);
  const ev2 = async (code) =>
    (await send("Runtime.evaluate", { expression: `(() => { const sl = document.querySelector("job-board")?.shadowRoot?.querySelector("saved-list"); return ${code}; })()`, returnByValue: true }, s2)).result.value;
  const end = Date.now() + 5000;
  while (!(await ev2(`sl?.shadowRoot.querySelectorAll(".saved > li").length === 1`))) {
    if (Date.now() > end) throw new Error("second tab never loaded");
    await new Promise((r) => setTimeout(r, 50));
  }
  await new Promise((r) => setTimeout(r, 300)); // let its event stream connect
  await evaluate(`$$("button.save").find(b => b.dataset.jobId === "j6").click()`);
  const end2 = Date.now() + 5000;
  while (!(await ev2(`sl?.shadowRoot.querySelectorAll(".saved > li").length === 2`))) {
    if (Date.now() > end2) throw new Error("second tab did not update");
    await new Promise((r) => setTimeout(r, 50));
  }
  await send("Target.closeTarget", { targetId: other.targetId });
});

await check("no console errors, exceptions or CSP violations", async () => {
  const real = problems.filter((p) => !/favicon/.test(p));
  if (real.length) throw new Error(real.join("\n   "));
});

// Last, because requests that fail while offline log expected network errors.
await check("offline: a save shows at once, is queued, and syncs when back online", async () => {
  await goto(url);
  const before = await waitFor(`${savedCount} > 0 && ${savedCount}`, "saved list");
  const onServer = () => app.container.deps.projection.totalSaved;
  const serverBefore = onServer();
  const toasts = `$("toast-stack").shadowRoot.textContent`;
  // Offline: navigator.onLine and the offline event, and API requests fail at once.
  await cmd("Network.enable");
  await cmd("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await cmd("Fetch.enable", { patterns: [{ urlPattern: "*/api/*" }] });
  await waitFor(`navigator.onLine === false`, "offline");
  const id = await evaluate(`$$("button.save").find(b => b.getAttribute("aria-pressed") === "false").dataset.jobId`);
  await evaluate(`$$("button.save").find(b => b.dataset.jobId === ${JSON.stringify(id)}).click()`);
  await waitFor(`${savedCount} === ${before + 1}`, "optimistic save while offline");
  await waitFor(`${toasts}.includes("offline")`, "queued toast");
  await shot("5-offline");
  if (onServer() !== serverBefore) throw new Error("the save reached the server while offline");
  // Back online: the queue is sent as one batch.
  await cmd("Fetch.disable");
  await cmd("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await waitFor(`${toasts}.includes("Synced 1 change")`, "synced toast");
  if (onServer() !== serverBefore + 1) throw new Error(`server has ${onServer()} saved, expected ${serverBefore + 1}`);
  await goto(url);
  await waitFor(`${savedCount} === ${before + 1}`, "save kept after reload");
});

// ----- report and clean up -----
for (const [status, name] of results) console.log(`${status === "ok" ? "✔" : "✖"} ${name}`);
ws.close();
browser.kill();
await app.stop();
await rm(work, { recursive: true, force: true }).catch(() => {});
const failed = results.filter(([s]) => s !== "ok").length;
console.log(`\n${results.length - failed}/${results.length} browser checks passed (${browserPath.split("/").pop()})`);
process.exit(failed ? 1 : 0);
