// Shortcodes in content: reading them, running them and filling their results.
import { parseNumber } from "../data/cursor";
import { isWhite, skipWhite } from "../characters";
import { Output } from "../output";
import type { Source } from "../source";
import type { State } from "../state";
import type { Arguments } from "../template/run";
import { show } from "../template/show";
import { storeValue } from "../template/store";
import type { Templates } from "../template/templates";
import {
    Html,
    type Items,
    itemsOf,
    Safe,
    type Subject,
    Table,
    tableOf,
    type Value
} from "../template/value";
import { type Book, pageValue } from "./views";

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
    readonly start: Position;
    readonly end: Position;
    constructor(content: owned<Content>, start: Position, end: Position) {
        this.content = move(content);
        this.start = start;
        this.end = end;
    }
}

function isNameEnd(code: uint32): boolean {
    return code === 0 || isWhite(code) || code === 61 || code === 47 || code === 62 || code === 37;
}

// Reads the inside of one mark.
class Reader {
    private readonly source: Source;
    private readonly end: string;
    position: Position;

    constructor(source: Source, position: Position, end: string) {
        this.source = source;
        this.position = position;
        this.end = end;
    }

    private skip(this: mut<Reader>): void { this.position = skipWhite(this.position); }
    private at(part: string): boolean { return this.position.after(part) !== null; }

    private quoted(this: mut<Reader>, quote: string): string {
        const text = this.source.text;
        const first = this.position.next();
        if (first === null) this.source.fail(this.position, "This text has no closing quote");
        let end = first;
        let output = new Output();
        while (end.after(quote) === null) {
            if (end === text.end) this.source.fail(this.position, "This text has no closing quote");
            let here = end;
            if (quote === "\"" && (here.code ?? uint32(0)) === "\\".code) {
                const afterSlash = here.next();
                if (afterSlash !== null && afterSlash !== text.end) here = afterSlash;
            }
            const after = here.next() ?? text.end;
            output.put(text.slice(here, after));
            end = after;
        }
        this.position = end.next() ?? text.end;
        return output.finish();
    }

    private word(this: mut<Reader>): string {
        const text = this.source.text;
        const start = this.position;
        while (true) {
            const code = this.position.code ?? 0;
            if (code === "/".code) {
                const afterSlash = this.position.next();
                if (afterSlash !== null && afterSlash.after(this.end) !== null) break;
            } else if (isNameEnd(code)) break;
            const next = this.position.next();
            if (next === null) break;
            this.position = next;
        }
        return text.slice(start, this.position);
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
        return this.at(this.end) || this.at("/" + this.end);
    }

    private inputs(this: mut<Reader>): Value {
        let values: Value[] = [];
        let table = new Table(false);
        while (!this.finished()) {
            if (this.position === this.source.text.end) {
                this.source.fail(this.position, "This shortcode has no closing " + this.end);
            }
            const start = this.position;
            const value = this.value();
            if (this.at("=")) {
                this.position = this.position.next() ?? this.source.text.end;
                table.set(show(value), this.value());
            } else values.add(move(value));
            if (table.size() !== 0 && values.count !== 0) {
                this.source.fail(start, "Either all inputs of a shortcode have names or none");
            }
        }
        return table.size() !== 0 ? tableOf(move(table)) : itemsOf(move(values));
    }

    read(this: mut<Reader>, markdown: boolean): Content {
        this.skip();
        const closes = this.at("/");
        if (closes) this.position = this.position.after("/") ?? this.source.text.end;
        this.skip();
        const start = this.position;
        let name = this.word();
        while (this.at("/") && !this.at("/" + this.end)) {
            this.position = this.position.after("/") ?? this.source.text.end;
            name = name + "/" + this.word();
        }
        if (name === "") this.source.fail(start, "This shortcode has no name");
        const inputs = this.inputs();
        const alone = this.at("/");
        if (alone) {
            const afterSlash = this.position.after("/");
            if (afterSlash === null) this.source.fail(this.position, "This shortcode has no closing " + this.end);
            this.position = afterSlash;
        }
        const closed = this.position.after(this.end);
        if (closed === null) this.source.fail(this.position, "This shortcode has no closing " + this.end);
        this.position = closed;
        if (closes) return new Closing(name);
        return new Opening(name, move(inputs), markdown, alone);
    }
}

