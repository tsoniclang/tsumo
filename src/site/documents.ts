// Reads sites made from mounted folders of documents and their navigation.
import { pathEnd } from "../format/addresses";
import { folded, readData, textIn } from "../data/read";
import { firstUpper, replaceText } from "../functions/text";
import { skipWhite } from "../text/characters";
import { splitLines } from "../markdown/lines";
import { unescape } from "../markdown/html/scan";
import { renderMarkdown } from "../markdown/writer";
import { filesBelow, isFile, readText } from "../files/files";
import {
    endsWith,
    firstName,
    folderOf,
    follow,
    isMarkdown,
    joinPath,
    lastName,
    split,
    withoutEnding
} from "../files/paths";
import { plainText, trimmed } from "../text/plain";
import { Source } from "../text/source";
import { type Items, itemsOf, Table, tableOf, type Value } from "../values/value";
import type { Request } from "./pages/config";
import { type Library, Mount } from "./pages/library";
import { findDocument, isOutside, siteAddress } from "./pages/links";
import { emptyFront, Front, Page, readFront } from "./pages/page";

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
    if (folder === "") throw new Error(source + ": every mount needs a source");
    const plain = endsWith(site, "/")
        ? site.slice(site.start, site.end.previous() ?? site.end)
        : site;
    const view = plain === "" ? "" : plain + "/blob/" + (branch === "" ? "main" : branch);
    const fullName = name === "" ? "/" + prefix : name;
    return new Mount(fullName, folder, prefix, view, withoutSlashes(textIn(settings, "repoPath")),
        start === "" ? "README.md" : start);
}

// `get-started` becomes `Get Started`.
function titleOf(name: string): string {
    const words = split(name.replaceAll(/_/, "-").replaceAll(/\./, "-"), "-");
    let parts: string[] = [];
    let first = true;
    for (let i: uint32 = 0; i < words.count; i += 1) {
        const word = trimmed(words[i]);
        if (word === "") continue;
        if (!first) parts.add(" ");
        parts.add(firstUpper(word));
        first = false;
    }
    return parts.join("");
}

// The heading in the first line of a document that has text.
function headingOf(text: string): string {
    const start = skipWhite(text.start);
    if (start.after("# ") === null) return "";
    const lineEnd = text.find("\n", start) ?? text.end;
    return trimmed(unescape(plainText(renderMarkdown(text.slice(start, lineEnd)))));
}

function isOwn(name: string): boolean {
    const text = name.lower();
    return text === "readme.md" || text === "index.md" || text === "_index.md";
}

function pathIn(mount: Mount, inner: string): string {
    const root = mount.prefix === "" ? "" : "/" + mount.prefix;
    if (inner === "") return root === "" ? "/" : root;
    return root + "/" + inner;
}

// Adds what templates want to know about the place of a document.
function placed(front: Front, mount: Mount, file: string, folder: string): Front {
    const given: borrow<Table> = front.params.value;
    let table = new Table(true);
    for (const name of given.names()) table.set(name, copy(given.value(name)));
    if (!given.has("type")) table.set("type", "docs");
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
        const kind = !own ? "page" : path === "/" ? "home" : "section";
        let page = new Page(kind, path, section, root, file, front, false);
        if (page.draft && !this.request.drafts) return;
        page.mount = position;
        if (page.title === "") {
            const heading = headingOf(page.body.text);
            const fallback = !own ? titleOf(withoutEnding(lastName(file)))
                : folder === "" ? mount.name : titleOf(lastName(folder));
            page.name(heading !== "" ? heading : fallback);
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
                const kind = path === "/" ? "home" : "section";
                let page = new Page(kind, path, section, root, "",
                    placed(emptyFront(path), mount, "", folder), false);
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
        const files = filesBelow(root);
        if (files.count === 0) throw new Error("There are no documents in " + root);
        for (let i: uint32 = 0; i < files.count; i += 1) {
            if (isMarkdown(files[i])) this.add(library, mount, position, root, files[i]);
        }
        for (let i: uint32 = 0; i < files.count; i += 1) {
            const file = files[i];
            this.folders(library, mount, position, root, file);
            if (isMarkdown(file)) continue;
            const owner = library.find(pathIn(mount, folderOf(file)));
            if (owner === null) continue;
            let page: mut<Page> = library.pages[owner];
            page.files.add(file);
        }
    }
}

