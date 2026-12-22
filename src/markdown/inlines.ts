import { FixedArray } from "tsonic/collections";
import { isBlank, isDigit, isLetter, isMark, isWhite, runLength, skipWhite } from "../characters.js";
import { append, at, count, createList, edit, type List, pop } from "../native/list.js";
import { builder, codeAt, encodeUrl, find, finish, isPunctuation, isUnicodeSpace, length, put, slice, startsAt } from "../native/text.js";
import { bareLink } from "./addresses.js";
import type { Notes } from "./notes.js";
import { type References } from "./references.js";
import { destination, entityText, scanDestination, scanEntity, scanLabel, scanTag, scanTitle, unescape } from "./scan.js";
import { isTypographic, Quotes } from "./typography.js";

// What a part of a line is.
export class Root {}
export class Text {
    readonly text: string;
    constructor(text: string) { this.text = text; }
}
export class Character {
    readonly html: string;          // written as it is
    constructor(html: string) { this.html = html; }
}
export class SoftBreak {}
export class HardBreak {}
export class CodeSpan {
    readonly text: string;
    constructor(text: string) { this.text = text; }
}
export class Element {
    readonly html: string;
    constructor(html: string) { this.html = html; }
}
export class Emphasis {}
export class Strong {}
export class Strike {}
export class Link {
    readonly address: string;
    readonly title: string;
    constructor(address: string, title: string) { this.address = address; this.title = title; }
}
export class Image {
    readonly address: string;
    readonly title: string;
    constructor(address: string, title: string) { this.address = address; this.title = title; }
}
export class NoteMark {
    readonly note: uint32;
    constructor(note: uint32) { this.note = note; }
}
export type InlineContent = Root | Text | Character | SoftBreak | HardBreak | CodeSpan | Element | Emphasis | Strong | Strike
    | Link | Image | NoteMark;

export class Inline {
    content: InlineContent;
    parent: uint32;
    first: uint32;
    last: uint32;
    next: uint32;
    previous: uint32;

    constructor(content: owned<InlineContent>) {
        this.content = move(content);
        this.parent = 0;
        this.first = 0;
        this.last = 0;
        this.next = 0;
        this.previous = 0;
    }
}

class Delimiter {
    code: uint32;
    left: uint32;
    original: uint32;
    node: uint32;
    previous: uint32;
    next: uint32;
    opens: boolean;
    closes: boolean;

    constructor(code: uint32, amount: uint32, node: uint32, previous: uint32, opens: boolean, closes: boolean) {
        this.code = code;
        this.left = amount;
        this.original = amount;
        this.node = node;
        this.previous = previous;
        this.next = 0;
        this.opens = opens;
        this.closes = closes;
    }
}

class Bracket implements ImplicitlyCopyable {
    node: uint32;
    delimiter: uint32;
    position: uint32;
    image: boolean;
    nested: boolean;

    constructor(node: uint32, delimiter: uint32, position: uint32, image: boolean) {
        this.node = node;
        this.delimiter = delimiter;
        this.position = position;
        this.image = image;
        this.nested = false;
    }
}

function isSpecial(code: uint32): boolean {
    return code === 10 || code === 33 || code === 38 || code === 42 || code === 60 || code === 91 || code === 92
        || code === 93 || code === 95 || code === 96 || code === 126;
}

function codeText(text: string): string {
    let output = builder();
    let solid = false;
    for (let i: uint32 = 0; i < length(text); i += 1) {
        const newline = codeAt(text, i) === 10;
        if (!newline && codeAt(text, i) !== 32) solid = true;
        if (newline) put(output, " ");
        else put(output, slice(text, i, i + 1));
    }
    const result = finish(output);
    const end = length(result);
    if (solid && end > 2 && codeAt(result, 0) === 32 && codeAt(result, end - 1) === 32) return slice(result, 1, end - 1);
    return result;
}

function markOf(code: uint32, amount: uint32): InlineContent {
    if (code === 126) return new Strike();
    if (amount === 2) return new Strong();
    return new Emphasis();
}
function linkTo(address: string, title: string): InlineContent { return new Link(address, title); }
function imageTo(address: string, title: string): InlineContent { return new Image(address, title); }
function hardBreak(): InlineContent { return new HardBreak(); }
function softBreak(): InlineContent { return new SoftBreak(); }

