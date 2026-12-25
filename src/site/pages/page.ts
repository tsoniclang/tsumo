// Reading page settings and the pages of a site.
import { Cursor, Json } from "../../data/cursor";
import { readJson } from "../../data/json";
import { flagIn, folded, integerIn, parseData, textIn, timeIn } from "../../data/read";
import { compareNames } from "../../text/order";
import { Source } from "../../text/source";
import { Table, type Value } from "../../values/value";
import { type Moment } from "../../text/time";

// The settings at the top of a content file and the text below them.
export class Front {
    readonly params: Shared<Table>;
    readonly body: Source;
    constructor(params: owned<Shared<Table>>, body: Source) {
        this.params = move(params);
        this.body = body;
    }
}

function lineCount(text: string, end: Position): uint32 {
    let lines: uint32 = 0;
    let at = text.start;
    while (at < end) {
        const code = at.code;
        if (code === null) break;
        if (code === "\n".code) lines += 1;
        const next = at.next();
        if (next === null) break;
        at = next;
    }
    return lines;
}

// Templates see dates as times, and can always ask for these names.
function completed(given: Table): Shared<Table> {
    let table = new Table(true);
    table.set("draft", false);
    table.set("iscjklanguage", false);
    for (const name of given.names()) table.set(name, copy(given.value(name)));
    const day = timeIn(given, "date");
    const changed = timeIn(given, "lastmod");
    const published = timeIn(given, "publishDate");
    if (!day.zero()) {
        table.set("date", day);
        table.set("lastmod", changed.zero() ? day : changed);
        table.set("publishdate", published.zero() ? day : published);
    }
    return new Shared<Table>(move(table));
}

function frontOf(value: Value, source: Source, end: Position): Front {
    const table = folded(value);
    const body = new Source(source.name, source.text.slice(end), source.line + lineCount(source.text, end));
    if (is<Shared<Table>>(table)) return new Front(completed(table.value), body);
    if (table !== null) source.fail(source.text.start, "The settings of a page have to be a table");
    return new Front(completed(new Table(true)), body);
}

// Settings stand between lines of `---` (YAML) or `+++` (TOML), or in braces (JSON).
export function readFront(source: Source): Front {
    const text = source.text;
    const yaml = text.startsWith("---");
    if (yaml || text.startsWith("+++")) {
        const fence = yaml ? "---" : "+++";
        const first = text.find("\n");
        if (first !== null && lineIs(text, text.start, fence)) {
            const bodyStart = first.next() ?? text.end;
            let start = bodyStart;
            while (start < text.end) {
                const next = text.find("\n", start) ?? text.end;
                if (lineIs(text, start, fence)) {
                    const inner = new Source(source.name, text.slice(bodyStart, start), source.line + 1);
                    let after = next;
                    if (next < text.end) after = next.next() ?? text.end;
                    return frontOf(parseData(yaml ? "yaml" : "toml", inner), source, after);
                }
                start = next.next() ?? text.end;
            }
            source.fail(text.start, `The settings of this page have no closing ${fence} line`);
        }
    }
    if (text.startsWith("{") && !text.startsWith("{{")) {
        let cursor = new Cursor(source, new Json());
        const value = readJson(cursor);
        return frontOf(value, source, cursor.position);
    }
    return new Front(completed(new Table(true)), source);
}

function lineIs(text: string, start: Position, wanted: string): boolean {
    const after = start.after(wanted);
    if (after === null) return false;
    let at = after;
    while (true) {
        const code = at.code;
        if (code === null) return true;
        if (code !== " ".code && code !== "\t".code && code !== "\r".code) {
            return code === "\n".code;
        }
        const next = at.next();
        if (next === null) return true;
        at = next;
    }
}

// One page of the site, before its text is rendered. Pages refer to each
// other by their position in the library.
export class Page {
    kind: string;                   // home, section, page, taxonomy or term
    readonly path: string;          // where it stands in the tree of pages, as /posts/first
    readonly section: string;
    readonly file: string;          // of its source, below its root; empty for a page without one
    readonly root: string;          // the folder of the source
    readonly body: Source;
    readonly params: Shared<Table>;
    readonly leaf: boolean;         // it owns the files in its folder
    readonly type: string;
    readonly layout: string;
    readonly description: string;
    readonly slug: string;
    readonly weight: int64;
    readonly draft: boolean;
    title: string;
    linkTitle: string;
    address: string;                // below the address of the home page
    date: Moment;
    changed: Moment;
    published: Moment;
    parent: uint32 | null;
    children: uint32[];             // in the order in which templates see them
    files: string[];                // names of the files that belong to it
    terms: uint32[];                // the pages of its terms
    term: string;                   // what the page of a term stands for
    mount: uint32 | null;
    readonly dated: boolean;

    constructor(kind: string, path: string, section: string, root: string, file: string, front: Front, leaf: boolean) {
        const table: borrow<Table> = front.params.value;
        const type = textIn(table, "type");
        const link = textIn(table, "linkTitle");
        const day = timeIn(table, "date");
        const changed = timeIn(table, "lastmod");
        const published = timeIn(table, "publishDate");
        this.kind = kind;
        this.path = path;
        this.section = section;
        this.root = root;
        this.file = file;
        this.body = front.body;
        this.params = copy(front.params);
        this.leaf = leaf;
        this.type = type !== "" ? type : section !== "" ? section : "page";
        this.layout = textIn(table, "layout");
        this.description = textIn(table, "description");
        this.slug = textIn(table, "slug");
        this.weight = integerIn(table, "weight");
        this.draft = flagIn(table, "draft");
        this.title = textIn(table, "title");
        this.linkTitle = link !== "" ? link : textIn(table, "title");
        this.address = "";
        this.date = day.zero() ? published : day;
        this.changed = !changed.zero() ? changed : day.zero() ? published : day;
        this.published = published.zero() ? day : published;
        this.parent = null;
        this.children = [];
        this.files = [];
        this.terms = [];
        this.term = "";
        this.mount = null;
        this.dated = !day.zero() || !published.zero();
    }

    // Gives a page a title that its author left out.
    name(this: mut<Page>, title: string): void {
        this.title = title;
        if (this.linkTitle === "") this.linkTitle = title;
    }

    node(): boolean { return this.kind !== "page" && this.kind !== "404"; }
}

// A page that has no file.
export function emptyFront(name: string): Front {
    return new Front(completed(new Table(true)), new Source(name, "", 1));
}

// The default order: by weight with none at the end, then the newest, then by name.
export function comesBefore(first: Page, second: Page): boolean {
    if (first.weight !== second.weight) {
        if (first.weight === 0) return false;
        return second.weight === 0 || first.weight < second.weight;
    }
    if (first.date.before(second.date)) return false;
    if (second.date.before(first.date)) return true;
    const names = compareNames(first.linkTitle, second.linkTitle);
    return names !== 0 ? names < 0 : first.path.compare(second.path) < 0;
}
