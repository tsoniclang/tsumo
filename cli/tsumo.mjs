#!/usr/bin/env node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { serve } from "./server.mjs";

const usage = `Usage: tsumo [build] [options]      make the site
       tsumo server [options]       make it, serve it and follow changes
       tsumo new site FOLDER        start a site
       tsumo new PATH.md            start a page below content/
       tsumo version

  -s, --source FOLDER        the folder of the site (.)
  -d, --destination FOLDER   where the site is written (public)
  -b, --baseURL ADDRESS      the address of the home page
      --themesDir FOLDER     the folder of the themes
  -e, --environment NAME     production, or development for the server
  -D, --buildDrafts          include drafts
  -F, --buildFuture          include pages with a later date
      --no-clean             keep files that this build did not make
      --bind ADDRESS         the address the server listens to (127.0.0.1)
  -p, --port NUMBER          and its port (1313)
      --no-watch             do not follow changes
`;

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { entries } = JSON.parse(readFileSync(join(root, "dist/engine/manifest.json"), "utf8"));

async function entry(name) {
    const { module } = entries.find(candidate => candidate.name === name);
    return (await import(pathToFileURL(join(root, "dist/engine", module))))[name];
}

class Mistake extends Error {}

function inside(path, folder) { return path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep); }

// The real place of a path whose last parts may not exist yet.
function placeOf(path) {
    const full = resolve(path);
    if (existsSync(full)) return realpathSync(full);
    return dirname(full) === full ? full : join(placeOf(dirname(full)), basename(full));
}

// Seconds since 1970. SOURCE_DATE_EPOCH makes a build repeatable.
function buildTime() {
    const given = process.env.SOURCE_DATE_EPOCH;
    if (given === undefined || given === "") return Math.floor(Date.now() / 1000);
    if (!/^\d{1,12}$/.test(given)) throw new Mistake("SOURCE_DATE_EPOCH has to be a whole number of seconds");
    return Number(given);
}

function requestFrom(values, server) {
    const source = resolve(values.source ?? ".");
    if (!existsSync(source)) throw new Mistake(`There is no folder ${source}`);
    const target = placeOf(values.destination === undefined ? join(source, "public") : values.destination);
    if (inside(realpathSync(source), target)) throw new Mistake("The destination cannot contain the source");
    for (const name of ["content", "layouts", "static", "data", "themes", "config", "docs", "assets"]) {
        if (inside(target, join(realpathSync(source), name))) throw new Mistake(`The destination cannot be in ${name}`);
    }
    return { source, target, standard: join(root, "layouts"), base: values.baseURL ?? "", themes: values.themesDir === undefined ? "" : resolve(values.themesDir),
        environment: values.environment ?? (server ? "development" : "production"), server,
        drafts: values.buildDrafts ?? false, future: values.buildFuture ?? false };
}

// The new files are written beside the old ones and take their place at the
// end, so a mistake leaves the last good site as it was.
async function build(request, clean) {
    const make = await entry("buildSite");
    const started = performance.now();
    mkdirSync(dirname(request.target), { recursive: true });
    const work = mkdtempSync(join(dirname(request.target), ".tsumo-"));
    try {
        const fresh = join(work, "new");
        mkdirSync(fresh);
        if (!clean && existsSync(request.target)) {
            const { cpSync } = await import("node:fs");
            cpSync(request.target, fresh, { recursive: true });
        }
        const files = make(JSON.stringify({ ...request, target: fresh }), buildTime());
        const old = join(work, "old");
        const replaced = existsSync(request.target);
        if (replaced) renameSync(request.target, old);
        try {
            renameSync(fresh, request.target);
        } catch (error) {
            if (replaced) renameSync(old, request.target);
            throw error;
        }
        return `${files} files in ${Math.round(performance.now() - started)} ms`;
    } finally {
        rmSync(work, { recursive: true, force: true });
    }
}

