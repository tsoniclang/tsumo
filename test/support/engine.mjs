import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { entries } = JSON.parse(readFileSync(new URL("../../.temp/engine/out/js/manifest.json", import.meta.url), "utf8"));

export async function entry(name) {
    const { module } = entries.find(e => e.name === name);
    return (await import("../../.temp/engine/out/js/" + module))[name];
}

export const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
export const now = Date.UTC(2026, 5, 2, 3, 4, 5) / 1000;

// A folder that is removed after the test.
export function folder(context) {
    const path = realpathSync(mkdtempSync(join(tmpdir(), "tsumo-test-")));
    context.after(() => rmSync(path, { recursive: true, force: true }));
    return path;
}

export function writeFiles(path, files) {
    for (const [name, text] of Object.entries(files)) {
        mkdirSync(dirname(join(path, name)), { recursive: true });
        writeFileSync(join(path, name), text);
    }
}

export const filesIn = path =>
    readdirSync(path, { recursive: true }).filter(name => statSync(join(path, name)).isFile()).map(name => name.replaceAll("\\", "/")).sort();

const buildSite = await entry("buildSite");

// Builds a site into a new folder and returns the folder.
export function build(context, source, options = {}) {
    const target = join(folder(context), "public");
    buildSite(JSON.stringify({ source, target, standard: join(root, "layouts"), environment: "production", ...options }), now);
    return target;
}

// Builds a site from the texts of its files. Returns the texts of the files it makes.
export function buildFiles(context, files, options = {}) {
    const source = join(folder(context), "site");
    writeFiles(source, files);
    const target = build(context, source, options);
    return Object.fromEntries(filesIn(target).map(name => [name, readFileSync(join(target, name), "utf8")]));
}
