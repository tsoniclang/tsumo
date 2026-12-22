import type { Links } from "../html.js";
import { at, count } from "../native/list.js";
import { codeAt, concat, find, length, lower, slice, startsAt } from "../native/text.js";
import { basePath } from "../functions/address.js";
import { follow, folderOf, isMarkdown, lastName, withoutEnding } from "../paths.js";
import type { Library, Mount } from "./library.js";
import type { Page } from "./page.js";

// The address of a page or a file below the base of the site.
export function siteAddress(library: Library, address: string): string { return concat(basePath(library.config.base), address); }

export function isOutside(address: string): boolean {
    const text = lower(address);
    return find(text, "://", 0) !== null || startsAt(text, "//", 0) || startsAt(text, "mailto:", 0) || startsAt(text, "tel:", 0)
        || startsAt(text, "data:", 0);
}

// The position where the query or the fragment of an address starts.
export function pathEnd(address: string): uint32 {
    const query = find(address, "?", 0) ?? length(address);
    const fragment = find(address, "#", 0) ?? length(address);
    return query < fragment ? query : fragment;
}

// The page of a document in a mounted folder, by the path of its file.
export function findDocument(library: Library, mount: Mount, file: string): uint32 | null {
    const name = lower(lastName(file));
    const own = name === "readme.md" || name === "index.md" || name === "_index.md";
    const inner = own ? folderOf(file) : withoutEnding(file);
    const root = mount.prefix === "" ? "" : concat("/", mount.prefix);
    const path = inner === "" ? root : concat(concat(root, "/"), inner);
    const id = library.find(path === "" ? "/" : path);
    if (id === null || lower(library.page(id).file) !== lower(file)) return null;
    return id;
}

// Links in Markdown name files or pages. They lead to the pages made from them.
export class PageLinks implements Links {
    private readonly library: borrow<Library, library>;
    private readonly page: borrow<Page, page>;

    constructor(library: Library, page: Page) {
        this.library = library;
        this.page = page;
    }

    private fail(address: string, message: string): never {
        const position = find(this.page.body.text, address, 0) ?? 0;
        this.page.body.fail(position, concat(concat(message, ": "), address));
    }

    private document(mount: Mount, address: string, path: string, rest: string): string {
        if (codeAt(path, 0) === 47) {
            if (!startsAt(path, mount.urlPrefix(), 0) || !isMarkdown(path)) return address;
            const file = slice(path, length(mount.urlPrefix()), length(path));
            const id = findDocument(this.library, mount, file);
            if (id !== null) return concat(siteAddress(this.library, this.library.page(id).address), rest);
            if (this.library.strict) this.fail(address, "There is no document for this link");
            return address;
        }
        const file = follow(folderOf(this.page.file), path);
        if (file === null) {
            const outer = follow(concat(concat(mount.outside, "/"), folderOf(this.page.file)), path);
            const seen = outer === null ? null : mount.view(outer);
            if (seen === null && this.library.strict) this.fail(address, "This link leads out of its folder of documents");
            return seen === null ? address : concat(seen, rest);
        }
        if (!isMarkdown(file)) return address;
        const id = findDocument(this.library, mount, file);
        if (id !== null) return concat(siteAddress(this.library, this.library.page(id).address), rest);
        if (this.library.strict) this.fail(address, "There is no document for this link");
        return address;
    }

    resolve(address: string): string {
        if (address === "" || startsAt(address, "#", 0) || isOutside(address)) return address;
        const end = pathEnd(address);
        const path = slice(address, 0, end);
        const rest = slice(address, end, length(address));
        if (path === "") return address;
        const mount = this.page.mount;
        if (mount !== null) return this.document(at(this.library.mounts, mount), address, path, rest);
        const folder = this.page.leaf || this.page.node() ? this.page.path : folderOf(this.page.path);
        const plain = isMarkdown(path) ? withoutEnding(path) : path;
        const target = follow(folder, plain);
        if (target === null) return address;
        const name = lastName(target);
        const id = this.library.find(concat("/", name === "_index" || name === "index" ? folderOf(target) : target));
        if (id !== null) return concat(siteAddress(this.library, this.library.page(id).address), rest);
        const source = follow(folderOf(this.page.file), path) ?? "";
        for (let i: uint32 = 0; i < count(this.page.files); i += 1) {
            if (at(this.page.files, i) === source) return concat(siteAddress(this.library, fileAddress(this.page, source)), rest);
        }
        return address;
    }
}

// Where a file that belongs to a page is published.
export function fileAddress(page: Page, file: string): string {
    const folder = folderOf(page.file);
    const inner = folder !== "" && startsAt(file, concat(folder, "/"), 0) ? slice(file, length(folder) + 1, length(file)) : file;
    const own = page.file === "" ? slice(page.path, 1, length(page.path)) : folder;
    const name = page.file === "" && startsAt(lower(file), concat(own, "/"), 0) ? slice(file, length(own) + 1, length(file)) : inner;
    return concat(page.address, name);
}
