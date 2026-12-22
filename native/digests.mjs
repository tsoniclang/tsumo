import { createHash } from "node:crypto";

export const digest = (algorithm, text) => createHash(algorithm).update(text, "utf8").digest("hex");
export const encodeBase64 = text => Buffer.from(text, "utf8").toString("base64");
export const decodeBase64 = text => Buffer.from(text, "base64").toString("utf8");
