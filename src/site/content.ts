import { textIn, textsIn, timeIn } from "../data/read.js";
import { pathName } from "../functions/address.js";
import { createIndex, type Index, insert, lookup } from "../native/index.js";
import { append, at, count, edit } from "../native/list.js";
import { fileCount, fileName, type Folder, openFolder, readText } from "../native/files.js";
import { builder, codeAt, concat, find, finish, integerText, length, lower, put, slice, startsAt } from "../native/text.js";
import { endsWith, firstName, folderOf, isMarkdown, joinPath, lastName, withoutEnding } from "../paths.js";
import { replaceText, titleCase } from "../functions/text.js";
import { Source } from "../source.js";
import { show } from "../template/show.js";
import { Moment } from "../time.js";
import type { Request } from "./config.js";
import type { Library } from "./library.js";
import { emptyFront, Page, readFront } from "./page.js";

// A name in the tree of pages: lower case, with a hyphen for a blank.
function pageKey(path: string): string {
    const key = lower(replaceText(path, " ", "-", -1));
    return concat("/", key);
}

// The plural of an English word, as Hugo names sections without a title.
function plural(word: string): string {
    const text = lower(word);
    if (endsWith(text, "s") || word === "") return word;
    const before = length(text) < 2 ? "" : slice(text, length(text) - 2, length(text) - 1);
    if (endsWith(text, "y") && find("aeiou", before, 0) === null) return concat(slice(word, 0, length(word) - 1), "ies");
    if (endsWith(text, "x") || endsWith(text, "ch") || endsWith(text, "sh") || endsWith(text, "z")) return concat(word, "es");
    return concat(word, "s");
}

function sectionTitle(folder: string): string { return titleCase(plural(lastName(folder))); }

// The nearest folder at or above a path that belongs to one page.
function bundleOf(bundles: Index, path: string): string | null {
    let folder = folderOf(path);
    while (folder !== "") {
        if (lookup(bundles, folder) !== null) return folder;
        const next = folderOf(folder);
        folder = next;
    }
    return null;
}

function padded(value: int64): string {
    const digits = integerText(value);
    return length(digits) < 2 ? concat("0", digits) : digits;
}

// One part of a pattern such as `/:year/:month/:slug/`.
function patternPart(name: string, page: Page, plain: string): string {
    const date = page.date.date();
    const slug = page.slug === "" ? pathName(page.title === "" ? plain : page.title) : pathName(page.slug);
    if (name === "year") return integerText(date.year);
    if (name === "month") return padded(date.month);
    if (name === "monthname") return page.date.format("January");
    if (name === "day") return padded(date.day);
    if (name === "yearday") return integerText(page.date.dayOfYear());
    if (name === "slug") return slug;
    if (name === "title") return pathName(page.title);
    if (name === "section") return page.section;
    if (name === "sections") return slice(folderOf(page.path), 1, length(folderOf(page.path)));
    if (name === "filename" || name === "contentbasename") return plain;
    if (name === "slugorfilename" || name === "slugorcontentbasename") return page.slug === "" ? plain : slug;
    page.body.fail(0, concat("The address pattern has an unknown part: ", name));
}

function patternAddress(pattern: string, page: Page, plain: string): string {
    let output = builder();
    let i: uint32 = 0;
    while (i < length(pattern)) {
        const code = codeAt(pattern, i);
        if (code !== 58) {
            put(output, slice(pattern, i, i + 1));
            i += 1;
            continue;
        }
        let end = i + 1;
        while (codeAt(pattern, end) >= 97 && codeAt(pattern, end) <= 122) end += 1;
        put(output, patternPart(slice(pattern, i + 1, end), page, plain));
        i = end;
    }
    return finish(output);
}

function withoutSlash(path: string): string { return startsAt(path, "/", 0) ? slice(path, 1, length(path)) : path; }

function addressOf(page: Page, library: Library): string {
    const url = textIn(page.params.value, "url");
    if (url !== "") return withoutSlash(url);
    if (page.path === "/") return "";
    if (page.kind !== "page") return concat(withoutSlash(page.path), "/");
    const plain = lastName(page.path);
    const pattern = show(library.config.setting(concat("permalinks.page.", page.section)));
    const older = show(library.config.setting(concat("permalinks.", page.section)));
    if (pattern !== "" || (older !== "" && !startsAt(older, "map[", 0))) {
        const address = withoutSlash(patternAddress(pattern !== "" ? pattern : older, page, plain));
        return endsWith(address, "/") || find(lastName(address), ".", 0) !== null ? address : concat(address, "/");
    }
    if (page.slug === "") return concat(withoutSlash(page.path), "/");
    return concat(withoutSlash(joinPath(concat(folderOf(page.path), "/"), pathName(page.slug))), "/");
}

class Reader {
    private readonly root: string;
    private readonly request: borrow<Request, request>;
    private readonly now: Moment;
    private bundles: Index;

    constructor(root: string, request: Request) {
        this.root = root;
        this.request = request;
        this.now = new Moment(request.now, 0, 0);
        this.bundles = createIndex();
    }

    // Whether a file is the page that owns a folder.
    private owns(folder: string, file: uint32): boolean {
        const owner = lookup(this.bundles, folder);
        return owner !== null && owner === file;
    }

