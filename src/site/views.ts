// The views that templates see for pages, menus and the site.
import { pathEnd } from "../addresses";
import { Resource, Stored } from "../assets/resource";
import { textIn } from "../data/read";
import { absoluteAddress } from "../functions/address";
import { withoutParagraph } from "../functions/markup";
import { endingOf, firstName, folderOf, follow, joinPath, lastName, split, withoutEnding } from "../paths";
import { Source } from "../source";
import type { Arguments } from "../template/run";
import { show } from "../template/show";
import { storeValue } from "../template/store";
import { Html, Items, itemsOf, Safe, type Subject, Table, tableOf, type Value } from "../template/value";
import type { Library, MenuEntry } from "./library";
import { fileAddress, siteAddress } from "./links";
import type { Page } from "./page";
import { Pager } from "./pager";
import { usesShortcode } from "./shortcodes";
import type { Rendered } from "./rendered";
import { renderText } from "./texts";

// The pages of a site in their final order. Views share one.
export class Book implements Copyable {
    readonly library: Shared<Library>;
    constructor(library: owned<Shared<Library>>) { this.library = move(library); }

    page(id: uint32): borrow<Page, this> { return this.library.value.page(id); }
}

// The first stores belong to `partialCached`, the site and `hugo`. Then each page has one.
export const ownStores: uint32 = 3;

export function pageValue(book: Book, id: uint32): Value { return new Shared<Subject>(new PageView(copy(book), id)); }
export function siteValue(book: Book): Value { return new Shared<Subject>(new SiteView(copy(book))); }

function pagesOf(book: Book, ids: uint32[], wanted: (page: Page) => boolean): Value {
    let values: Value[] = [];
    for (let i: uint32 = 0; i < ids.count; i += 1) {
        if (wanted(book.page(ids[i]))) values.add(pageValue(book, ids[i]));
    }
    return itemsOf(move(values));
}

function optionalPage(book: Book, id: uint32 | null): Value { return id === null ? null : pageValue(book, id); }

function under(path: string, folder: string): boolean {
    return folder === "/" ? path !== "/" : path.startsWith(folder + "/");
}

function regular(page: Page): boolean { return page.kind === "page"; }
function listed(page: Page): boolean { return page.kind === "page" || page.kind === "section"; }
function every(page: Page): boolean { return true; }

// Finds a setting by a path such as `author.name`.
export function settingOf(table: Table, path: string): Value {
    const direct = table.get(path);
    if (direct !== null) return move(direct);
    const names = split(path, ".");
    let value = table.get(names[0]);
    for (let i: uint32 = 1; i < names.count; i += 1) {
        if (!is<Shared<Table>>(value)) return null;
        const next = value.value.get(names[i]);
        value = move(next);
    }
    return move(value);
}

function findPage(book: Book, path: string, from: string): Value {
    const library: borrow<Library> = book.library.value;
    const plain = endingOf(path) === "md" ? withoutEnding(path) : path;
    if (codeSlash(plain)) {
        const full = plain.characterCount > 1 ? "/" + (follow("", plain) ?? "") : "/";
        return optionalPage(book, library.find(full));
    }
    const near = library.find("/" + (follow(from, plain) ?? ""))
        ?? library.find("/" + (follow(folderOf(from), plain) ?? ""))
        ?? library.find("/" + (follow("", plain) ?? ""));
    return optionalPage(book, near ?? onlyNamed(library, plain));
}

// The page with a name, if no other page in the site has the same one.
function onlyNamed(library: Library, name: string): uint32 | null {
    let found: uint32 | null = null;
    for (let id: uint32 = 0; id < library.size(); id += 1) {
        if (lastName(library.page(id).path) !== name.lower()) continue;
        if (found !== null) return null;
        found = id;
    }
    return found;
}

function codeSlash(path: string): boolean { return path.startsWith("/"); }

// Names a value that has a fixed set of members.
function put(table: mut<Table>, name: string, value: owned<Value>): void { table.set(name, move(value)); }

class PageView implements Subject {
    private readonly book: Book;
    private readonly id: uint32;

