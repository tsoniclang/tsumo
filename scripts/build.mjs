import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { modules } from "../native/library.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const driver = resolve(process.env.TSONIC_JS ?? join(root, "node_modules/@tsonic/javascript/dist/driver.js"));
const work = join(root, ".temp/build");
rmSync(work, { recursive: true, force: true });
cpSync(join(root, "src"), join(work, "src"), { recursive: true });
mkdirSync(join(work, "src/native"), { recursive: true });
rmSync(join(root, "dist"), { recursive: true, force: true });
mkdirSync(join(root, "dist"), { recursive: true });

const contracts = [], bindings = [];
for (const module of modules) {
    const source = "src/native/" + module.name + ".ts", file = join(root, "native", module.name + ".mjs");
    const revision = createHash("sha256").update(module.text).digest("hex");
    writeFileSync(join(work, source), module.text);
    contracts.push({ source, revision, text: module.text, operations: module.operations.map(({ start, parameters, failure }) =>
        ({ start, parameters, failure, affinity: "Independent", reentrant: false, obligation: null })) });
    // Importing a provider must have no visible effect. Check it in a new process.
    const probe = execFileSync(process.execPath, ["--input-type=module", "-e", "await import(" + JSON.stringify(file) + ")"], { encoding: "utf8" });
    if (probe !== "") throw new Error("Importing " + file + " printed output");
    const artifact = createHash("sha256").update(readFileSync(file)).digest("hex");
    const evidence = { artifact, dependencyClosure: artifact + "@" + process.version, importOnlyRun: process.version + "/" + artifact, inert: true, profile: "Node" };
    for (const { start, symbol } of module.operations) bindings.push({ source, start, revision, evidence, symbol,
        specifier: "../native/" + module.name + ".mjs",
        convention: module.text.slice(start, module.text.indexOf("\n", start)).match(/mut</) ? "Locations" : "Values" });
}
writeFileSync(join(work, "contracts.json"), JSON.stringify({ modules: contracts }));
writeFileSync(join(work, "providers.json"), JSON.stringify({ bindings }));
const files = readdirSync(join(work, "src"), { recursive: true }).filter(f => f.endsWith(".ts") && f !== "main.ts").map(f => "src/" + f).sort();
const run = spawnSync(process.execPath, [driver, "--contracts", "contracts.json", "--providers", "providers.json",
    "--out", relative(work, join(root, "dist/engine")), "--library", "src/main.ts", "--export", "renderMarkdown", "--export", "convertData", "--export", "renderTemplate", "--export", "fillArchetype", "--export", "buildSite", ...files], { cwd: work, stdio: "inherit" });
if (run.status !== 0) process.exit(1);
cpSync(join(root, "native"), join(root, "dist/native"), { recursive: true });
