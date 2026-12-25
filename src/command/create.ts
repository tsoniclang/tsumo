// Writes new sites and pages for the command.
import { existsSync } from "node:fs";
import { basename, extname, join, relative, resolve, sep } from "node:path";
import { Date } from "js:globals";
import { readText, writeText } from "../files/files";
import { Assets } from "../assets/library";
import { standardOperations } from "../functions/standard";
import { Style } from "../markdown/writer";
import { Source } from "../text/source";
import { State } from "../values/state";
import { show } from "../format/show";
import { Templates } from "../template/templates";
import { Table, type Value } from "../values/value";
import { buildTime, inside, placeOf } from "./build";

const archetypeText = `---
title: "{{ replaceRE "[-_]+" " " .Name | strings.FirstUpper }}"
date: {{ .Date }}
draft: true
---
`;
const configText = `baseURL = "https://example.org/"
languageCode = "en"
title = "A new site"
`;

export function newSite(folder: string): string {
    const place = resolve(folder);
    if (existsSync(join(place, "hugo.toml"))) throw new Error(`There is a site in ${place} already`);
    writeNew(join(place, "hugo.toml"), configText);
    writeNew(join(place, "content/_index.md"),
        "---\ntitle: Home\n---\n\nEdit `content/_index.md` to change this page.\n");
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
    writeNew(join(place, "layouts/page.html"), `{{ define "main" }}<h1>{{ .Title }}</h1>
{{ .Content }}{{ end }}
`);
    writeNew(join(place, "layouts/list.html"), `{{ define "main" }}<h1>{{ .Title }}</h1>
{{ .Content }}
<ul>
{{ range .Pages }}  <li><a href="{{ .RelPermalink }}">{{ .Title }}</a></li>
{{ end }}</ul>{{ end }}
`);
    return place;
}

export function newPage(source: string, path: string): string {
    const base = source === "" ? "." : source;
    const content = resolve(base, "content");
    const place = resolve(content, path);
    if (extname(place) !== ".md") throw new Error("The name of a page ends in .md");
    if (!inside(placeOf(place), placeOf(content))) throw new Error("A new page has to be inside content/");
    const inner = withSlashes(relative(content, place));
    const firstSlash = inner.find("/");
    let section = "";
    if (firstSlash !== null) section = inner.slice(inner.start, firstSlash);
    const lastSlash = inner.findLast("/");
    let folder = "";
    if (lastSlash !== null) {
        const after = lastSlash.next();
        folder = after === null ? inner : inner.slice(inner.start, after);
    }
    const fileName = basename(place, ".md");
    const name = fileName === "index" && folder !== "" ? basename(folder) : fileName;
    const own = archetypeOf(base, section);
    const time = buildTime();
    const data = pageData(name, isoDate(time), section, inner, folder, fileName);
    const text = own === null ? archetypeText : readText(own);
    writeNew(place, fill(text, own ?? "archetype", move(data), time));
    return place;
}

function writeNew(path: string, text: string): void {
    if (existsSync(path)) throw new Error(`${path} exists already`);
    writeText(path, text);
}

function withSlashes(path: string): string {
    return path.split(sep()).join("/");
}

function archetypeOf(base: string, section: string): string | null {
    const chosen = resolve(base, "archetypes", `${section}.md`);
    if (existsSync(chosen)) return chosen;
    const fallback = resolve(base, "archetypes", "default.md");
    if (existsSync(fallback)) return fallback;
    return null;
}

function isoDate(time: int64): string {
    const date = new Date(time * 1000);
    const text = date.toISOString();
    const end = text.findLast(".000Z");
    if (end === null) return text;
    return text.slice(text.start, end) + "Z";
}

function pageData(name: string, date: string, section: string, inner: string, folder: string, file: string): Value {
    let place = new Table(false);
    place.set("Path", inner);
    place.set("Dir", folder === "" ? "/" : folder);
    place.set("BaseFileName", file);
    place.set("ContentBaseName", name);
    let data = new Table(false);
    data.set("Name", name);
    data.set("Date", date);
    data.set("Type", section === "" ? "page" : section);
    data.set("Section", section);
    data.set("File", new Shared<Table>(move(place)));
    return new Shared<Table>(move(data));
}

// The text of a new page from an archetype.
function fill(text: string, name: string, data: owned<Value>, now: int64): string {
    let templates = new Templates(standardOperations(), null, null, now, ".", "", new Assets(), new Style(true, false, true, true));
    templates.add("archetype.md", new Source(name, text, 1));
    let state = new State(3);
    return show(templates.call(0, move(data), state));
}
