// @ts-check
import { randomBytes, randomUUID } from "node:crypto";

/** @type {import("../application/ports/IdGenerator.js").IdGenerator} */
export const cryptoIds = {
  uuid: () => randomUUID(),
  hex: (bytes) => randomBytes(bytes).toString("hex"),
};
