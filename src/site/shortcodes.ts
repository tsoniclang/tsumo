import { Shared } from "tsonic/resources";
import { parseNumber } from "../data/cursor.js";
import { isWhite, skipWhite } from "../characters.js";
import { append, at, count, createList, edit, type List, pop } from "../native/list.js";
import { builder, codeAt, concat, find, finish, integerText, length, put, slice, startsAt } from "../native/text.js";
import { putNumber } from "../numbers.js";
import type { Source } from "../source.js";
import type { State } from "../state.js";
import type { Arguments } from "../template/run.js";
import { show } from "../template/show.js";
import { storeValue } from "../template/store.js";
import type { Templates } from "../template/templates.js";
import { Html, type Items, itemsOf, Safe, type Subject, Table, tableOf, type Value } from "../template/value.js";
import { type Book, pageValue } from "./views.js";

// `{{< name "input" >}}`, or `{{% name %}}` for one whose result is Markdown.
class Opening {
    readonly name: string;
    readonly inputs: Value;         // a list, or a table for named inputs
    readonly markdown: boolean;
    readonly alone: boolean;        // written as `{{< name />}}`
    partner: uint32;                // where its closing mark is, or zero

    constructor(name: string, inputs: owned<Value>, markdown: boolean, alone: boolean) {
        this.name = name;
        this.inputs = move(inputs);
        this.markdown = markdown;
        this.alone = alone;
        this.partner = 0;
    }
}
class Closing {
    readonly name: string;
    constructor(name: string) { this.name = name; }
}
// `{{</* name */>}}` stands for the text of a shortcode.
class Quoted {
    readonly text: string;
    constructor(text: string) { this.text = text; }
}
type Content = Opening | Closing | Quoted;
class Mark {
    content: Content;
    readonly start: uint32;
    readonly end: uint32;
    constructor(content: owned<Content>, start: uint32, end: uint32) {
        this.content = move(content);
        this.start = start;
        this.end = end;
    }
}

function isNameEnd(code: uint32): boolean { return code === 0 || isWhite(code) || code === 61 || code === 47 || code === 62 || code === 37; }

// Reads the inside of one mark.
class Reader {
    private readonly source: Source;
    private readonly end: string;
    position: uint32;

    constructor(source: Source, position: uint32, end: string) {
        this.source = source;
        this.position = position;
        this.end = end;
    }

    private skip(this: mut<Reader>): void { this.position = skipWhite(this.source.text, this.position); }
    private at(part: string): boolean { return startsAt(this.source.text, part, this.position); }

    private quoted(this: mut<Reader>, quote: string): string {
        const text = this.source.text;
        const start = this.position + 1;
        let end = start;
        let output = builder();
        while (!startsAt(text, quote, end)) {
            if (end >= length(text)) this.source.fail(this.position, "This text has no closing quote");
            if (quote === "\"" && codeAt(text, end) === 92 && end + 1 < length(text)) end += 1;
            put(output, slice(text, end, end + 1));
            end += 1;
        }
        this.position = end + 1;
        return finish(output);
    }

    private word(this: mut<Reader>): string {
        const text = this.source.text;
        const start = this.position;
        while (!isNameEnd(codeAt(text, this.position)) || (codeAt(text, this.position) === 47 && !startsAt(text, this.end, this.position + 1))) this.position += 1;
        return slice(text, start, this.position);
    }

    private value(this: mut<Reader>): Value {
        if (this.at("\"")) return this.quoted("\"");
        if (this.at("`")) return this.quoted("`");
        const word = this.word();
        if (word === "") this.source.fail(this.position, "This is not an input of a shortcode");
        if (word === "true" || word === "false") return word === "true";
        const number = parseNumber(word);
        if (is<int64>(number)) return number;
        if (is<float64>(number)) return number;
        return word;
    }

    private finished(this: mut<Reader>): boolean {
        this.skip();
        return this.at(this.end) || this.at(concat("/", this.end));
    }

    private inputs(this: mut<Reader>): Value {
        let values = createList<Value>();
        let table = new Table(false);
        while (!this.finished()) {
            if (this.position >= length(this.source.text)) this.source.fail(this.position, concat("This shortcode has no closing ", this.end));
            const start = this.position;
            const value = this.value();
            if (this.at("=")) {
                this.position += 1;
                table.set(show(value), this.value());
            } else append<Value>(values, move(value));
            if (table.size() !== 0 && count(values) !== 0) this.source.fail(start, "Either all inputs of a shortcode have names or none");
        }
        return table.size() !== 0 ? tableOf(move(table)) : itemsOf(move(values));
    }

    read(this: mut<Reader>, markdown: boolean): Content {
        this.skip();
        const closes = this.at("/");
        if (closes) this.position += 1;
        this.skip();
        const start = this.position;
        let name = this.word();
        while (this.at("/") && !this.at(concat("/", this.end))) {
            this.position += 1;
            name = concat(concat(name, "/"), this.word());
        }
        if (name === "") this.source.fail(start, "This shortcode has no name");
        const inputs = this.inputs();
        const alone = this.at("/");
        this.position += length(this.end) + (alone ? uint32(1) : uint32(0));
        if (closes) return new Closing(name);
        return new Opening(name, move(inputs), markdown, alone);
    }
}