function writeNew(path, text) {
    if (existsSync(path)) throw new Mistake(`${path} exists already`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
}

function newSite(folder) {
    if (folder === undefined) throw new Mistake("Which folder?");
    const place = resolve(folder);
    if (existsSync(join(place, "hugo.toml"))) throw new Mistake(`There is a site in ${place} already`);
    writeNew(join(place, "hugo.toml"), 'baseURL = "https://example.org/"\nlanguageCode = "en"\ntitle = "A new site"\n');
    writeNew(join(place, "content/_index.md"), "---\ntitle: Home\n---\n\nEdit `content/_index.md` to change this page.\n");
    writeNew(join(place, "layouts/baseof.html"), `<!doctype html>
<html lang="{{ site.Language.Locale }}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width">
  <title>{{ .Title }}</title>
</head>
<body>
{{ block "main" . }}{{ end }}
</body>
</html>
`);
    writeNew(join(place, "layouts/page.html"), '{{ define "main" }}<h1>{{ .Title }}</h1>\n{{ .Content }}{{ end }}\n');
    writeNew(join(place, "layouts/list.html"), `{{ define "main" }}<h1>{{ .Title }}</h1>
{{ .Content }}
<ul>
{{ range .Pages }}  <li><a href="{{ .RelPermalink }}">{{ .Title }}</a></li>
{{ end }}</ul>{{ end }}
`);
    return place;
}

const archetype = `---
title: "{{ replaceRE "[-_]+" " " .Name | strings.FirstUpper }}"
date: {{ .Date }}
draft: true
---
`;

// archetypes/NAME.md is for the section NAME, and archetypes/default.md for the others.
async function newPage(source, path) {
    const content = resolve(source ?? ".", "content");
    const place = resolve(content, path);
    if (extname(place) !== ".md") throw new Mistake("The name of a page ends in .md");
    if (!inside(placeOf(place), placeOf(content))) throw new Mistake("A new page has to be inside content/");
    const inner = relative(content, place).replaceAll(sep, "/");
    const section = inner.includes("/") ? inner.slice(0, inner.indexOf("/")) : "";
    const folder = inner.slice(0, inner.lastIndexOf("/") + 1);
    const file = basename(place, ".md");
    const name = file === "index" && folder !== "" ? basename(folder) : file;
    const own = [section, "default"].map(kind => resolve(source ?? ".", "archetypes", `${kind}.md`)).find(path => existsSync(path));
    const time = buildTime();
    const data = { Name: name, Date: new Date(time * 1000).toISOString().replace(".000Z", "Z"), Type: section === "" ? "page" : section, Section: section,
        File: { Path: inner, Dir: folder === "" ? "/" : folder, BaseFileName: file, ContentBaseName: name } };
    const fill = await entry("fillArchetype");
    writeNew(place, fill(own === undefined ? archetype : readFileSync(own, "utf8"), own ?? "archetype", JSON.stringify(data), time));
    return place;
}

const options = {
    source: { type: "string", short: "s" }, destination: { type: "string", short: "d" }, baseURL: { type: "string", short: "b" },
    themesDir: { type: "string" }, environment: { type: "string", short: "e" }, buildDrafts: { type: "boolean", short: "D" },
    buildFuture: { type: "boolean", short: "F" }, clean: { type: "boolean" }, watch: { type: "boolean" },
    bind: { type: "string" }, port: { type: "string", short: "p" }, help: { type: "boolean", short: "h" },
};

async function main() {
    let parsed;
    try {
        parsed = parseArgs({ options, allowPositionals: true, allowNegative: true });
    } catch (error) {
        throw new Mistake(`${error.message}\n\n${usage}`);
    }
    const { values, positionals: [command = "build", ...rest] } = parsed;
    if (values.help || command === "help") return console.log(usage);
    if (command === "version") return console.log(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version);
    if (command === "new" && rest.length === 2 && rest[0] === "site") return console.log(newSite(rest[1]));
    if (command === "new" && rest.length === 1 && rest[0] !== "site") return console.log(await newPage(values.source, rest[0]));
    if (rest.length !== 0 || !["build", "server"].includes(command)) throw new Mistake(usage);
    if (command === "build") return console.log(await build(requestFrom(values, false), values.clean ?? true));

    const port = Number(values.port ?? 1313);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Mistake("The port has to be a number up to 65535");
    const bind = values.bind ?? "127.0.0.1";
    const target = values.destination ?? join(resolve(values.source ?? "."), ".tsumo-server");
    const request = requestFrom({ ...values, destination: target, baseURL: values.baseURL ?? `http://${bind.includes(":") ? `[${bind}]` : bind}:${port}/` }, true);
    await serve({ request, bind, port, watch: values.watch ?? true, build: () => build(request, true) });
}

try {
    await main();
} catch (error) {
    console.error(error instanceof Mistake || process.env.TSUMO_TRACE === undefined ? error.message ?? String(error) : error.stack);
    process.exitCode = 1;
}
