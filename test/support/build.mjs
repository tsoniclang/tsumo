// Builds the functions of src/library.ts for the tests, as a library of their own in .temp/engine.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../.."), folder = join(root, ".temp/engine");
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
cpSync(join(root, "src"), join(folder, "src"), { recursive: true });
cpSync(join(root, "package.json"), join(folder, "package.json"));
symlinkSync(join(root, "node_modules"), join(folder, "node_modules"), "dir");
const functions = ["renderMarkdown", "convertData", "renderTemplate", "buildSite"];
writeFileSync(join(folder, "tsonic.json"), JSON.stringify({ name: "tsumo-test", targets: { js: { exports: { "src/library.ts": functions } } } }));
const run = spawnSync("tsonic", ["build", "js"], { cwd: folder, stdio: "inherit" });
if (run.error) throw run.error;
process.exitCode = run.status ?? 1;