function marksOf(source: Source): List<Mark> {
    const text = source.text;
    let marks = createList<Mark>();
    let position: uint32 = 0;
    while (true) {
        const start = find(text, "{{", position);
        if (start === null) return move(marks);
        const markdown = codeAt(text, start + 2) === 37;
        position = start + 2;
        if (!markdown && codeAt(text, start + 2) !== 60) continue;
        const end = markdown ? "%}}" : ">}}";
        if (startsAt(text, "/*", start + 3)) {
            const close = find(text, concat("*/", end), start);
            if (close === null) source.fail(start, "This comment has no end");
            const inner = concat(concat(slice(text, start, start + 3), slice(text, start + 5, close)), end);
            position = close + 5;
            append<Mark>(marks, new Mark(new Quoted(inner), start, position));
            continue;
        }
        let reader = new Reader(source, start + 3, end);
        const content = reader.read(markdown);
        position = reader.position;
        append<Mark>(marks, new Mark(move(content), start, position));
    }
}

// Finds the closing mark of each shortcode that has one.
function pair(marks: mut<List<Mark>>, source: Source): void {
    let open = createList<uint32>();
    for (let i: uint32 = 0; i < count(marks); i += 1) {
        const content: borrow<Content> = at(marks, i).content;
        if (is<Opening>(content)) {
            if (!content.alone) append<uint32>(open, i);
        } else if (is<Closing>(content)) {
            const name = content.name;
            let found = false;
            while (count(open) !== 0 && !found) {
                const last = pop(open);
                let mark: mut<Mark> = edit(marks, last);
                if (is<Opening>(mark.content) && mark.content.name === name) {
                    mark.content.partner = i;
                    found = true;
                }
            }
            if (!found) source.fail(at(marks, i).start, concat("This closes a shortcode that is not open: ", name));
        }
    }
}

// What the template of a shortcode sees.
class ShortcodeView implements Subject {
    private readonly book: Book;
    private readonly page: uint32;
    private readonly name: string;
    private readonly inputs: Value;
    private readonly inner: string;
    private readonly ordinal: uint32;
    private readonly parent: Value;
    private readonly store: Value;
    private readonly place: string;

    constructor(book: owned<Book>, page: uint32, name: string, inputs: owned<Value>, inner: string, ordinal: uint32,
        parent: owned<Value>, store: owned<Value>, place: string) {
        this.book = move(book);
        this.page = page;
        this.name = name;
        this.inputs = move(inputs);
        this.inner = inner;
        this.ordinal = ordinal;
        this.parent = move(parent);
        this.store = move(store);
        this.place = place;
    }

    label(): string { return concat(concat("Shortcode(", this.name), ")"); }

    private input(key: Value): Value {
        if (is<Shared<Table>>(this.inputs)) return this.inputs.value.get(show(key)) ?? "";
        if (!is<int64>(key) || !is<Shared<Items>>(this.inputs)) return "";
        const values: borrow<List<Value>> = this.inputs.value.values;
        return key >= 0 && key < int64(count(values)) ? copy(at(values, uint32(key))) : "";
    }

    member(name: string, input: mut<Arguments>): Value {
        if (name === "Get") return this.input(input.at(0));
        if (name === "Params") return copy(this.inputs);
        if (name === "IsNamedParams") return is<Shared<Table>>(this.inputs);
        if (name === "Inner") return new Safe<Html>(this.inner);
        if (name === "InnerDeindent") return new Safe<Html>(withoutIndent(this.inner));
        if (name === "Name") return this.name;
        if (name === "Ordinal") return int64(this.ordinal);
        if (name === "Parent") return copy(this.parent);
        if (name === "Page") return pageValue(this.book, this.page);
        if (name === "Position") return this.place;
        if (name === "Store" || name === "Scratch") return copy(this.store);
        if (name === "Site" || name === "Ref" || name === "RelRef") {
            const page = pageValue(this.book, this.page);
            if (is<Shared<Subject>>(page)) return page.value.member(name, input);
        }
        input.unknown("shortcode");
    }
}

// Removes the indent of the first line from every line.
function withoutIndent(text: string): string {
    let first: uint32 = 0;
    while (codeAt(text, first) === 10 || codeAt(text, first) === 13) first += 1;
    let indent = first;
    while (codeAt(text, indent) === 32 || codeAt(text, indent) === 9) indent += 1;
    const width = indent - first;
    if (width === 0) return text;
    let output = builder();
    let start: uint32 = 0;
    while (start < length(text)) {
        const end = find(text, "\n", start) ?? length(text) - 1;
        let from = start;
        while (from < start + width && (codeAt(text, from) === 32 || codeAt(text, from) === 9)) from += 1;
        put(output, slice(text, from, end + 1));
        start = end + 1;
    }
    return finish(output);
}

