import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export async function entry(name) {
    const { exports } = JSON.parse(readFileSync(new URL("../../.temp/engine/out/js/manifest.json", import.meta.url), "utf8"));
    const { module } = exports.find(e => e.name === name);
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

const executable = process.env.TSUMO_EXECUTABLE;
const buildSite = executable ? null : await entry("buildSite");

function nativeSite(source, target, { drafts, future }) {
    const args = ["build", "-s", source, "-d", target];
    if (drafts) args.push("--buildDrafts");
    if (future) args.push("--buildFuture");
    const env = { ...process.env, SOURCE_DATE_EPOCH: String(now) };
    const run = spawnSync(executable, args, { env, encoding: "utf8" });
    if (run.error) throw run.error;
    if (run.status !== 0) throw new Error(run.stderr || "Tsumo stopped on " + run.signal);
}

// Builds a site into a new folder and returns the folder.
export function build(context, source, options = {}) {
    const target = join(folder(context), "public");
    if (executable) nativeSite(source, target, options);
    else buildSite(JSON.stringify({ source, target, standard: join(root, "layouts"), environment: "production", ...options }), now);
    return target;
}

// Builds a site from the texts of its files. Returns the texts of the files it makes.
export function buildFiles(context, files, options = {}) {
    const source = join(folder(context), "site");
    writeFiles(source, files);
    const target = build(context, source, options);
    return Object.fromEntries(filesIn(target).map(name => [name, readFileSync(join(target, name), "utf8")]));
}
