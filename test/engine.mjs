import { readFileSync } from "node:fs";

const { entries } = JSON.parse(readFileSync(new URL("../dist/engine/manifest.json", import.meta.url), "utf8"));

export async function entry(name) {
    const { module } = entries.find(e => e.name === name);
    return (await import("../dist/engine/" + module))[name];
}