    constructor(book: owned<Book>, id: uint32) {
        this.book = move(book);
        this.id = id;
    }

    label(): string { return `Page(${this.book.page(this.id).path})`; }

    private library(): borrow<Library, this> { return this.book.library.value; }

    private text(input: mut<Arguments>): Rendered {
        const texts: borrow<Rendered[]> = input.state.texts;
        if (this.id >= texts.count) input.fail("the text of this page is not ready while texts are being made");
        return copy(texts[this.id]);
    }

    // The page that a text names, as `about` or `/posts/first#part`.
    private reference(input: mut<Arguments>, absolute: boolean): Value {
        const given = input.at(0);
        const address = is<Shared<Table>>(given)
            ? textIn(given.value, "path")
            : is<Shared<Items>>(given) ? show(given.value.values[0]) : input.text(0);
        const end = pathEnd(address);
        const page = this.book.page(this.id);
        const relative = page.path.slice(page.path.start.next() ?? page.path.end);
        const target = end === address.start
            ? pageValue(this.book, this.id)
            : findPage(this.book, address.slice(address.start, end), relative);
        if (!is<Shared<Subject>>(target)) input.fail("there is no page " + address);
        const place = target.value.member(absolute ? "Permalink" : "RelPermalink", input);
        return show(place) + address.slice(end);
    }

    private render(input: mut<Arguments>): Value {
        const last = input.size() - 1;
        const options = input.at(0);
        const whole = last !== 0 && is<Shared<Table>>(options) && textIn(options.value, "display") === "block";
        const source = new Source(this.book.page(this.id).body.name, input.text(last), 1);
        const document = renderText(input.templates, this.book, this.id, source, input.state);
        return new Safe<Html>(whole ? document.html : withoutParagraph(document.html));
    }

    // The part of the page that is being written when its list of pages is divided.
    private pager(items: owned<Shared<Items>>, input: mut<Arguments>, sizeAt: uint32): Value {
        const chosen = this.library().config.setting("pagination.pagerSize");
        const usual: uint32 = is<int64>(chosen) && chosen > 0 ? uint32(chosen) : 10;
        const size = input.size() > sizeAt ? input.size32(sizeAt) : usual;
        if (size === 0) input.fail("a part needs at least one page");
        const part = input.state.divide(move(items), size);
        return new Shared<Subject>(new Pager(move(part), this.address()));
    }

    private ownPager(page: Page, input: mut<Arguments>): Value {
        const items = page.kind === "home"
            ? pagesOf(this.book, this.library().order, regular)
            : pagesOf(this.book, page.children, page.kind === "taxonomy" ? every : regular);
        if (!is<Shared<Items>>(items)) return null;
        return this.pager(copy(items), input, 0);
    }

    private address(): string { return siteAddress(this.library(), this.book.page(this.id).address); }

    // The section that a page stands in. A section stands in itself.
    private section(): uint32 {
        const page = this.book.page(this.id);
        return page.node() ? this.id : page.parent ?? this.id;
    }

    private top(): uint32 {
        let id = this.section();
        while (true) {
            const parent = this.book.page(id).parent;
            if (parent === null || this.book.page(parent).kind === "home") return id;
            id = parent;
        }
    }

    // The page a number of places away among the ones that are wanted.
    private neighbour(ids: uint32[], later: boolean): Value {
        let before: uint32 | null = null;
        let found = false;
        for (let i: uint32 = 0; i < ids.count; i += 1) {
            const id: uint32 = ids[i];
            if (!regular(this.book.page(id))) continue;
            if (found) return pageValue(this.book, id);
            if (id === this.id) {
                if (!later) return optionalPage(this.book, before);
                found = true;
            }
            before = id;
        }
        return null;
    }

    private fileTable(): Value {
        const file = this.book.page(this.id).file;
        if (file === "") return null;
        const name = lastName(file);
        const plain = withoutEnding(name);
        const folder = folderOf(file);
        const own = plain.lower() === "index" || plain.lower() === "_index";
        let table = new Table(false);
        put(table, "Path", file);
        put(table, "Dir", folder + "/");
        put(table, "LogicalName", name);
        put(table, "BaseFileName", plain);
        put(table, "TranslationBaseName", plain);
        put(table, "ContentBaseName", own ? lastName(folder) : plain);
        put(table, "Ext", endingOf(name));
        put(table, "Filename", joinPath(this.book.page(this.id).root, file));
        put(table, "Section", firstName(folder));
        return tableOf(move(table));
    }