function marksOf(source: Source): Mark[] {
    const text = source.text;
    let marks: Mark[] = [];
    let position = text.start;
    while (true) {
        const start = text.find("{{", position);
        if (start === null) return move(marks);
        const afterOpen = start.after("{{");
        if (afterOpen === null) continue;
        const markdown = (afterOpen.code ?? uint32(0)) === "%".code;
        position = afterOpen;
        if (!markdown && (afterOpen.code ?? uint32(0)) !== "<".code) continue;
        const contentStart = afterOpen.next();
        if (contentStart === null) source.fail(start, "This shortcode has no end");
        const end = markdown ? "%}}" : ">}}";
        if (contentStart.after("/*") !== null) {
            const closeText = "*/" + end;
            const close = text.find(closeText, start);
            if (close === null) source.fail(start, "This comment has no end");
            const bodyStart = contentStart.after("/*");
            if (bodyStart === null) source.fail(contentStart, "This comment has no start");
            const inner = text.slice(start, contentStart) + text.slice(bodyStart, close) + end;
            const done = close.after(closeText);
            if (done === null) source.fail(close, "This comment has no end");
            position = done;
            marks.add(new Mark(new Quoted(inner), start, position));
            continue;
        }
        let reader = new Reader(source, contentStart, end);
        const content = reader.read(markdown);
        position = reader.position;
        marks.add(new Mark(move(content), start, position));
    }
}

