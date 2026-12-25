import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const text = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
const files = folder => readdirSync(new URL("../../" + folder, import.meta.url), { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => posix.join(entry.parentPath.replaceAll("\\", "/"), entry.name).slice(root.length));
const root = fileURLToPath(new URL("../../", import.meta.url)).replaceAll("\\", "/");
const source = "src/values/arguments.ts", templates = "src/template/templates.ts";
const hooks = "test/sites/features/site/layouts/_markup";
const labels = cell => Array.from(cell.matchAll(/`([^`]+)`/g), row => row[1]);

function table(page, heading) {
    const parts = page.split(heading + "\n");
    assert.equal(parts.length, 2, heading);
    return parts[1].split("\n\n")[0].split("\n").slice(1).filter(line => line.startsWith("| "))
        .map(line => line.slice(2, -2).split(" | "));
}

function limits(paths) {
    const units = new Map();
    for (const file of paths) {
        const folder = posix.dirname(file);
        assert.notEqual(folder, "test", file);
        for (const part of folder.split("/")) {
            assert.ok(!["misc", "internal", "common", "helpers"].includes(part), folder);
            if (part === "support") assert.equal(folder, "test/support");
        }
        if (/\.(ts|mjs)$/.test(file)) {
            const count = text(file).trimEnd().split("\n").length;
            assert.ok(count <= 600, file + " has " + count + " lines, limit 600");
        }
        if (!units.has(folder)) units.set(folder, new Set());
        units.get(folder).add(posix.basename(file).split(".")[0]);
    }
    for (const [folder, names] of units) {
        if (folder === hooks) {
            const expected = ["blockquote", "codeblock", "heading", "image", "link"].map(name => hooks + "/render-" + name + ".html");
            assert.deepEqual(paths.filter(file => posix.dirname(file) === hooks).sort(), expected);
            continue;
        }
        assert.ok(names.size <= 20, folder + " has " + names.size + " units, limit 20");
        const first = new Map();
        for (const name of names) {
            const word = name.split("-")[0];
            first.set(word, (first.get(word) ?? 0) + 1);
            assert.ok(first.get(word) < 3, folder + " needs a folder for " + word);
        }
    }
}

function ordered(modules) {
    const open = new Set(), finished = new Set();
    function visit(name) {
        if (finished.has(name)) return;
        assert.ok(!open.has(name), "Import cycle " + [...open, name].join(" -> "));
        open.add(name);
        assert.ok(modules.has(name), "Unknown module " + name);
        for (const other of modules.get(name).allowed) visit(other);
        open.delete(name);
        finished.add(name);
    }
    for (const name of modules.keys()) visit(name);
}

function imports(files, modules) {
    let exceptions = 0;
    for (const file of files) {
        if (!/\.(ts|mjs)$/.test(file)) continue;
        const folder = posix.dirname(file);
        for (const [row, name] of text(file).matchAll(/^(?:import|export)\s+[^;]*?\bfrom\s+["'](\.[^"']+)["'];/gm)) {
            const path = posix.join(folder, name) + (file.endsWith(".ts") ? ".ts" : "");
            assert.ok(files.includes(path), file + " imports absent " + name);
            const other = posix.dirname(path);
            if (file === source && path === templates) {
                assert.equal(row, 'import type { Templates } from "../template/templates";');
                exceptions += 1;
            } else if (folder !== other) {
                assert.ok(modules.get(folder).allowed.includes(other), file + " imports " + path);
                assert.ok(modules.get(other).exposed.includes(posix.basename(path)), file + " imports private " + path);
            }
        }
    }
    assert.equal(exceptions, 1);
}

test("the modules of the design own every source and test file", () => {
    const page = text("docs/design.md").split("## 2. Directory structure\n")[1].split("## 3.")[0];
    const rows = table(page, "| Module | Owns | May import | Public files | Section | Tests |");
    const modules = new Map();
    const sources = files("src").sort(), tests = files("test").sort();
    for (const [name, owns, allowed, exposed, section, subjects] of rows) {
        const [folder] = labels(name);
        assert.ok(folder && owns && section && subjects && !modules.has(folder), name);
        modules.set(folder, { allowed: labels(allowed), exposed: labels(exposed) });
        for (const file of labels(exposed)) assert.ok(sources.includes(folder + "/" + file), folder + "/" + file);
        for (const subject of labels(subjects)) assert.ok(tests.some(file => posix.dirname(file) === subject), subject);
    }
    assert.deepEqual([...modules.keys()].sort(), [...new Set(sources.map(path => posix.dirname(path)))].sort());
    const entries = table(page, "| File | Responsibility |");
    assert.deepEqual(entries.flatMap(([file]) => labels(file)).sort(), sources);
    const cases = table(page, "| Folder | Test files |");
    assert.deepEqual(cases.flatMap(([folder, names]) => {
        const paths = labels(names);
        for (const file of paths) assert.equal(posix.dirname(file), labels(folder)[0]);
        return paths;
    }).sort(), tests);
    limits([...sources, ...tests]);
    ordered(modules);
    imports(sources, modules);
});

