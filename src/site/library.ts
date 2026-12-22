import { append, at, count, createList, edit, type List } from "../native/list.js";
import { createIndex, type Index, insert, lookup } from "../native/index.js";
import { collate, compareText, concat, lower } from "../native/text.js";
import { sortedPositions } from "../order.js";
import { folderOf } from "../paths.js";
import type { Value } from "../template/value.js";
import type { Config } from "./config.js";
import { comesBefore, type Page } from "./page.js";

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

    urlPrefix(): string { return this.prefix === "" ? "/" : concat(concat("/", this.prefix), "/"); }

    // Where a file of the repository can be seen.
    view(path: string): string | null {
        return this.repository === "" ? null : concat(concat(this.repository, "/"), path);
    }
}

// Every page of the site and what connects them.
export class Library {
    readonly config: Config;
    readonly data: Value;
    readonly strict: boolean;       // a link to a missing document is a mistake
    readonly documents: boolean;    // made from mounted folders of documents
    title: string;
    pages: List<Page>;
    order: List<uint32>;            // all pages in the default order
    menus: List<MenuEntry>;
    mounts: List<Mount>;
    private paths: Index;

    constructor(config: owned<Config>, data: owned<Value>, documents: boolean, strict: boolean) {
        this.title = config.title;
        this.config = move(config);
        this.data = move(data);
        this.documents = documents;
        this.strict = strict;
        this.pages = createList<Page>();
        this.order = createList<uint32>();
        this.menus = createList<MenuEntry>();
        this.mounts = createList<Mount>();
        this.paths = createIndex();
    }

    size(): uint32 { return count(this.pages); }
    page(id: uint32): borrow<Page, this> { return at(this.pages, id); }
    find(path: string): uint32 | null { return lookup(this.paths, lower(path)); }

    add(this: mut<Library>, page: owned<Page>): uint32 {
        const id = count(this.pages);
        if (!insert(this.paths, lower(page.path), id)) {
            const other = at(this.pages, this.find(page.path) ?? 0).file;
            page.body.fail(0, concat(concat("This page stands in the same place as ", other === "" ? "the home page" : other), ""));
        }
        append<Page>(this.pages, move(page));
        return id;
    }

    private bump(this: mut<Library>, owner: uint32, id: uint32): void {
        const date = at(this.pages, id).date;
        const changed = at(this.pages, id).changed;
        const published = at(this.pages, id).published;
        let page: mut<Page> = edit(this.pages, owner);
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
            if (id !== null && at(this.pages, id).node()) return id;
            if (folder === "") return null;
            const next = folderOf(folder);
            folder = next;
        }
    }

    // Folders come first in documents, by name, and then the pages by title.
    private earlier(first: Page, second: Page): boolean {
        if (!this.documents) return comesBefore(first, second);
        if (first.node() !== second.node()) return first.node();
        if (first.node()) return compareText(first.path, second.path) < 0;
        const titles = collate(first.title, second.title);
        return titles !== 0 ? titles < 0 : compareText(first.path, second.path) < 0;
    }

    // Connects the pages. A page without a date has the newest one below it.
    arrange(this: mut<Library>): void {
        const size = count(this.pages);
        for (let id: uint32 = 0; id < size; id += 1) {
            const parent = this.parentOf(at(this.pages, id).path);
            let page: mut<Page> = edit(this.pages, id);
            page.parent = parent;
        }
        for (let id: uint32 = 0; id < size; id += 1) {
            for (let i: uint32 = 0; i < count(at(this.pages, id).terms); i += 1) {
                const term: uint32 = at(at(this.pages, id).terms, i);
                this.bump(term, id);
            }
        }
        const paths = sortedPositions(size, (first: uint32, second: uint32): boolean =>
            compareText(at(this.pages, first).path, at(this.pages, second).path) < 0);
        for (let i = size; i > 0; i -= 1) {
            const id = at(paths, i - 1);
            const parent = at(this.pages, id).parent;
            if (parent !== null) this.bump(parent, id);
        }
        const order = sortedPositions(size, (first: uint32, second: uint32): boolean =>
            this.earlier(at(this.pages, first), at(this.pages, second)));
        for (let i: uint32 = 0; i < size; i += 1) {
            const id = at(order, i);
            append<uint32>(this.order, id);
            const parent = at(this.pages, id).parent;
            if (parent !== null && at(this.pages, parent).kind !== "term") {
                let owner: mut<Page> = edit(this.pages, parent);
                append<uint32>(owner.children, id);
            }
            for (let j: uint32 = 0; j < count(at(this.pages, id).terms); j += 1) {
                const term: uint32 = at(at(this.pages, id).terms, j);
                let owner: mut<Page> = edit(this.pages, term);
                append<uint32>(owner.children, id);
            }
        }
    }
}
