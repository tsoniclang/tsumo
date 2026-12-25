// Reads the content folder and builds the pages of a site.
import { textIn, textsIn, timeIn } from "../data/read";
import { pathName } from "../format/links";
import { replaceText, titleCase } from "../functions/text";
import { filesBelow, readText } from "../files/files";
import { endsWith, firstName, folderOf, isMarkdown, joinPath, lastName, withoutEnding } from "../files/paths";
import { Source } from "../text/source";
import { show } from "../format/show";
import { Moment } from "../text/time";
import { type Request } from "./pages/config";
import { type Library } from "./pages/library";
import { emptyFront, Page, readFront } from "./pages/page";

// A name in the tree of pages: lower case, with a hyphen for a blank.
function pageKey(path: string): string {
    return "/" + replaceText(path, " ", "-", -1).lower();
}

// The plural of an English word, as Hugo names sections without a title.
function plural(word: string): string {
    const text = word.lower();
    if (endsWith(text, "s") || word === "") return word;
    const last = text.end.previous();
    const second = last === null ? null : last.previous();
    const before = last === null || second === null ? "" : text.slice(second, last);
    if (endsWith(text, "y") && "aeiou".find(before) === null) {
        return word.slice(word.start, word.end.previous() ?? word.start) + "ies";
    }
    if (endsWith(text, "x") || endsWith(text, "ch") || endsWith(text, "sh") || endsWith(text, "z")) {
        return word + "es";
    }
    return word + "s";
}

function sectionTitle(folder: string): string { return titleCase(plural(lastName(folder))); }

// The nearest folder at or above a path that belongs to one page.
function bundleOf(bundles: Map<string, uint32>, path: string): string | null {
    let folder = folderOf(path);
    while (folder !== "") {
        if (bundles.has(folder)) return folder;
        folder = folderOf(folder);
    }
    return null;
}

function padded(value: int64): string {
    const digits = `${value}`;
    return digits.characterCount < 2 ? "0" + digits : digits;
}

// One part of a pattern such as `/:year/:month/:slug/`.
function patternPart(name: string, page: Page, plain: string): string {
    const date = page.date.date();
    const slug = page.slug === "" ? pathName(page.title === "" ? plain : page.title) : pathName(page.slug);
    if (name === "year") return `${date.year}`;
    if (name === "month") return padded(date.month);
    if (name === "monthname") return page.date.format("January");
    if (name === "day") return padded(date.day);
    if (name === "yearday") return `${page.date.dayOfYear()}`;
    if (name === "slug") return slug;
    if (name === "title") return pathName(page.title);
    if (name === "section") return page.section;
    if (name === "sections") return withoutSlash(folderOf(page.path));
    if (name === "filename" || name === "contentbasename") return plain;
    if (name === "slugorfilename" || name === "slugorcontentbasename") return page.slug === "" ? plain : slug;
    page.body.fail(page.body.text.start, "The address pattern has an unknown part: " + name);
}

function patternAddress(pattern: string, page: Page, plain: string): string {
    let parts: string[] = [];
    let at: Position = pattern.start;
    while (true) {
        const code = at.code;
        if (code === null) break;
        if (code !== ":".code) {
            const next = at.next();
            if (next === null) break;
            parts.add(pattern.slice(at, next));
            at = next;
            continue;
        }
        const nameStart = at.next() ?? pattern.end;
        let end = nameStart;
        let nameCode = end.code;
        while (nameCode !== null && nameCode >= "a".code && nameCode <= "z".code) {
            const next = end.next();
            if (next === null) break;
            end = next;
            nameCode = end.code;
        }
        parts.add(patternPart(pattern.slice(nameStart, end), page, plain));
        at = end;
    }
    return parts.join("");
}

function withoutSlash(path: string): string {
    const after = path.start.after("/");
    return after === null ? path : path.slice(after);
}

function addressOf(page: Page, library: Library): string {
    const url = textIn(page.params.value, "url");
    if (url !== "") return withoutSlash(url);
    if (page.path === "/") return "";
    if (page.kind !== "page") return withoutSlash(page.path) + "/";
    const plain = lastName(page.path);
    const pattern = show(library.config.setting("permalinks.page." + page.section));
    const older = show(library.config.setting("permalinks." + page.section));
    if (pattern !== "" || (older !== "" && !older.startsWith("map["))) {
        const address = withoutSlash(patternAddress(pattern !== "" ? pattern : older, page, plain));
        return endsWith(address, "/") || lastName(address).find(".") !== null ? address : address + "/";
    }
    if (page.slug === "") return withoutSlash(page.path) + "/";
    return withoutSlash(joinPath(folderOf(page.path) + "/", pathName(page.slug))) + "/";
}

