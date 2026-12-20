// A small job board: a JSON API and one page. Run with `npm start`.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { loadJobs, searchJobs } from "./lib/jobs.js";
import { addSaved, listSaved, removeSaved } from "./lib/saved.js";
import { createSavedStore } from "./lib/savedStore.js";

const PORT = Number(process.env.PORT ?? 3000);
const SAVED_ROUTE = /^\/api\/saved\/([^/]+)$/;

function sendJson(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

/**
 * Options are for tests: jobsPath and savedPath point the app at other files.
 * Saved jobs default to saved.json next to this file.
 */
export function createApp({ jobsPath, savedPath = new URL("./saved.json", import.meta.url) } = {}) {
  const store = createSavedStore(savedPath);
  const jobsList = () => loadJobs(jobsPath);

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (req.method === "GET" && url.pathname === "/api/jobs") {
        const jobs = await jobsList();
        return sendJson(res, 200, searchJobs(jobs, url.searchParams.get("q")));
      }

      if (url.pathname === "/api/saved") {
        if (req.method !== "GET") return methodNotAllowed(res, "GET");
        return sendJson(res, 200, listSaved(await store.read(), await jobsList()));
      }

      const match = url.pathname.match(SAVED_ROUTE);
      if (match) {
        const id = decodeURIComponent(match[1]);
        if (req.method === "PUT") {
          const jobs = await jobsList();
          const { status } = await store.update((saved) => addSaved(saved, jobs, id));
          if (status === "not_found") return sendJson(res, 404, { error: `No job with id ${id}` });
          return sendJson(res, status === "added" ? 201 : 200, { id, saved: true });
        }
        if (req.method === "DELETE") {
          await store.update((saved) => ({ saved: removeSaved(saved, id) }));
          res.writeHead(204);
          return res.end();
        }
        return methodNotAllowed(res, "PUT, DELETE");
      }

      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/app.js")) {
        const file = url.pathname === "/" ? "index.html" : "app.js";
        const type = file.endsWith(".html") ? "text/html" : "text/javascript";
        const body = await readFile(new URL(`./public/${file}`, import.meta.url));
        res.writeHead(200, { "content-type": `${type}; charset=utf-8` });
        return res.end(body);
      }
      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      if (err instanceof URIError) return sendJson(res, 400, { error: "Bad job id" });
      console.error(err);
      sendJson(res, 500, { error: "Something went wrong" });
    }
  });
}

function methodNotAllowed(res, allow) {
  res.setHeader("allow", allow);
  sendJson(res, 405, { error: "Method not allowed" });
}

// Started directly (npm start), not imported by a test.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createApp().listen(PORT, () => console.log(`Job board on http://localhost:${PORT}`));
}
