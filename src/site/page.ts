import { Shared } from "tsonic/resources";
import { flagIn, folded, integerIn, parseData, textIn, timeIn } from "../data/read.js";
import { Cursor } from "../data/cursor.js";
import { readJson } from "../data/json.js";
import { createList, type List } from "../native/list.js";
import { codeAt, collate, compareText, concat, find, length, slice, startsAt } from "../native/text.js";
import { Source } from "../source.js";
import { Table, type Value } from "../template/value.js";
import { type Moment, noTime } from "../time.js";

// The settings at the top of a content file and the text below them.
export class Front {
    readonly params: Shared<Table>;
    readonly body: Source;
    constructor(params: owned<Shared<Table>>, body: Source) { this.params = move(params); this.body = body; }
}

function lineCount(text: string, end: uint32): uint32 {
    let lines: uint32 = 0;
    for (let i: uint32 = 0; i < end; i += 1) if (codeAt(text, i) === 10) lines += 1;
    return lines;
}

// Templates see dates as times, and can always ask for these names.
function completed(given: Table): Shared<Table> {
    let table = new Table(true);
    table.set("draft", false);
    table.set("iscjklanguage", false);
    for (let i: uint32 = 0; i < given.size(); i += 1) table.set(given.name(i), copy(given.value(i)));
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

function frontOf(value: Value, source: Source, end: uint32): Front {
    const table = folded(value);
    const body = new Source(source.name, slice(source.text, end, length(source.text)), source.line + lineCount(source.text, end));
    if (is<Shared<Table>>(table)) return new Front(completed(table.value), body);
    if (table !== null) source.fail(0, "The settings of a page have to be a table");
    return new Front(completed(new Table(true)), body);
}

// Settings stand between lines of `---` (YAML) or `+++` (TOML), or in braces (JSON).
export function readFront(source: Source): Front {
    const text = source.text;
    const yaml = startsAt(text, "---", 0);
    if (yaml || startsAt(text, "+++", 0)) {
        const fence = yaml ? "---" : "+++";
        const first = find(text, "\n", 0);
        if (first !== null && lineIs(text, 0, fence)) {
            let start = first + 1;
            while (start < length(text)) {
                const next = find(text, "\n", start) ?? length(text);
                if (lineIs(text, start, fence)) {
                    const inner = new Source(source.name, slice(text, first + 1, start), source.line + 1);
                    return frontOf(parseData(yaml ? "yaml" : "toml", inner), source, next < length(text) ? next + 1 : next);
                }
                start = next + 1;
            }
            source.fail(0, concat(concat("The settings of this page have no closing ", fence), " line"));
        }
    }
    if (startsAt(text, "{", 0) && !startsAt(text, "{{", 0)) {
        let cursor = new Cursor(source);
        const value = readJson(cursor);
        return frontOf(value, source, cursor.position);
    }
    return new Front(completed(new Table(true)), source);
}

function lineIs(text: string, start: uint32, wanted: string): boolean {
    if (!startsAt(text, wanted, start)) return false;
    let i = start + length(wanted);
    while (codeAt(text, i) === 32 || codeAt(text, i) === 9 || codeAt(text, i) === 13) i += 1;
    return i >= length(text) || codeAt(text, i) === 10;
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
    children: List<uint32>;         // in the order in which templates see them
    files: List<string>;            // names of the files that belong to it
    terms: List<uint32>;            // the pages of its terms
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
        this.children = createList<uint32>();
        this.files = createList<string>();
        this.terms = createList<uint32>();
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
export function emptyFront(name: string): Front { return new Front(completed(new Table(true)), new Source(name, "", 1)); }

// The default order: by weight with none at the end, then the newest, then by name.
export function comesBefore(first: Page, second: Page): boolean {
    if (first.weight !== second.weight) {
        if (first.weight === 0) return false;
        return second.weight === 0 || first.weight < second.weight;
    }
    if (first.date.before(second.date)) return false;
    if (second.date.before(first.date)) return true;
    const names = collate(first.linkTitle, second.linkTitle);
    return names !== 0 ? names < 0 : compareText(first.path, second.path) < 0;
}