export class InlineParser {
    nodes: List<Inline>;
    private delimiters: List<Delimiter>;
    private brackets: List<Bracket>;
    private top: uint32;
    private inactive: uint32;       // link brackets below this position cannot open a link
    private missing: FixedArray<boolean, 4>;
    private position: uint32;
    private readonly text: string;
    private readonly references: borrow<References, references>;
    private readonly notes: borrow<Notes, notes>;
    private readonly bare: boolean;         // addresses without marks become links
    private quotes: Quotes | null;

    constructor(text: string, references: References, notes: Notes, bare: boolean, typography: boolean) {
        this.nodes = createList<Inline>();
        this.delimiters = createList<Delimiter>();
        this.brackets = createList<Bracket>();
        this.top = 0;
        this.inactive = 0;
        this.missing = new FixedArray<boolean, 4>();
        this.position = 0;
        this.text = text;
        this.references = references;
        this.notes = notes;
        this.bare = bare;
        this.quotes = typography ? new Quotes() : null;
        append<Inline>(this.nodes, new Inline(new Root()));
        append<Delimiter>(this.delimiters, new Delimiter(0, 0, 0, 0, false, false));
    }

    private create(this: mut<InlineParser>, content: owned<InlineContent>): uint32 {
        const id = count(this.nodes);
        append<Inline>(this.nodes, new Inline(move(content)));
        return id;
    }

    private attach(this: mut<InlineParser>, parent: uint32, id: uint32): void {
        const last = at(this.nodes, parent).last;
        let node: mut<Inline> = edit(this.nodes, id);
        node.parent = parent;
        node.previous = last;
        node.next = 0;
        if (last !== 0) {
            let sibling: mut<Inline> = edit(this.nodes, last);
            sibling.next = id;
        }
        let owner: mut<Inline> = edit(this.nodes, parent);
        if (last === 0) owner.first = id;
        owner.last = id;
    }

    private detach(this: mut<InlineParser>, id: uint32): void {
        const parent = at(this.nodes, id).parent;
        const previous = at(this.nodes, id).previous;
        const next = at(this.nodes, id).next;
        if (previous !== 0) {
            let node: mut<Inline> = edit(this.nodes, previous);
            node.next = next;
        }
        if (next !== 0) {
            let node: mut<Inline> = edit(this.nodes, next);
            node.previous = previous;
        }
        let owner: mut<Inline> = edit(this.nodes, parent);
        if (previous === 0) owner.first = next;
        if (next === 0) owner.last = previous;
    }

    // Puts everything between two siblings, or up to the end, into wrapper
    // and places wrapper after the first one.
    private wrap(this: mut<InlineParser>, from: uint32, to: uint32, wrapper: uint32): void {
        let current = at(this.nodes, from).next;
        while (current !== 0 && current !== to) {
            const next = at(this.nodes, current).next;
            this.detach(current);
            this.attach(wrapper, current);
            current = next;
        }
        const parent = at(this.nodes, from).parent;
        const next = at(this.nodes, from).next;
        let node: mut<Inline> = edit(this.nodes, wrapper);
        node.parent = parent;
        node.previous = from;
        node.next = next;
        let before: mut<Inline> = edit(this.nodes, from);
        before.next = wrapper;
        if (next !== 0) {
            let sibling: mut<Inline> = edit(this.nodes, next);
            sibling.previous = wrapper;
        } else {
            let owner: mut<Inline> = edit(this.nodes, parent);
            owner.last = wrapper;
        }
    }

    private write(this: mut<InlineParser>, content: owned<InlineContent>): uint32 {
        const id = this.create(move(content));
        this.attach(0, id);
        return id;
    }

    private trimLast(this: mut<InlineParser>): uint32 {
        const id = at(this.nodes, 0).last;
        if (id === 0) return 0;
        const content: borrow<InlineContent> = at(this.nodes, id).content;
        if (!is<Text>(content)) return 0;
        const text = content.text;
        let end = length(text);
        while (end > 0 && codeAt(text, end - 1) === 32) end -= 1;
        let node: mut<Inline> = edit(this.nodes, id);
        node.content = new Text(slice(text, 0, end));
        return length(text) - end;
    }

    private readCode(this: mut<InlineParser>): void {
        const run = runLength(this.text, this.position);
        const start = this.position + run;
        let i = start;
        while (true) {
            const found = find(this.text, "`", i);
            if (found === null) break;
            const other = runLength(this.text, found);
            i = found + other;
            if (other === run) {
                const content = codeText(slice(this.text, start, found));
                this.write(new CodeSpan(content));
                this.position = i;
                return;
            }
        }
        const ticks = slice(this.text, this.position, start);
        this.write(new Text(ticks));
        this.position = start;
    }

