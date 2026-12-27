// The addresses of site pages and files and the resolution of links.
import { pathEnd } from "../../format/addresses";
import { basePath } from "../../format/links";
import { follow, folderOf, isMarkdown, lastName, withoutEnding } from "../../files/paths";
import type { Library, Mount } from "./library";
import type { Page } from "./page";

// The address of a page or a file below the base of the site.
export function siteAddress(library: Library, address: string): string {
    return basePath(library.config.base) + address;
}

export function isOutside(address: string): boolean {
    const text = address.lower();
    return text.find("://") !== null || text.startsWith("//") || text.startsWith("mailto:")
        || text.startsWith("tel:") || text.startsWith("data:");
}

// The page of a document in a mounted folder, by the path of its file.
export function findDocument(library: Library, mount: Mount, file: string): uint32 | null {
    const name = lastName(file).lower();
    const own = name === "readme.md" || name === "index.md" || name === "_index.md";
    const inner = own ? folderOf(file) : withoutEnding(file);
    const root = mount.prefix === "" ? "" : "/" + mount.prefix;
    const path = inner === "" ? root : root + "/" + inner;
    const id = library.find(path === "" ? "/" : path);
    if (id === null || library.page(id).file.lower() !== file.lower()) return null;
    return id;
}

// Links in Markdown name files or pages. They lead to the pages made from them.
export class PageLinks {
    private readonly library: borrow<Library, library>;
    private readonly page: borrow<Page, page>;

    constructor(library: Library, page: Page) {
        this.library = library;
        this.page = page;
    }

    documents(): boolean { return this.library.documents; }

    private fail(address: string, message: string): never {
        const position = this.page.body.text.find(address) ?? this.page.body.text.start;
        this.page.body.fail(position, message + ": " + address);
    }

    private document(mount: Mount, address: string, path: string, rest: string): string {
        if (path.startsWith("/")) {
            const afterPrefix = path.start.after(mount.urlPrefix());
            if (afterPrefix === null || !isMarkdown(path)) return address;
            const file = path.slice(afterPrefix);
            const id = findDocument(this.library, mount, file);
            if (id !== null) {
                return siteAddress(this.library, this.library.page(id).address) + rest;
            }
            if (this.library.strict) this.fail(address, "There is no document for this link");
            return address;
        }
        const file = follow(folderOf(this.page.file), path);
        if (file === null) {
            const outer = follow(mount.outside + "/" + folderOf(this.page.file), path);
            const seen = outer === null ? null : mount.view(outer);
            if (seen === null && this.library.strict) {
                this.fail(address, "This link leads out of its folder of documents");
            }
            return seen === null ? address : seen + rest;
        }
        if (!isMarkdown(file)) return address;
        const id = findDocument(this.library, mount, file);
        if (id !== null) {
            return siteAddress(this.library, this.library.page(id).address) + rest;
        }
        if (this.library.strict) this.fail(address, "There is no document for this link");
        return address;
    }

    resolve(address: string): string {
        if (address === "" || address.startsWith("#") || isOutside(address)) return address;
        const end = pathEnd(address);
        const path = address.slice(address.start, end);
        const rest = address.slice(end);
        if (path === "") return address;
        const mount = this.page.mount;
        if (mount !== null) {
            return this.document(this.library.mounts[mount], address, path, rest);
        }
        const folder = this.page.leaf || this.page.node() ? this.page.path : folderOf(this.page.path);
        const plain = isMarkdown(path) ? withoutEnding(path) : path;
        const target = follow(folder, plain);
        if (target === null) return address;
        const name = lastName(target);
        const index = name === "_index" || name === "index" ? folderOf(target) : target;
        const id = this.library.find("/" + index);
        if (id !== null) {
            return siteAddress(this.library, this.library.page(id).address) + rest;
        }
        const source = follow(folderOf(this.page.file), path) ?? "";
        for (let i: uint32 = 0; i < this.page.files.count; i += 1) {
            if (this.page.files[i] === source) {
                return siteAddress(this.library, fileAddress(this.page, source)) + rest;
            }
        }
        return address;
    }
}

// Where a file that belongs to a page is published.
export function fileAddress(page: Page, file: string): string {
    const folder = folderOf(page.file);
    const inFolder = folder === "" ? null : file.start.after(folder + "/");
    const inner = inFolder === null ? file : file.slice(inFolder);
    const own = page.file === ""
        ? page.path.slice(page.path.start.next() ?? page.path.end)
        : folder;
    let name = inner;
    if (page.file === "" && file.lower().startsWith(own + "/")) {
        let after = file.start;
        let remaining: uint32 = own.characterCount + 1;
        while (remaining > 0) {
            const next = after.next();
            if (next === null) break;
            after = next;
            remaining -= 1;
        }
        name = file.slice(after);
    }
    return page.address + name;
}
