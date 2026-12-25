// Digests of texts and files.
import { hash } from "node:crypto";
import { readFileSync } from "node:fs";

export function digest(algorithm: string, text: string): string {
    return hash(algorithm, text);
}

export function digestFile(algorithm: string, path: string): string {
    const data = readFileSync(path);
    return hash(algorithm, data);
}