const markStart: string = "TSUMOSHORTCODE";
const markEnd: string = "END";

// Replaces shortcodes by their results. Results that are not Markdown wait
// until the text around them is HTML, and a mark stands in for them.
class Runner {
    private readonly templates: borrow<Templates, templates>;
    private readonly book: Book;
    private readonly page: uint32;
    private readonly source: Source;
    private state: mut<State, state>;
    private results: mut<List<string>, results>;

    constructor(templates: Templates, book: Book, page: uint32, source: Source, state: mut<State>, results: mut<List<string>>) {
        this.templates = templates;
        this.book = copy(book);
        this.page = page;
        this.source = source;
        this.state = state;
        this.results = results;
    }

    private view(opening: Opening, inner: string, ordinal: uint32, parent: Value, store: Value, start: uint32): Value {
        const place = concat(concat(concat("\"", this.source.name), ":"), concat(integerText(int64(this.source.lineAt(start))), "\""));
        return new Shared<Subject>(new ShortcodeView(copy(this.book), this.page, opening.name, copy(opening.inputs), inner, ordinal,
            copy(parent), copy(store), place));
    }

    // The text between two positions, with the marks of a range.
    expand(this: mut<Runner>, marks: List<Mark>, first: uint32, last: uint32, start: uint32, end: uint32, parent: Value): string {
        let output = builder();
        let position = start;
        let i = first;
        let ordinal: uint32 = 0;
        while (i < last) {
            const mark = at(marks, i);
            put(output, slice(this.source.text, position, mark.start));
            position = mark.end;
            i += 1;
            const content: borrow<Content> = mark.content;
            if (is<Quoted>(content)) put(output, content.text);
            if (!is<Opening>(content)) continue;
            const store = storeValue(this.state.addStore());
            let inner = "";
            const partner = content.partner;
            if (partner !== 0) {
                const outer = this.view(content, "", ordinal, parent, store, mark.start);
                inner = this.expand(marks, i, partner, mark.end, at(marks, partner).start, outer);
                position = at(marks, partner).end;
                i = partner + 1;
            }
            const file = this.templates.find(concat(concat("shortcodes/", content.name), ".html"));
            if (file === null) this.source.fail(mark.start, concat("There is no shortcode named ", content.name));
            const view = this.view(content, inner, ordinal, parent, store, mark.start);
            const result = show(this.templates.call(file, move(view), this.state));
            ordinal += 1;
            if (content.markdown || parent !== null) {
                put(output, result);
                continue;
            }
            put(output, markStart);
            putNumber(output, count(this.results));
            put(output, markEnd);
            append<string>(this.results, result);
        }
        put(output, slice(this.source.text, position, end));
        return finish(output);
    }
}

// A text whose shortcodes have run, and their results.
export class Expanded {
    readonly text: string;
    private readonly results: List<string>;
    constructor(text: string, results: owned<List<string>>) { this.text = text; this.results = move(results); }

    // Puts the results in place of their marks. A paragraph of one mark loses its element.
    fill(html: string): string {
        if (count(this.results) === 0) return html;
        let output = builder();
        let start: uint32 = 0;
        while (true) {
            const mark = find(html, markStart, start);
            if (mark === null) break;
            let end = mark + length(markStart);
            let number: uint32 = 0;
            while (codeAt(html, end) >= 48 && codeAt(html, end) <= 57) {
                number = number * 10 + codeAt(html, end) - 48;
                end += 1;
            }
            end += length(markEnd);
            const alone = mark >= start + 3 && startsAt(html, "<p>", mark - 3) && startsAt(html, "</p>", end);
            put(output, slice(html, start, alone ? mark - 3 : mark));
            put(output, at(this.results, number));
            start = alone ? end + 4 : end;
        }
        put(output, slice(html, start, length(html)));
        return finish(output);
    }
}

export function expandShortcodes(templates: Templates, book: Book, page: uint32, source: Source, state: mut<State>): Expanded {
    const text = source.text;
    if (find(text, "{{<", 0) === null && find(text, "{{%", 0) === null) return new Expanded(text, createList<string>());
    const taken = find(text, markStart, 0);
    if (taken !== null) source.fail(taken, concat("A page with shortcodes cannot contain the word ", markStart));
    let marks = marksOf(source);
    pair(marks, source);
    let results = createList<string>();
    let runner = new Runner(templates, book, page, source, state, results);
    const expanded = runner.expand(marks, 0, count(marks), 0, length(text), null);
    return new Expanded(expanded, move(results));
}

// Whether a text uses a shortcode.
export function usesShortcode(source: Source, name: string): boolean {
    const marks = marksOf(source);
    for (let i: uint32 = 0; i < count(marks); i += 1) {
        const content: borrow<Content> = at(marks, i).content;
        if (is<Opening>(content) && content.name === name) return true;
    }
    return false;
}