    private readDelimiter(this: mut<InlineParser>, code: uint32): void {
        const start = this.position;
        const run = runLength(this.text, start);
        const end = start + run;
        const spaceBefore = isUnicodeSpace(this.text, start, true);
        const spaceAfter = isUnicodeSpace(this.text, end, false);
        const markBefore = isPunctuation(this.text, start, true);
        const markAfter = isPunctuation(this.text, end, false);
        const left = !spaceAfter && (!markAfter || spaceBefore || markBefore);
        const right = !spaceBefore && (!markBefore || spaceAfter || markAfter);
        const marks = slice(this.text, start, end);
        const id = this.write(new Text(marks));
        this.position = end;
        if (code === 126 && run > 2) return;
        const opens = left && (code !== 95 || !right || markBefore);
        const closes = right && (code !== 95 || !left || markAfter);
        const entry = count(this.delimiters);
        const previous = this.top;
        append<Delimiter>(this.delimiters, new Delimiter(code, run, id, previous, opens, closes));
        if (previous !== 0) {
            let before: mut<Delimiter> = edit(this.delimiters, previous);
            before.next = entry;
        }
        this.top = entry;
    }

    private drop(this: mut<InlineParser>, id: uint32): void {
        const previous = at(this.delimiters, id).previous;
        const next = at(this.delimiters, id).next;
        if (previous !== 0) {
            let entry: mut<Delimiter> = edit(this.delimiters, previous);
            entry.next = next;
        }
        if (next === 0) this.top = previous;
        else {
            let entry: mut<Delimiter> = edit(this.delimiters, next);
            entry.previous = previous;
        }
    }

    private use(this: mut<InlineParser>, id: uint32, amount: uint32): boolean {
        const node = at(this.delimiters, id).node;
        const left = at(this.delimiters, id).left - amount;
        let entry: mut<Delimiter> = edit(this.delimiters, id);
        entry.left = left;
        const content: borrow<InlineContent> = at(this.nodes, node).content;
        const text = is<Text>(content) ? slice(content.text, 0, left) : "";
        let inline: mut<Inline> = edit(this.nodes, node);
        inline.content = new Text(text);
        if (left !== 0) return false;
        this.detach(node);
        this.drop(id);
        return true;
    }

    private findOpener(closer: uint32, bottom: uint32, limit: uint32): uint32 {
        const end = at(this.delimiters, closer);
        let id = end.previous;
        while (id !== 0 && id !== bottom && id !== limit) {
            const entry = at(this.delimiters, id);
            const odd = (end.opens || entry.closes) && end.original % 3 !== 0 && (entry.original + end.original) % 3 === 0;
            if (entry.code === end.code && entry.opens && (end.code === 126 ? entry.left === end.left : !odd)) return id;
            id = entry.previous;
        }
        return 0;
    }

    private pair(this: mut<InlineParser>, bottom: uint32): void {
        let limits = new FixedArray<uint32, 18>();
        for (let i: uint32 = 0; i < 18; i += 1) limits[i] = bottom;
        let closer = this.top;
        while (closer !== 0 && at(this.delimiters, closer).previous !== bottom) closer = at(this.delimiters, closer).previous;
        while (closer !== 0) {
            const next = at(this.delimiters, closer).next;
            if (!at(this.delimiters, closer).closes) {
                closer = next;
                continue;
            }
            const code = at(this.delimiters, closer).code;
            const group: uint32 = code === 42 ? 0 : code === 95 ? 6 : 12;
            const slot = group + (at(this.delimiters, closer).opens ? uint32(3) : uint32(0)) + at(this.delimiters, closer).original % 3;
            const opener = this.findOpener(closer, bottom, limits[slot]);
            if (opener === 0) {
                limits[slot] = at(this.delimiters, closer).previous;
                if (!at(this.delimiters, closer).opens) this.drop(closer);
                closer = next;
                continue;
            }
            const first = at(this.delimiters, opener).left;
            const second = at(this.delimiters, closer).left;
            const amount: uint32 = code === 126 ? first : first >= 2 && second >= 2 ? 2 : 1;
            const wrapper = this.create(markOf(code, amount));
            const from = at(this.delimiters, opener).node;
            const to = at(this.delimiters, closer).node;
            this.wrap(from, to, wrapper);
            let between = at(this.delimiters, closer).previous;
            while (between !== opener) {
                const previous = at(this.delimiters, between).previous;
                this.drop(between);
                between = previous;
            }
            this.use(opener, amount);
            if (this.use(closer, amount)) closer = next;
        }
        while (this.top !== bottom && this.top !== 0) {
            const last = this.top;
            this.drop(last);
        }
    }

