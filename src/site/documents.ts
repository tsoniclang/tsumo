import { pathEnd } from "../addresses.js";
import { Error, Shared } from "tsonic/resources";
import { flagIn, folded, readData, textIn } from "../data/read.js";
import { firstUpper, replaceText } from "../functions/text.js";
import { skipWhite } from "../characters.js";
import { splitLines } from "../markdown/lines.js";
import { unescape } from "../markdown/scan.js";
import { renderMarkdown } from "../markdown/writer.js";
import { append, at, count, createList, edit, type List } from "../native/list.js";
import { fileCount, fileName, isFile, openFolder, readText } from "../native/files.js";
import { builder, concat, find, finish, length, lower, put, slice, startsAt } from "../native/text.js";
import { endsWith, firstName, folderOf, follow, isMarkdown, joinPath, lastName, split, withoutEnding } from "../paths.js";
import { plainText, trimmed } from "../plain.js";
import { Source } from "../source.js";
import { type Items, itemsOf, Table, tableOf, type Value } from "../template/value.js";
import type { Request } from "./config.js";
import { type Library, Mount } from "./library.js";
import { findDocument, isOutside, siteAddress } from "./links.js";
import { emptyFront, Front, Page, readFront } from "./page.js";

// Sites made from folders of documents. `tsumo.docs.json` says which folders
// are mounted, and where. The documents need no settings of their own.

export const documentsFile: string = "tsumo.docs.json";

function withoutSlashes(text: string): string { return follow("", trimmed(text)) ?? ""; }

function mountFrom(settings: Table, source: string): Mount {
    const prefix = withoutSlashes(textIn(settings, "prefix"));
    const name = textIn(settings, "name");
    const folder = textIn(settings, "source");
    const site = textIn(settings, "repoUrl");
    const branch = textIn(settings, "repoBranch");
    const start = textIn(settings, "navPath");
    if (folder === "") throw new Error(concat(source, ": every mount needs a source"));
    const plain = endsWith(site, "/") ? slice(site, 0, length(site) - 1) : site;
    const view = plain === "" ? "" : concat(concat(plain, "/blob/"), branch === "" ? "main" : branch);
    return new Mount(name === "" ? concat("/", prefix) : name, folder, prefix, view, withoutSlashes(textIn(settings, "repoPath")),
        start === "" ? "README.md" : start);
}

// `get-started` becomes `Get Started`.
function titleOf(name: string): string {
    const words = split(replaceText(replaceText(name, "_", "-", -1), ".", "-", -1), "-");
    let output = builder();
    let first = true;
    for (let i: uint32 = 0; i < count(words); i += 1) {
        const word = trimmed(at(words, i));
        if (word === "") continue;
        if (!first) put(output, " ");
        put(output, firstUpper(word));
        first = false;
    }
    return finish(output);
}

// The heading in the first line of a document that has text.
function headingOf(text: string): string {
    const start = skipWhite(text, 0);
    if (!startsAt(text, "# ", start)) return "";
    return trimmed(unescape(plainText(renderMarkdown(slice(text, start, find(text, "\n", start) ?? length(text))))));
}

function isOwn(name: string): boolean {
    const text = lower(name);
    return text === "readme.md" || text === "index.md" || text === "_index.md";
}

function pathIn(mount: Mount, inner: string): string {
    const root = mount.prefix === "" ? "" : concat("/", mount.prefix);
    if (inner === "") return root === "" ? "/" : root;
    return concat(concat(root, "/"), inner);
}

// Adds what templates want to know about the place of a document.
function placed(front: Front, mount: Mount, file: string, folder: string): Front {
    const given: borrow<Table> = front.params.value;
    let table = new Table(true);
    for (let i: uint32 = 0; i < given.size(); i += 1) table.set(given.name(i), copy(given.value(i)));
    if (given.find("type") === null) table.set("type", "docs");
    table.set("mount", mount.name);
    table.set("mountPrefix", mount.urlPrefix());
    table.set("dirKey", folder);
    if (file !== "") {
        table.set("relPath", file);
        const seen = mount.view(joinPath(mount.outside, file));
        if (seen !== null) table.set("editURL", seen);
    }
    return new Front(new Shared<Table>(move(table)), front.body);
}

class Reader {
    private readonly request: borrow<Request, request>;
    constructor(request: Request) { this.request = request; }