// Finds the closing mark of each shortcode that has one.
function pair(marks: mut<Mark[]>, source: Source): void {
    let open: uint32[] = [];
    for (let i: uint32 = 0; i < marks.count; i += 1) {
        const content: borrow<Content> = marks[i].content;
        if (is<Opening>(content)) {
            if (!content.alone) open.add(i);
        } else if (is<Closing>(content)) {
            const name = content.name;
            let found = false;
            while (open.count !== 0 && !found) {
                const last = open.pop();
                if (last === null) break;
                let mark: mut<Mark> = marks[last];
                if (is<Opening>(mark.content) && mark.content.name === name) {
                    mark.content.partner = i;
                    found = true;
                }
            }
            if (!found) {
                source.fail(marks[i].start, "This closes a shortcode that is not open: " + name);
            }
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

    label(): string { return "Shortcode(" + this.name + ")"; }

    private input(key: Value): Value {
        if (is<Shared<Table>>(this.inputs)) return this.inputs.value.get(show(key)) ?? "";
        if (!is<int64>(key) || !is<Shared<Items>>(this.inputs)) return "";
        const values: borrow<Value[]> = this.inputs.value.values;
        return key >= 0 && key < int64(values.count) ? copy(values[uint32(key)]) : "";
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

function isLineEndCode(code: uint32): boolean {
    return code === "\n".code || code === "\r".code;
}

function isIndentCode(code: uint32): boolean {
    return code === " ".code || code === "\t".code;
}

// Removes the indent of the first line from every line.
function withoutIndent(text: string): string {
    let first = text.start;
    while (true) {
        const code = first.code;
        if (code === null || !isLineEndCode(code)) break;
        const next = first.next();
        if (next === null) break;
        first = next;
    }
    let indent = first;
    let width: uint32 = 0;
    while (true) {
        const code = indent.code;
        if (code === null || !isIndentCode(code)) break;
        const next = indent.next();
        if (next === null) break;
        indent = next;
        width += 1;
    }
    if (width === 0) return text;
    let output = new Output();
    let start = text.start;
    while (start < text.end) {
        const newline = text.find("\n", start);
        const stop = newline === null ? text.end : (newline.after("\n") ?? text.end);
        let limit = start;
        for (let i: uint32 = 0; i < width; i += 1) {
            const next = limit.next();
            if (next === null) break;
            limit = next;
        }
        let from = start;
        while (from < limit) {
            const code = from.code;
            if (code === null || !isIndentCode(code)) break;
            const next = from.next();
            if (next === null) break;
            from = next;
        }
        output.put(text.slice(from, stop));
        start = stop;
    }
    return output.finish();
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
    private results: mut<string[], results>;

    constructor(templates: Templates, book: Book, page: uint32, source: Source,
        state: mut<State>, results: mut<string[]>) {
        this.templates = templates;
        this.book = copy(book);
        this.page = page;
        this.source = source;
        this.state = state;
        this.results = results;
    }

    private view(opening: Opening, inner: string, ordinal: uint32, parent: Value,
        store: Value, start: Position): Value {
        const place = `"${this.source.name}:${this.source.lineAt(start)}"`;
        return new Shared<Subject>(new ShortcodeView(copy(this.book), this.page, opening.name,
            copy(opening.inputs), inner, ordinal, copy(parent), copy(store), place));
    }

    // The text between two positions, with the marks of a range.
    expand(this: mut<Runner>, marks: Mark[], first: uint32, last: uint32,
        start: Position, end: Position, parent: Value): string {
        let output = new Output();
        let position = start;
        let i = first;
        let ordinal: uint32 = 0;
        while (i < last) {
            const mark: borrow<Mark> = marks[i];
            output.put(this.source.text.slice(position, mark.start));
            position = mark.end;
            i += 1;
            const content: borrow<Content> = mark.content;
            if (is<Quoted>(content)) output.put(content.text);
            if (!is<Opening>(content)) continue;
            const store = storeValue(this.state.addStore());
            let inner = "";
            const partner = content.partner;
            if (partner !== 0) {
                const outer = this.view(content, "", ordinal, parent, store, mark.start);
                inner = this.expand(marks, i, partner, mark.end, marks[partner].start, outer);
                position = marks[partner].end;
                i = partner + 1;
            }
            const file = this.templates.find("shortcodes/" + content.name + ".html");
            if (file === null) {
                this.source.fail(mark.start, "There is no shortcode named " + content.name);
            }
            const view = this.view(content, inner, ordinal, parent, store, mark.start);
            const result = show(this.templates.call(file, move(view), this.state));
            ordinal += 1;
            if (content.markdown || parent !== null) {
                output.put(result);
                continue;
            }
            output.put(markStart);
            output.put(`${this.results.count}`);
            output.put(markEnd);
            this.results.add(result);
        }
        output.put(this.source.text.slice(position, end));
        return output.finish();
    }
}

// A text whose shortcodes have run, and their results.
export class Expanded {
    readonly text: string;
    private readonly results: string[];
    constructor(text: string, results: owned<string[]>) { this.text = text; this.results = move(results); }

    // Puts the results in place of their marks. A paragraph of one mark loses its element.
    fill(html: string): string {
        if (this.results.count === 0) return html;
        let output = new Output();
        let start = html.start;
        while (true) {
            const mark = html.find(markStart, start);
            if (mark === null) break;
            const afterMark = mark.after(markStart);
            if (afterMark === null) break;
            let end = afterMark;
            let number: uint32 = 0;
            while (true) {
                const code = end.code;
                if (code === null || code < 48 || code > 57) break;
                number = number * 10 + (code - 48);
                const next = end.next();
                if (next === null) break;
                end = next;
            }
            const done = end.after(markEnd);
            if (done === null) break;
            end = done;
            let before: Position | null = mark;
            for (let n: uint32 = 0; n < 3; n += 1) {
                if (before === null) break;
                before = before.previous();
            }
            let stop = mark;
            let nextStart = end;
            if (before !== null && !(before < start)) {
                const open = before.after("<p>");
                const close = end.after("</p>");
                if (open !== null && close !== null) {
                    stop = before;
                    nextStart = close;
                }
            }
            output.put(html.slice(start, stop));
            output.put(this.results[number]);
            start = nextStart;
        }
        output.put(html.slice(start));
        return output.finish();
    }
}

export function expandShortcodes(templates: Templates, book: Book, page: uint32, source: Source,
    state: mut<State>): Expanded {
    const text = source.text;
    if (text.find("{{<") === null && text.find("{{%") === null) return new Expanded(text, []);
    const taken = text.find(markStart);
    if (taken !== null) {
        source.fail(taken, "A page with shortcodes cannot contain the word " + markStart);
    }
    let marks = marksOf(source);
    pair(marks, source);
    let results: string[] = [];
    let runner = new Runner(templates, book, page, source, state, results);
    const expanded = runner.expand(marks, 0, marks.count, text.start, text.end, null);
    return new Expanded(expanded, move(results));
}

// Whether a text uses a shortcode.
export function usesShortcode(source: Source, name: string): boolean {
    const marks = marksOf(source);
    for (let i: uint32 = 0; i < marks.count; i += 1) {
        const content: borrow<Content> = marks[i].content;
        if (is<Opening>(content) && content.name === name) return true;
    }
    return false;
}
