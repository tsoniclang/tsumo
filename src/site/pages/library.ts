// Pages, menus, mounts and the links between them.
import { compareNames, sortedPositions } from "../../text/order";
import { folderOf } from "../../files/paths";
import type { Value } from "../../values/value";
import type { Config } from "./config";
import { comesBefore, type Page } from "./page";

export class MenuEntry implements Copyable {
    readonly menu: string;
    readonly name: string;
    readonly title: string;
    readonly url: string;
    readonly identifier: string;
    readonly parent: string;
    readonly pre: string;
    readonly post: string;
    readonly weight: int64;
    readonly page: uint32 | null;
    readonly params: Value;

    constructor(menu: string, name: string, title: string, url: string, identifier: string, parent: string,
        pre: string, post: string, weight: int64, page: uint32 | null, params: owned<Value>) {
        this.menu = menu;
        this.name = name;
        this.title = title;
        this.url = url;
        this.identifier = identifier;
        this.parent = parent;
        this.pre = pre;
        this.post = post;
        this.weight = weight;
        this.page = page;
        this.params = move(params);
    }

    key(): string { return this.identifier === "" ? this.name : this.identifier; }
}

// A folder of documents and the address where its pages stand.
export class Mount {
    readonly name: string;
    readonly folder: string;
    readonly prefix: string;        // without slashes at its ends
    readonly repository: string;    // where the files can be seen, without the path of one; may be empty
    readonly outside: string;       // the path of the folder in its repository
    readonly navigation: string;
    nav: Value;

    constructor(name: string, folder: string, prefix: string, repository: string, outside: string, navigation: string) {
        this.name = name;
        this.folder = folder;
        this.prefix = prefix;
        this.repository = repository;
        this.outside = outside;
        this.navigation = navigation;
        this.nav = null;
    }

    urlPrefix(): string { return this.prefix === "" ? "/" : "/" + this.prefix + "/"; }

    // Where a file of the repository can be seen.
    view(path: string): string | null {
        return this.repository === "" ? null : this.repository + "/" + path;
    }
}

// Every page of the site and what connects them.
export class Library {
    readonly config: Config;
    readonly data: Value;
    readonly strict: boolean;       // a link to a missing document is a mistake
    readonly documents: boolean;    // made from mounted folders of documents
    title: string;
    pages: Page[];
    order: uint32[];                // all pages in the default order
    menus: MenuEntry[];
    mounts: Mount[];
    private paths: Map<string, uint32>;

    constructor(config: owned<Config>, data: owned<Value>, documents: boolean, strict: boolean) {
        this.title = config.title;
        this.config = move(config);
        this.data = move(data);
        this.documents = documents;
        this.strict = strict;
        this.pages = [];
        this.order = [];
        this.menus = [];
        this.mounts = [];
        this.paths = new Map<string, uint32>();
    }

    size(): uint32 { return this.pages.count; }
    page(id: uint32): borrow<Page, this> { return this.pages[id]; }
    find(path: string): uint32 | null { return this.paths.get(path.lower()); }

    add(this: mut<Library>, page: owned<Page>): uint32 {
        const id = this.pages.count;
        const key = page.path.lower();
        const existing = this.paths.get(key);
        if (existing !== null) {
            const other = this.pages[existing].file;
            page.body.fail(page.body.text.start,
                `This page stands in the same place as ${other === "" ? "the home page" : other}`);
        }
        this.paths.set(key, id);
        this.pages.add(move(page));
        return id;
    }

    private bump(this: mut<Library>, owner: uint32, id: uint32): void {
        const date = this.pages[id].date;
        const changed = this.pages[id].changed;
        const published = this.pages[id].published;
        let page: mut<Page> = this.pages[owner];
        if (page.dated) return;
        if (page.date.before(date)) page.date = date;
        if (page.changed.before(changed)) page.changed = changed;
        if (page.published.before(published)) page.published = published;
    }

    private parentOf(path: string): uint32 | null {
        if (path === "/") return null;
        let folder = folderOf(path);
        while (true) {
            const id = this.find(folder === "" ? "/" : folder);
            if (id !== null && this.pages[id].node()) return id;
            if (folder === "") return null;
            const next = folderOf(folder);
            folder = next;
        }
    }

    // Folders come first in documents, by name, and then the pages by title.
    private earlier(first: Page, second: Page): boolean {
        if (!this.documents) return comesBefore(first, second);
        if (first.node() !== second.node()) return first.node();
        if (first.node()) return first.path.compare(second.path) < 0;
        const titles = compareNames(first.title, second.title);
        return titles !== 0 ? titles < 0 : first.path.compare(second.path) < 0;
    }

    // Connects the pages. A page without a date has the newest one below it.
    arrange(this: mut<Library>): void {
        const size = this.pages.count;
        for (let id: uint32 = 0; id < size; id += 1) {
            const path = this.pages[id].path;
            const parent = this.parentOf(path);
            this.pages[id].parent = parent;
        }
        for (let id: uint32 = 0; id < size; id += 1) {
            for (let i: uint32 = 0; i < this.pages[id].terms.count; i += 1) {
                const term: uint32 = this.pages[id].terms[i];
                this.bump(term, id);
            }
        }
        const paths = sortedPositions(size, (first: uint32, second: uint32): boolean =>
            this.pages[first].path.compare(this.pages[second].path) < 0);
        for (let i = size; i > 0; i -= 1) {
            const id = paths[i - 1];
            const parent = this.pages[id].parent;
            if (parent !== null) this.bump(parent, id);
        }
        const order = sortedPositions(size, (first: uint32, second: uint32): boolean =>
            this.earlier(this.pages[first], this.pages[second]));
        for (let i: uint32 = 0; i < size; i += 1) {
            const id = order[i];
            this.order.add(id);
            const parent = this.pages[id].parent;
            if (parent !== null && this.pages[parent].kind !== "term") {
                this.pages[parent].children.add(id);
            }
            for (let j: uint32 = 0; j < this.pages[id].terms.count; j += 1) {
                const term: uint32 = this.pages[id].terms[j];
                this.pages[term].children.add(id);
            }
        }
    }
}
