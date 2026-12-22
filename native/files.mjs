import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const decoder = new TextDecoder("utf-8", { fatal: true });
export const readText = path => decoder.decode(readFileSync(path));
export function writeText(path, text) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
}
export const report = message => { process.stderr.write(message + "\n"); };