    private open(this: mut<InlineParser>, image: boolean): void {
        const width: uint32 = image ? 2 : 1;
        const start = this.position;
        const id = this.write(new Text(image ? "![" : "["));
        const total = count(this.brackets);
        if (total !== 0) {
            let outer: mut<Bracket> = edit(this.brackets, total - 1);
            outer.nested = true;
        }
        if (this.inactive > total) this.inactive = total;
        this.position = start + width;
        append<Bracket>(this.brackets, new Bracket(id, this.top, start + width, image));
    }

    private link(this: mut<InlineParser>, bracket: Bracket, url: string, title: string, end: uint32): void {
        const address = encodeUrl(url);
        const wrapper = this.create(bracket.image ? imageTo(address, title) : linkTo(address, title));
        this.wrap(bracket.node, 0, wrapper);
        this.pair(bracket.delimiter);
        this.detach(bracket.node);
        pop(this.brackets);
        this.position = end;
        if (!bracket.image) this.inactive = count(this.brackets);
    }

    private linkInline(this: mut<InlineParser>, bracket: Bracket): boolean {
        const text = this.text;
        if (codeAt(text, this.position + 1) !== 40) return false;
        const from = skipWhite(text, this.position + 2);
        const to = scanDestination(text, from);
        if (to === null) return false;
        const url = destination(text, from, to);
        let title = "";
        let end = skipWhite(text, to);
        if (end > to) {
            const close = scanTitle(text, end);
            if (close !== null) {
                title = unescape(slice(text, end + 1, close - 1));
                end = skipWhite(text, close);
            }
        }
        if (codeAt(text, end) !== 41) return false;
        this.link(bracket, url, title, end + 1);
        return true;
    }

    private linkReference(this: mut<InlineParser>, bracket: Bracket): boolean {
        const text = this.text;
        const after = this.position + 1;
        const full = scanLabel(text, after);
        let label = slice(text, bracket.position, this.position);
        let end = after;
        if (full !== null) {
            label = slice(text, after + 1, full - 1);
            end = full;
        } else {
            if (bracket.nested) return false;
            if (codeAt(text, after) === 91 && codeAt(text, after + 1) === 93) end = after + 2;
        }
        const found = this.references.find(label);
        if (found === null) return false;
        const target = this.references.at(found);
        this.link(bracket, target.url, target.title, end);
        return true;
    }

    private close(this: mut<InlineParser>): void {
        const total = count(this.brackets);
        if (total !== 0) {
            const bracket = at(this.brackets, total - 1);
            const copied: Bracket = bracket;
            const active = copied.image || total > this.inactive;
            if (active && (this.linkInline(copied) || this.linkReference(copied))) return;
            pop(this.brackets);
        }
        this.write(new Text("]"));
        this.position += 1;
    }

    private autolink(this: mut<InlineParser>): boolean {
        const text = this.text;
        const start = this.position + 1;
        const end = find(text, ">", start);
        if (end === null || !isLetter(codeAt(text, start)) && !isDigit(codeAt(text, start))) return false;
        const content = slice(text, start, end);
        let i: uint32 = 0;
        while (isLetter(codeAt(content, i)) || isDigit(codeAt(content, i)) || codeAt(content, i) === 43
            || codeAt(content, i) === 46 || codeAt(content, i) === 45) i += 1;
        const uri = codeAt(content, i) === 58 && i >= 2 && i <= 32 && isLetter(codeAt(content, 0));
        if (!uri && !isMail(content)) return false;
        for (let n: uint32 = 0; n < length(content); n += 1) if (codeAt(content, n) <= 32 || codeAt(content, n) === 60) return false;
        let url = builder();
        if (!uri) put(url, "mailto:");
        put(url, content);
        const id = this.create(new Link(encodeUrl(finish(url)), ""));
        this.attach(0, id);
        const label = this.create(new Text(content));
        this.attach(id, label);
        this.position = end + 1;
        return true;
    }

    // Once a closing mark is missing it is missing for the rest of the text.
    private tag(this: mut<InlineParser>): uint32 | null {
        const text = this.text;
        const start = this.position;
        const next = codeAt(text, start + 1);
        if (next !== 33 && next !== 63) return scanTag(text, start);
        const third = codeAt(text, start + 2);
        const kind: uint32 = next === 63 ? 0 : third === 45 ? 1 : third === 91 ? 2 : 3;
        if (this.missing[kind]) return null;
        const end = scanTag(text, start);
        const opens = kind !== 1 || codeAt(text, start + 3) === 45;
        if (end === null && opens && (kind !== 2 || startsAt(text, "<![CDATA[", start)) && (kind !== 3 || isLetter(third))) this.missing[kind] = true;
        return end;
    }