    private add(library: mut<Library>, mount: Mount, position: uint32, root: string, file: string): void {
        const folder = file === "" ? "" : folderOf(file);
        const own = isOwn(lastName(file));
        const path = pathIn(mount, own ? folder : withoutEnding(file));
        const source = joinPath(root, file);
        const front = placed(readFront(new Source(source, readText(source), 1)), mount, file, folder);
        const section = mount.prefix === "" ? mount.name : firstName(mount.prefix);
        let page = new Page(!own ? "page" : path === "/" ? "home" : "section", path, section, root, file, front, false);
        if (page.draft && !this.request.drafts) return;
        page.mount = position;
        if (page.title === "") {
            const heading = headingOf(page.body.text);
            page.name(heading !== "" ? heading : !own ? titleOf(withoutEnding(lastName(file))) : folder === "" ? mount.name : titleOf(lastName(folder)));
        }
        library.add(move(page));
    }

    // Every folder has a page, so that every document has one above it.
    private folders(library: mut<Library>, mount: Mount, position: uint32, root: string, file: string): void {
        let folder = folderOf(file);
        while (true) {
            const path = pathIn(mount, folder);
            if (library.find(path) === null) {
                const section = mount.prefix === "" ? mount.name : firstName(mount.prefix);
                let page = new Page(path === "/" ? "home" : "section", path, section, root, "", placed(emptyFront(path), mount, "", folder), false);
                page.mount = position;
                page.name(folder === "" ? mount.name : titleOf(lastName(folder)));
                library.add(move(page));
            }
            if (folder === "") return;
            const next = folderOf(folder);
            folder = next;
        }
    }

    mount(library: mut<Library>, mount: Mount, position: uint32, root: string): void {
        const files = openFolder(root);
        if (fileCount(files) === 0) throw new Error(concat("There are no documents in ", root));
        for (let i: uint32 = 0; i < fileCount(files); i += 1) if (isMarkdown(fileName(files, i))) this.add(library, mount, position, root, fileName(files, i));
        for (let i: uint32 = 0; i < fileCount(files); i += 1) {
            const file = fileName(files, i);
            this.folders(library, mount, position, root, file);
            if (isMarkdown(file)) continue;
            const owner = library.find(pathIn(mount, folderOf(file)));
            if (owner === null) continue;
            let page: mut<Page> = edit(library.pages, owner);
            append<string>(page.files, file);
        }
    }
}

// The home page repeats the first page of one mount, unless a mount stands there.
function addHome(library: mut<Library>, chosen: string): void {
    if (library.find("/") !== null) return;
    let from: uint32 | null = null;
    for (let i: uint32 = 0; i < count(library.mounts); i += 1) {
        const mount = at(library.mounts, i);
        if (lower(mount.name) === lower(chosen) || lower(mount.prefix) === lower(withoutSlashes(chosen))) from = library.find(pathIn(mount, ""));
    }
    if (chosen !== "" && from === null) throw new Error(concat("There is no mount for the home page: ", chosen));
    let page = new Page("home", "/", "", "", "", emptyFront("home"), false);
    if (from !== null) {
        const model = library.page(from);
        page = new Page("home", "/", "", model.root, model.file, new Front(copy(model.params), model.body), false);
        page.mount = model.mount;
        page.name(model.title);
    }
    page.name(library.title);
    library.add(move(page));
}

export function readDocuments(library: mut<Library>, request: Request, settings: Table): void {
    const title = textIn(settings, "siteName");
    if (title !== "") library.title = title;
    const mounts = settings.get("mounts");
    if (!is<Shared<Items>>(mounts)) throw new Error(concat(documentsFile, ": mounts has to be a list"));
    const reader = new Reader(request);
    for (let i: uint32 = 0; i < count(mounts.value.values); i += 1) {
        const entry = at(mounts.value.values, i);
        if (!is<Shared<Table>>(entry)) throw new Error(concat(documentsFile, ": every mount has to be a table"));
        const mount = mountFrom(entry.value, documentsFile);
        reader.mount(library, mount, i, joinPath(request.source, mount.folder));
        append<Mount>(library.mounts, move(mount));
    }
    addHome(library, textIn(settings, "homeMount"));
    for (let id: uint32 = 0; id < library.size(); id += 1) {
        const path = library.page(id).path;
        const address = path === "/" ? "" : concat(slice(path, 1, length(path)), "/");
        let place: mut<Page> = edit(library.pages, id);
        place.address = address;
    }
}