class Reader {
    private readonly root: string;
    private readonly request: borrow<Request, request>;
    private readonly now: Moment;
    private bundles: Map<string, uint32>;

    constructor(root: string, request: Request) {
        this.root = root;
        this.request = request;
        this.now = new Moment(request.now, 0, 0);
        this.bundles = new Map<string, uint32>();
    }

    // Whether a file is the page that owns a folder.
    private owns(folder: string, file: uint32): boolean {
        const owner = this.bundles.get(folder);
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
        const base = withoutEnding(lastName(name)).lower();
        const path = joinPath(this.root, name);
        const front = readFront(new Source(path, readText(path), 1));
        const leaf = base === "index" && folder !== "";
        const above = leaf ? folderOf(folder) : folder;
        const section = above === "" ? "" : withoutSlash(pageKey(firstName(above)));
        if (base === "_index") {
            let page = new Page(folder === "" ? "home" : "section", pageKey(folder), section, this.root,
                name, front, false);
            if (page.title === "" && folder !== "") page.name(sectionTitle(folder));
            return move(page);
        }
        return new Page("page", pageKey(leaf ? folder : withoutEnding(name)), section, this.root, name, front, leaf);
    }

    read(this: mut<Reader>, library: mut<Library>, folder: string[]): void {
        for (let i: uint32 = 0; i < folder.count; i += 1) {
            const name = folder[i];
            if (lastName(name).lower() === "index.md" && bundleOf(this.bundles, name) === null) {
                this.bundles.set(folderOf(name), i);
            }
        }
        for (let i: uint32 = 0; i < folder.count; i += 1) {
            const name = folder[i];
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
            const path = "/" + section;
            if (library.find(path) !== null) continue;
            let page = new Page("section", path, section, "", "", emptyFront(section), false);
            const file = library.page(id).file;
            page.name(sectionTitle(firstName(file)));
            library.add(move(page));
        }
        if (library.find("/") === null) {
            library.add(new Page("home", "/", "", "", "", emptyFront("home"), false));
        }
        const home = library.find("/") ?? 0;
        if (library.page(home).title === "") {
            const title = library.title;
            let page: mut<Page> = library.pages[home];
            page.name(title);
        }
    }

    // Files that are not pages belong to the page of their folder.
    files(this: mut<Reader>, library: mut<Library>, folder: string[]): void {
        for (let i: uint32 = 0; i < folder.count; i += 1) {
            const name = folder[i];
            const bundle = bundleOf(this.bundles, name);
            if (bundle !== null ? this.owns(bundle, i) : isMarkdown(name)) continue;
            let owner = library.find(pageKey(bundle ?? folderOf(name)));
            let above = folderOf(name);
            while (owner === null && bundle === null && above !== "") {
                above = folderOf(above);
                owner = library.find(pageKey(above));
            }
            if (owner === null) continue;
            let page: mut<Page> = library.pages[owner];
            page.files.add(name);
        }
    }
}

function addTerms(library: mut<Library>, many: string): void {
    const top = library.find("/" + many);
    if (top === null) {
        let page = new Page("taxonomy", "/" + many, many, "", "", emptyFront(many), false);
        page.name(titleCase(many));
        library.add(move(page));
    } else if (library.page(top).kind !== "page") {
        let page: mut<Page> = library.pages[top];
        page.kind = "taxonomy";
    }
    const size = library.size();
    for (let id: uint32 = 0; id < size; id += 1) {
        const names = textsIn(library.page(id).params.value, many);
        for (let i: uint32 = 0; i < names.count; i += 1) {
            const name = names[i];
            const path = "/" + many + "/" + pathName(name);
            let term = library.find(path);
            if (term === null) {
                let page = new Page("term", path, many, "", "", emptyFront(name), false);
                page.name(titleCase(name));
                page.term = name;
                term = library.add(move(page));
            } else if (library.page(term).term === "") {
                let page: mut<Page> = library.pages[term];
                page.kind = "term";
                page.term = name;
            }
            let page: mut<Page> = library.pages[id];
            page.terms.add(term);
        }
    }
}

// Reads the content folder of a site.
export function readContent(library: mut<Library>, request: Request): void {
    const root = joinPath(request.source, library.config.content);
    const folder = filesBelow(root);
    let reader = new Reader(root, request);
    reader.read(library, folder);
    reader.sections(library);
    reader.files(library, folder);
    for (let i: uint32 = 0; i < library.config.taxonomies.count; i += 1) {
        const many = library.config.taxonomies[i].many;
        if (library.config.makes("taxonomy")) addTerms(library, many);
    }
    for (let id: uint32 = 0; id < library.size(); id += 1) {
        const address = addressOf(library.page(id), library);
        let page: mut<Page> = library.pages[id];
        page.address = address;
    }
}