    private hidden(page: Page): boolean {
        if (page.draft && !this.request.drafts) return true;
        if (this.now.before(page.published) && !this.request.future) return true;
        const end = timeIn(page.params.value, "expiryDate");
        return !end.zero() && end.before(this.now);
    }

    private page(name: string): Page {
        const folder = folderOf(name);
        const base = lower(withoutEnding(lastName(name)));
        const path = joinPath(this.root, name);
        const front = readFront(new Source(path, readText(path), 1));
        const leaf = base === "index" && folder !== "";
        const above = leaf ? folderOf(folder) : folder;
        const section = above === "" ? "" : slice(pageKey(firstName(above)), 1, length(pageKey(firstName(above))));
        if (base === "_index") {
            let page = new Page(folder === "" ? "home" : "section", pageKey(folder), section, this.root, name, front, false);
            if (page.title === "" && folder !== "") page.name(sectionTitle(folder));
            return move(page);
        }
        return new Page("page", pageKey(leaf ? folder : withoutEnding(name)), section, this.root, name, front, leaf);
    }

    read(this: mut<Reader>, library: mut<Library>, folder: Folder): void {
        for (let i: uint32 = 0; i < fileCount(folder); i += 1) {
            const name = fileName(folder, i);
            if (lower(lastName(name)) === "index.md" && bundleOf(this.bundles, name) === null) insert(this.bundles, folderOf(name), i);
        }
        for (let i: uint32 = 0; i < fileCount(folder); i += 1) {
            const name = fileName(folder, i);
            if (!isMarkdown(name)) continue;
            const bundle = bundleOf(this.bundles, name);
            if (bundle !== null && !this.owns(bundle, i)) continue;
            const page = this.page(name);
            if (!this.hidden(page)) library.add(move(page));
        }
    }

    // Every folder at the top is a section, with or without a page of its own.
    sections(library: mut<Library>): void {
        const size = library.size();
        for (let id: uint32 = 0; id < size; id += 1) {
            const section = library.page(id).section;
            if (section === "") continue;
            const path = concat("/", section);
            if (library.find(path) !== null) continue;
            let page = new Page("section", path, section, "", "", emptyFront(section), false);
            const file = library.page(id).file;
            page.name(sectionTitle(firstName(file)));
            library.add(move(page));
        }
        if (library.find("/") === null) library.add(new Page("home", "/", "", "", "", emptyFront("home"), false));
        const home = library.find("/") ?? 0;
        if (library.page(home).title === "") {
            const title = library.title;
            let page: mut<Page> = edit(library.pages, home);
            page.name(title);
        }
    }

    // Files that are not pages belong to the page of their folder.
    files(library: mut<Library>, folder: Folder): void {
        for (let i: uint32 = 0; i < fileCount(folder); i += 1) {
            const name = fileName(folder, i);
            const bundle = bundleOf(this.bundles, name);
            if (bundle !== null ? this.owns(bundle, i) : isMarkdown(name)) continue;
            let owner = library.find(pageKey(bundle ?? folderOf(name)));
            let above = folderOf(name);
            while (owner === null && bundle === null && above !== "") {
                const next = folderOf(above);
                above = next;
                owner = library.find(pageKey(above));
            }
            if (owner === null) continue;
            let page: mut<Page> = edit(library.pages, owner);
            append<string>(page.files, name);
        }
    }
}

function addTerms(library: mut<Library>, many: string): void {
    const top = library.find(concat("/", many));
    if (top === null) {
        let page = new Page("taxonomy", concat("/", many), many, "", "", emptyFront(many), false);
        page.name(titleCase(many));
        library.add(move(page));
    } else if (library.page(top).kind !== "page") {
        let page: mut<Page> = edit(library.pages, top);
        page.kind = "taxonomy";
    }
    const size = library.size();
    for (let id: uint32 = 0; id < size; id += 1) {
        const names = textsIn(library.page(id).params.value, many);
        for (let i: uint32 = 0; i < count(names); i += 1) {
            const name = at(names, i);
            const path = concat(concat(concat("/", many), "/"), pathName(name));
            let term = library.find(path);
            if (term === null) {
                let page = new Page("term", path, many, "", "", emptyFront(name), false);
                page.name(titleCase(name));
                page.term = name;
                term = library.add(move(page));
            } else if (library.page(term).term === "") {
                let page: mut<Page> = edit(library.pages, term);
                page.kind = "term";
                page.term = name;
            }
            let page: mut<Page> = edit(library.pages, id);
            append<uint32>(page.terms, term);
        }
    }
}

// Reads the content folder of a site.
export function readContent(library: mut<Library>, request: Request): void {
    const root = joinPath(request.source, library.config.content);
    const folder = openFolder(root);
    let reader = new Reader(root, request);
    reader.read(library, folder);
    reader.sections(library);
    reader.files(library, folder);
    for (let i: uint32 = 0; i < count(library.config.taxonomies); i += 1) {
        const many = at(library.config.taxonomies, i).many;
        if (library.config.makes("taxonomy")) addTerms(library, many);
    }
    for (let id: uint32 = 0; id < library.size(); id += 1) {
        const address = addressOf(library.page(id), library);
        let page: mut<Page> = edit(library.pages, id);
        page.address = address;
    }
}