    private resources(): Value {
        const page = this.book.page(this.id);
        let values: Value[] = [];
        for (let i: uint32 = 0; i < page.files.count; i += 1) {
            const file = page.files[i];
            const address = fileAddress(page, file);
            const after = address.start.after(page.address);
            const name = after === null ? address : address.slice(after);
            values.add(new Shared<Resource>(
                new Resource(name, address, new Stored(joinPath(page.root, file)), "")));
        }
        return itemsOf(move(values));
    }

    private data(): Value {
        const page = this.book.page(this.id);
        let table = new Table(false);
        if (page.kind === "term" || page.kind === "taxonomy") {
            const taxonomies = this.library().config.taxonomies;
            for (let i: uint32 = 0; i < taxonomies.count; i += 1) {
                const taxonomy = taxonomies[i];
                if (taxonomy.many !== page.section) continue;
                put(table, "Singular", taxonomy.one);
                put(table, "Plural", taxonomy.many);
            }
            if (page.kind === "term") put(table, "Term", page.term);
        }
        put(table, "Pages", pagesOf(this.book, page.children, listed));
        return tableOf(move(table));
    }

    private ancestors(): Value {
        let values: Value[] = [];
        let id = this.book.page(this.id).parent;
        while (id !== null) {
            values.add(pageValue(this.book, id));
            const next = this.book.page(id).parent;
            id = next;
        }
        return itemsOf(move(values));
    }

    private terms(many: string): Value {
        return pagesOf(this.book, this.book.page(this.id).terms, (page: Page): boolean => page.section === many);
    }

    private names(many: string): Value {
        const ids: borrow<uint32[]> = this.book.page(this.id).terms;
        let values: Value[] = [];
        for (let i: uint32 = 0; i < ids.count; i += 1) {
            const term = this.book.page(ids[i]);
            if (term.section === many) values.add(term.term);
        }
        return itemsOf(move(values));
    }

    private param(name: string): Value {
        const own = settingOf(this.book.page(this.id).params.value, name);
        if (own !== null) return move(own);
        return settingOf(this.library().config.params.value, name);
    }

    private fact(page: Page, name: string): Value {
        if (name === "Title") return page.title;
        if (name === "LinkTitle") return page.linkTitle;
        if (name === "Date") return page.date;
        if (name === "Lastmod") return page.changed;
        if (name === "PublishDate") return page.published;
        if (name === "Description") return page.description;
        if (name === "RelPermalink") return this.address();
        if (name === "Permalink") return absoluteAddress(this.library().config.base, this.address());
        if (name === "Kind") return page.kind;
        if (name === "Type") return page.type;
        if (name === "Section") return page.section;
        if (name === "Layout") return page.layout;
        if (name === "Slug") return page.slug;
        if (name === "Weight") return page.weight;
        if (name === "Draft") return page.draft;
        if (name === "Path") return page.path;
        if (name === "BundleType") return page.node() ? "branch" : page.leaf ? "leaf" : "";
        if (name === "IsHome") return page.kind === "home";
        if (name === "IsPage") return !page.node();
        if (name === "IsSection") return page.kind === "section";
        if (name === "IsNode" || name === "IsBranch") return page.node();
        if (name === "RawContent") return page.body.text;
        return null;
    }

    private measure(text: Rendered, name: string): Value {
        const words = int64(text.words);
        if (name === "Content") return new Safe<Html>(text.html);
        if (name === "Summary") return new Safe<Html>(text.summary);
        if (name === "Plain") return text.plain;
        if (name === "TableOfContents") return new Safe<Html>(text.contents);
        if (name === "Truncated") return text.shortened;
        if (name === "WordCount") return words;
        if (name === "ReadingTime") return (words + 212) / 213;
        if (name === "FuzzyWordCount") return words === 0 ? int64(0) : (words + 100) / 100 * 100;
        return null;
    }