function navigationItem(title: string, url: string, section: boolean, children: owned<Value>): Value {
    let table = new Table(false);
    table.set("Title", title);
    table.set("Url", url);
    table.set("IsSection", section);
    table.set("Children", move(children));
    return tableOf(move(table));
}

// Where an entry of the navigation leads. Null if there is no such document.
function navigationAddress(library: Library, mount: Mount, folder: string, target: string): string | null {
    if (isOutside(target) || startsAt(target, "#", 0)) return target;
    const end = pathEnd(target);
    const path = slice(target, 0, end);
    const rest = slice(target, end, length(target));
    const file = follow(startsAt(path, "/", 0) ? "" : folder, path);
    if (file !== null && !isMarkdown(file)) return target;
    const id = file === null ? null : findDocument(library, mount, file);
    if (id !== null) return concat(siteAddress(library, library.page(id).address), rest);
    const outer = follow(joinPath(mount.outside, folder), path);
    const seen = outer === null || mount.outside === "" ? null : mount.view(outer);
    return seen === null ? null : concat(seen, rest);
}

// Reads the links below `## Table of Contents`. A heading below it starts a group.
function contentsNavigation(library: Library, mount: Mount, folder: string, text: string): Value {
    const lines = splitLines(text);
    let groups = createList<Value>();
    let single = createList<Value>();
    let group = createList<Value>();
    let title = "";
    let inside = false;
    for (let i: uint32 = 0; i <= count(lines); i += 1) {
        const line = i === count(lines) ? "## " : trimmed(at(lines, i));
        if (!inside) {
            inside = lower(line) === "## table of contents";
            continue;
        }
        const ends = startsAt(line, "## ", 0) || line === "##";
        if (ends || startsAt(line, "### ", 0)) {
            if (title !== "") append<Value>(groups, navigationItem(title, "", true, itemsOf(move(group))));
            group = createList<Value>();
            if (ends) break;
            title = trimmed(slice(line, 4, length(line)));
            continue;
        }
        const open = find(line, "[", 0);
        const middle = find(line, "](", 0);
        if (open === null || middle === null || middle <= open) continue;
        const close = find(line, ")", middle);
        if (close === null) continue;
        const url = navigationAddress(library, mount, folder, trimmed(slice(line, middle + 2, close)));
        if (url === null) continue;
        const item = navigationItem(trimmed(slice(line, open + 1, middle)), url, false, itemsOf(createList<Value>()));
        if (title === "") append<Value>(single, move(item));
        else append<Value>(group, move(item));
    }
    for (let i: uint32 = 0; i < count(single); i += 1) append<Value>(groups, copy(at(single, i)));
    return itemsOf(move(groups));
}

function listNavigation(library: Library, mount: Mount, folder: string, value: Value): Value {
    let items = createList<Value>();
    if (is<Shared<Table>>(value)) return listNavigation(library, mount, folder, value.value.get("items"));
    if (!is<Shared<Items>>(value)) return itemsOf(move(items));
    for (let i: uint32 = 0; i < count(value.value.values); i += 1) {
        const entry = at(value.value.values, i);
        if (!is<Shared<Table>>(entry)) continue;
        const children = listNavigation(library, mount, folder, entry.value.get("children"));
        const section = is<Shared<Items>>(children) && count(children.value.values) !== 0;
        const path = textIn(entry.value, "path");
        const url = path === "" ? textIn(entry.value, "url") : navigationAddress(library, mount, folder, path);
        if (url !== null) append<Value>(items, navigationItem(textIn(entry.value, "title"), url, section, move(children)));
    }
    return itemsOf(move(items));
}

export function readNavigation(library: mut<Library>, source: string): void {
    for (let i: uint32 = 0; i < count(library.mounts); i += 1) {
        const mount = at(library.mounts, i);
        const path = joinPath(joinPath(source, mount.folder), mount.navigation);
        const folder = folderOf(mount.navigation);
        if (!isFile(path)) continue;
        let nav = endsWith(lower(path), ".json") ? listNavigation(library, mount, folder, folded(readData(path, "json")))
            : contentsNavigation(library, mount, folder, readText(path));
        let place: mut<Mount> = edit(library.mounts, i);
        place.nav = move(nav);
    }
}
