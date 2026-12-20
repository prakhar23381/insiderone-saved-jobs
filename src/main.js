// @ts-check
// Boot: read config, start the app, and stop cleanly on SIGTERM / SIGINT.
import { createApp } from "./app.js";
import { ConfigError, createConfig } from "./config/index.js";

export async function main(env = process.env) {
  let config;
  try {
    config = createConfig(env);
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(err.message);
      process.exit(78); // EX_CONFIG
    }
    throw err;
  }
  const app = await createApp({ config });
  const { logger } = app.container;
  if (config.secretGenerated) {
    logger.warn("SESSION_SECRET not set: using a random one, so sessions end when the server restarts");
  }

  let signals = 0;
  const shutdown = (/** @type {string} */ signal) => {
    signals += 1;
    if (signals > 1) {
      logger.warn("second signal, exiting now", { signal });
      process.exit(1);
    }
    logger.info("shutting down", { signal });
    app.stop().then(
      () => process.exit(0),
      (err) => {
        logger.error("shutdown failed", { error: String(err) });
        process.exit(1);
      },
    );
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("unhandledRejection", (err) => logger.error("unhandled rejection", { error: String(err) }));

  await app.listen();
  return app;
}