    private connected(page: Page, name: string, input: mut<Arguments>): Value {
        const library = this.library();
        if (name === "Pages") return pagesOf(this.book, page.children, page.kind === "taxonomy" ? every : listed);
        if (name === "RegularPages") return pagesOf(this.book, page.children, regular);
        if (name === "Sections") {
            return pagesOf(this.book, page.children, (child: Page): boolean => child.kind === "section");
        }
        if (name === "RegularPagesRecursive") {
            if (page.kind === "term") return pagesOf(this.book, page.children, regular);
            const path = page.path;
            const node = page.node();
            return pagesOf(this.book, library.order, (other: Page): boolean => {
                return node && regular(other) && under(other.path, path);
            });
        }
        if (name === "Parent") return optionalPage(this.book, page.parent);
        if (name === "Ancestors") return this.ancestors();
        if (name === "CurrentSection") return pageValue(this.book, this.section());
        if (name === "FirstSection") return pageValue(this.book, this.top());
        if (name === "Next" || name === "NextPage") return this.neighbour(library.order, false);
        if (name === "Prev" || name === "PrevPage") return this.neighbour(library.order, true);
        const parent = page.parent;
        if (name === "NextInSection") {
            if (parent === null) return null;
            return this.neighbour(this.book.page(parent).children, false);
        }
        if (name === "PrevInSection") {
            if (parent === null) return null;
            return this.neighbour(this.book.page(parent).children, true);
        }
        if (name === "Paginator") return this.ownPager(page, input);
        if (name === "Paginate") return this.pager(input.items(0), input, 1);
        if (name === "Store" || name === "Scratch") return storeValue(this.id + ownStores);
        if (name === "RenderString") return this.render(input);
        if (name === "RelRef") return this.reference(input, false);
        if (name === "Ref") return this.reference(input, true);
        if (name === "HasShortcode") return usesShortcode(page.body, input.text(0));
        if (name === "GetTerms") return this.terms(input.text(0));
        if (name === "Tags") return this.names("tags");
        if (name === "Categories") return this.names("categories");
        if (name === "GetPage") {
            const path = page.path.slice(page.path.start.next() ?? page.path.end);
            return findPage(this.book, input.text(0), path);
        }
        if (name === "Resources") return this.resources();
        if (name === "Data") return this.data();
        if (name === "File") return this.fileTable();
        if (name === "Params") return copy(page.params);
        if (name === "Param") return this.param(input.text(0));
        if (name === "Site") return siteValue(this.book);
        if (name === "Page") return pageValue(this.book, this.id);
        if (name === "Language") return languageOf(library);
        if (name === "Eq") return input.at(0) !== null && labelOf(input.at(0)) === this.label();
        if (name === "IsAncestor") return this.related(input.at(0), page.path, true);
        if (name === "IsDescendant" || name === "InSection") return this.related(input.at(0), page.path, false);
        if (name === "IsMenuCurrent") return this.current(input, false);
        if (name === "HasMenuCurrent") return this.current(input, true);
        if (name === "Aliases") return page.params.value.get("aliases");
        if (name === "Keywords") return page.params.value.get("keywords");
        if (name === "Translations" || name === "AllTranslations" || name === "AlternativeOutputFormats") {
            return itemsOf([]);
        }
        if (name === "OutputFormats") return itemsOf([]);
        if (name === "IsTranslated") return false;
        input.unknown("page");
    }

    private related(other: Value, path: string, above: boolean): boolean {
        const label = labelOf(other);
        if (!label.startsWith("Page(")) return false;
        const start = label.start.after("Page(");
        const close = label.end.previous();
        if (start === null || close === null) return false;
        const target = label.slice(start, close);
        return above ? under(target, path) : under(path, target);
    }