    // `[^name]` refers to a note if the document has one with this name.
    private noteMark(this: mut<InlineParser>): boolean {
        const end = find(this.text, "]", this.position);
        if (end === null) return false;
        const note = this.notes.find(slice(this.text, this.position + 2, end));
        if (note === null) return false;
        this.write(new NoteMark(note));
        this.position = end + 1;
        return true;
    }

    // Where the plain text ends that is being read.
    private stops(position: uint32): boolean {
        const code = codeAt(this.text, position);
        if (isSpecial(code) || (this.quotes !== null && isTypographic(code))) return true;
        const before = codeAt(this.text, position - 1);
        return this.bare && (isWhite(before) || before === 40) && count(this.brackets) === 0 && bareLink(this.text, position) !== null;
    }

    private bareLink(this: mut<InlineParser>): boolean {
        if (!this.bare || count(this.brackets) !== 0) return false;
        const found = bareLink(this.text, this.position);
        if (found === null) return false;
        const shown = slice(this.text, this.position, found.end);
        const id = this.write(new Link(found.address, ""));
        const label = this.create(new Text(shown));
        this.attach(id, label);
        this.position = found.end;
        return true;
    }

    private typeset(this: mut<InlineParser>, code: uint32): boolean {
        if (this.quotes === null || !isTypographic(code)) return false;
        const found = this.quotes.read(this.text, this.position);
        if (found === null) return false;
        this.write(new Character(found.html));
        this.position += found.length;
        return true;
    }

    private step(this: mut<InlineParser>): void {
        const text = this.text;
        const start = this.position;
        const code = codeAt(text, start);
        if (this.bareLink() || this.typeset(code)) return;
        if (code === 10) {
            const spaces = this.trimLast();
            this.write(spaces >= 2 ? hardBreak() : softBreak());
            this.position = start + 1;
            while (codeAt(text, this.position) === 32) this.position += 1;
        } else if (code === 92) {
            const next = codeAt(text, start + 1);
            if (next === 10) {
                this.write(new HardBreak());
                this.position = start + 2;
                while (codeAt(text, this.position) === 32) this.position += 1;
            } else {
                const escaped = isMark(next);
                this.write(new Text(escaped ? slice(text, start + 1, start + 2) : "\\"));
                this.position = escaped ? start + 2 : start + 1;
            }
        } else if (code === 96) this.readCode();
        else if (code === 42 || code === 95 || code === 126) this.readDelimiter(code);
        else if (code === 91 && codeAt(text, start + 1) === 94 && this.noteMark()) return;
        else if (code === 91) this.open(false);
        else if (code === 33 && codeAt(text, start + 1) === 91) this.open(true);
        else if (code === 93) this.close();
        else if (code === 60) {
            if (this.autolink()) return;
            const end = this.tag();
            if (end === null) {
                this.write(new Text("<"));
                this.position = start + 1;
            } else {
                this.write(new Element(slice(text, start, end)));
                this.position = end;
            }
        } else if (code === 38) {
            const end = scanEntity(text, start);
            this.write(new Text(end === null ? "&" : entityText(text, start, end)));
            this.position = end ?? start + 1;
        } else {
            let end = start + 1;
            while (end < length(text) && !this.stops(end)) end += 1;
            this.write(new Text(slice(text, start, end)));
            this.position = end;
        }
    }

    parse(this: mut<InlineParser>): void {
        while (this.position < length(this.text)) this.step();
        this.pair(0);
    }
}

function isMail(text: string): boolean {
    const at = find(text, "@", 0);
    if (at === null) return false;
    if (at === 0) return false;
    for (let i: uint32 = 0; i < at; i += 1) {
        const code = codeAt(text, i);
        if (!isLetter(code) && !isDigit(code) && find(".!#$%&'*+/=?^_`{|}~-", slice(text, i, i + 1), 0) === null) return false;
    }
    let label: uint32 = 0;
    for (let i = at + 1; i <= length(text); i += 1) {
        const code = codeAt(text, i);
        if (isLetter(code) || isDigit(code)) label += 1;
        else if (code === 45 && label !== 0) label += 1;
        else if ((code === 46 || i === length(text)) && label !== 0 && label <= 63 && codeAt(text, i - 1) !== 45) label = 0;
        else return false;
    }
    return true;
}