// The home page repeats the first page of one mount, unless a mount stands there.
function addHome(library: mut<Library>, chosen: string): void {
    if (library.find("/") !== null) return;
    let from: uint32 | null = null;
    for (let i: uint32 = 0; i < library.mounts.count; i += 1) {
        const mount: borrow<Mount> = library.mounts[i];
        const matches = mount.name.lower() === chosen.lower()
            || mount.prefix.lower() === withoutSlashes(chosen).lower();
        if (matches) from = library.find(pathIn(mount, ""));
    }
    if (chosen !== "" && from === null) {
        throw new Error("There is no mount for the home page: " + chosen);
    }
    let page = new Page("home", "/", "", "", "", emptyFront("home"), false);
    if (from !== null) {
        const model = library.page(from);
        page = new Page("home", "/", "", model.root, model.file,
            new Front(copy(model.params), model.body), false);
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
    if (!is<Shared<Items>>(mounts)) {
        throw new Error(documentsFile + ": mounts has to be a list");
    }
    const reader = new Reader(request);
    for (let i: uint32 = 0; i < mounts.value.values.count; i += 1) {
        const entry = copy(mounts.value.values[i]);
        if (!is<Shared<Table>>(entry)) {
            throw new Error(documentsFile + ": every mount has to be a table");
        }
        const mount = mountFrom(entry.value, documentsFile);
        reader.mount(library, mount, i, joinPath(request.source, mount.folder));
        library.mounts.add(move(mount));
    }
    addHome(library, textIn(settings, "homeMount"));
    for (let id: uint32 = 0; id < library.size(); id += 1) {
        const path = library.page(id).path;
        const address = path === "/" ? "" : path.slice(path.start.next() ?? path.end) + "/";
        let place: mut<Page> = library.pages[id];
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
    if (isOutside(target) || target.startsWith("#")) return target;
    const end = pathEnd(target);
    const path = target.slice(target.start, end);
    const rest = target.slice(end);
    const file = follow(path.startsWith("/") ? "" : folder, path);
    if (file !== null && !isMarkdown(file)) return target;
    const id = file === null ? null : findDocument(library, mount, file);
    if (id !== null) return siteAddress(library, library.page(id).address) + rest;
    const outer = follow(joinPath(mount.outside, folder), path);
    const seen = outer === null || mount.outside === "" ? null : mount.view(outer);
    return seen === null ? null : seen + rest;
}

// Reads the links below `## Table of Contents`. A heading below it starts a group.
function contentsNavigation(library: Library, mount: Mount, folder: string, text: string): Value {
    const lines = splitLines(text);
    let groups: Value[] = [];
    let single: Value[] = [];
    let group: Value[] = [];
    let title = "";
    let inside = false;
    for (let i: uint32 = 0; i <= lines.count; i += 1) {
        const line = i === lines.count ? "## " : trimmed(lines[i]);
        if (!inside) {
            inside = line.lower() === "## table of contents";
            continue;
        }
        const ends = line.startsWith("## ") || line === "##";
        if (ends || line.startsWith("### ")) {
            if (title !== "") groups.add(navigationItem(title, "", true, itemsOf(move(group))));
            group = [];
            if (ends) break;
            const titleStart = line.start.after("### ") ?? line.end;
            title = trimmed(line.slice(titleStart));
            continue;
        }
        const open = line.find("[");
        const middle = line.find("](");
        if (open === null || middle === null || middle < open || middle === open) continue;
        const close = line.find(")", middle);
        if (close === null) continue;
        const urlStart = middle.after("](") ?? line.end;
        const url = navigationAddress(library, mount, folder, trimmed(line.slice(urlStart, close)));
        if (url === null) continue;
        const nameStart = open.after("[") ?? line.end;
        const item = navigationItem(trimmed(line.slice(nameStart, middle)), url, false, itemsOf([]));
        if (title === "") single.add(move(item));
        else group.add(move(item));
    }
    for (let i: uint32 = 0; i < single.count; i += 1) {
        groups.add(copy(single[i]));
    }
    return itemsOf(move(groups));
}

function listNavigation(library: Library, mount: Mount, folder: string, value: Value): Value {
    let items: Value[] = [];
    if (is<Shared<Table>>(value)) {
        return listNavigation(library, mount, folder, value.value.get("items"));
    }
    if (!is<Shared<Items>>(value)) return itemsOf(move(items));
    for (let i: uint32 = 0; i < value.value.values.count; i += 1) {
        const entry = copy(value.value.values[i]);
        if (!is<Shared<Table>>(entry)) continue;
        const children = listNavigation(library, mount, folder, entry.value.get("children"));
        const section = is<Shared<Items>>(children) && children.value.values.count !== 0;
        const path = textIn(entry.value, "path");
        const url = path === "" ? textIn(entry.value, "url")
            : navigationAddress(library, mount, folder, path);
        if (url !== null) {
            const title = textIn(entry.value, "title");
            items.add(navigationItem(title, url, section, move(children)));
        }
    }
    return itemsOf(move(items));
}

export function readNavigation(library: mut<Library>, source: string): void {
    for (let i: uint32 = 0; i < library.mounts.count; i += 1) {
        const mount: borrow<Mount> = library.mounts[i];
        const path = joinPath(joinPath(source, mount.folder), mount.navigation);
        const folder = folderOf(mount.navigation);
        if (!isFile(path)) continue;
        let nav = endsWith(path.lower(), ".json")
            ? listNavigation(library, mount, folder, folded(readData(path, "json")))
            : contentsNavigation(library, mount, folder, readText(path));
        let place: mut<Mount> = library.mounts[i];
        place.nav = move(nav);
    }
}