    private current(input: mut<Arguments>, inside: boolean): boolean {
        const menu = input.text(0);
        const label = labelOf(input.at(1));
        const library = this.library();
        for (let i: uint32 = 0; i < library.menus.count; i += 1) {
            const entry: borrow<MenuEntry> = library.menus[i];
            if (entry.menu !== menu || entryLabel(entry) !== label) continue;
            return inside ? this.below(entry) : entryIs(entry, this.id);
        }
        return false;
    }

    // Whether this page or its section stands under an entry of a menu.
    private below(entry: MenuEntry): boolean {
        const library = this.library();
        const own = entry.page;
        const path = this.book.page(this.id).path;
        if (own !== null && library.page(own).kind === "section"
            && under(path, library.page(own).path)) return true;
        if (entry.key() === "") return false;
        for (let i: uint32 = 0; i < library.menus.count; i += 1) {
            const child: borrow<MenuEntry> = library.menus[i];
            if (child.menu !== entry.menu || child.parent !== entry.key()) continue;
            if (entryIs(child, this.id) || this.below(child)) return true;
        }
        return false;
    }

    member(name: string, input: mut<Arguments>): Value {
        const page = this.book.page(this.id);
        const fact = this.fact(page, name);
        if (fact !== null) return move(fact);
        if (isMeasure(name)) return this.measure(this.text(input), name);
        return this.connected(page, name, input);
    }
}

function isMeasure(name: string): boolean {
    return name === "Content" || name === "Summary" || name === "Plain"
        || name === "TableOfContents" || name === "Truncated" || name === "WordCount"
        || name === "ReadingTime" || name === "FuzzyWordCount";
}

function labelOf(value: Value): string { return is<Shared<Subject>>(value) ? value.value.label() : ""; }

function entryIs(entry: MenuEntry, id: uint32): boolean {
    const page = entry.page;
    return page !== null && page === id;
}

function entryLabel(entry: MenuEntry): string { return `Menu(${entry.menu}/${entry.key()})`; }

function languageOf(library: Library): Value {
    let table = new Table(false);
    const locale = library.config.language;
    put(table, "Lang", "en");
    put(table, "LanguageCode", locale);
    put(table, "Locale", locale);
    put(table, "LanguageName", textIn(library.config.table.value, "languageName"));
    put(table, "Weight", int64(0));
    return tableOf(move(table));
}

class MenuView implements Subject {
    private readonly book: Book;
    private readonly id: uint32;

    constructor(book: owned<Book>, id: uint32) {
        this.book = move(book);
        this.id = id;
    }

    private entry(): borrow<MenuEntry, this> { return this.book.library.value.menus[this.id]; }
    label(): string { return entryLabel(this.entry()); }

    member(name: string, input: mut<Arguments>): Value {
        const entry = this.entry();
        const page = entry.page;
        if (name === "Name") return entry.name;
        if (name === "Title") return entry.title;
        if (name === "URL") {
            if (page === null) return entry.url;
            return siteAddress(this.book.library.value, this.book.page(page).address);
        }
        if (name === "Identifier") return entry.identifier;
        if (name === "Menu") return entry.menu;
        if (name === "Weight") return entry.weight;
        if (name === "Pre") return new Safe<Html>(entry.pre);
        if (name === "Post") return new Safe<Html>(entry.post);
        if (name === "Parent") return entry.parent;
        if (name === "Params") return copy(entry.params);
        if (name === "Page") return optionalPage(this.book, page);
        if (name === "KeyName") return entry.key();
        const children = entry.key() === ""
            ? new Shared<Items>(new Items([]))
            : menuItems(this.book, entry.menu, entry.key());
        if (name === "Children") return move(children);
        if (name === "HasChildren") return children.value.values.count !== 0;
        input.unknown("menu entry");
    }
}

// The entries of a menu below another entry. Entries at the top have no parent.
function menuItems(book: Book, menu: string, parent: string): Shared<Items> {
    const entries: borrow<MenuEntry[]> = book.library.value.menus;
    let values: Value[] = [];
    for (let i: uint32 = 0; i < entries.count; i += 1) {
        const entry: borrow<MenuEntry> = entries[i];
        if (entry.menu !== menu || entry.parent !== parent) continue;
        values.add(new Shared<Subject>(new MenuView(copy(book), i)));
    }
    return new Shared<Items>(new Items(move(values)));
}

