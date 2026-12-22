import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const digest = (algorithm, text) => createHash(algorithm).update(text, "utf8").digest("hex");
export const digestFile = (algorithm, path) => createHash(algorithm).update(readFileSync(path)).digest("hex");
export const base64OfHex = text => Buffer.from(text, "hex").toString("base64");
export const encodeBase64 = text => Buffer.from(text, "utf8").toString("base64");
export const decodeBase64 = text => Buffer.from(text, "base64").toString("utf8");
