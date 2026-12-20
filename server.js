// The job board. `npm start` runs this; the app itself lives in src/.
import { pathToFileURL } from "node:url";
import { main } from "./src/main.js";

export { createApp } from "./src/app.js";

// Started directly (npm start), not imported by a test.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