class SiteView implements Subject {
    private readonly book: Book;
    constructor(book: owned<Book>) { this.book = move(book); }
    label(): string { return "Site"; }

    private menus(): Value {
        const entries: borrow<MenuEntry[]> = this.book.library.value.menus;
        let table = new Table(true);
        for (let i: uint32 = 0; i < entries.count; i += 1) {
            const menu = entries[i].menu;
            if (!table.has(menu)) table.set(menu, menuItems(this.book, menu, ""));
        }
        return tableOf(move(table));
    }

    private taxonomies(): Value {
        const library: borrow<Library> = this.book.library.value;
        let table = new Table(true);
        const taxonomies = library.config.taxonomies;
        for (let i: uint32 = 0; i < taxonomies.count; i += 1) {
            const many = taxonomies[i].many;
            let terms = new Table(true);
            for (let id: uint32 = 0; id < library.size(); id += 1) {
                const page = library.page(id);
                if (page.kind === "term" && page.section === many) {
                    terms.set(page.term, pagesOf(this.book, page.children, regular));
                }
            }
            table.set(many, tableOf(move(terms)));
        }
        return tableOf(move(table));
    }

    // The sections with the most pages, unless the site names its own.
    private mainSections(): Value {
        const library: borrow<Library> = this.book.library.value;
        const chosen = library.config.params.value.get("mainSections");
        if (chosen !== null) return move(chosen);
        let best = "";
        let most: uint32 = 0;
        for (let id: uint32 = 0; id < library.size(); id += 1) {
            const page = library.page(id);
            if (page.kind !== "section" || page.path !== "/" + page.section) continue;
            let size: uint32 = 0;
            for (let i: uint32 = 0; i < library.size(); i += 1) {
                const inner = library.page(i);
                if (regular(inner) && inner.section === page.section) size += 1;
            }
            if (size > most || (size === most && best === "")) {
                most = size;
                best = page.section;
            }
        }
        let values: Value[] = [];
        if (best !== "") values.add(best);
        return itemsOf(move(values));
    }

    private mounts(): Value {
        const library: borrow<Library> = this.book.library.value;
        let values: Value[] = [];
        for (const mount of library.mounts) {
            let table = new Table(false);
            const prefix = mount.urlPrefix();
            const after = prefix.start.next() ?? prefix.end;
            put(table, "Name", mount.name);
            put(table, "UrlPrefix", siteAddress(library, prefix.slice(after)));
            put(table, "Nav", mount.navigation);
            values.add(tableOf(move(table)));
        }
        return itemsOf(move(values));
    }

    member(name: string, input: mut<Arguments>): Value {
        const library: borrow<Library> = this.book.library.value;
        const home: uint32 = library.find("/") ?? 0;
        if (name === "Title") return library.title;
        if (name === "BaseURL") return library.config.base;
        if (name === "LanguageCode") return library.config.language;
        if (name === "Copyright") return library.config.copyright;
        if (name === "Params") return copy(library.config.params);
        if (name === "Param") return settingOf(library.config.params.value, input.text(0));
        if (name === "Data") return copy(library.data);
        if (name === "Home") return pageValue(this.book, home);
        if (name === "Pages" || name === "AllPages") return pagesOf(this.book, library.order, every);
        if (name === "RegularPages") return pagesOf(this.book, library.order, regular);
        if (name === "Sections") {
            return pagesOf(this.book, library.page(home).children, (page: Page): boolean => page.kind === "section");
        }
        if (name === "Menus") return this.menus();
        if (name === "Taxonomies") return this.taxonomies();
        if (name === "MainSections") return this.mainSections();
        if (name === "Language") return languageOf(library);
        if (name === "Languages") return itemsOf([]);
        if (name === "Lastmod" || name === "LastChange") return library.page(home).changed;
        if (name === "GetPage") return findPage(this.book, input.text(0), "");
        if (name === "Mounts") return this.mounts();
        if (name === "Store") return storeValue(1);
        if (name === "IsServer") return false;
        input.unknown("site");
    }
}
