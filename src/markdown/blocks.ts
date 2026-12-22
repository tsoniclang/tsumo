import { isBlank, isDigit, isLetter, isWhite, runLength, skipBlank, trimEnd } from "../characters.js";
import { append, at, count, createList, edit, type List } from "../native/list.js";
import { type Builder, builder, codeAt, find, finish, length, lower, put, slice, startsAt, truncate } from "../native/text.js";
import { isNoteLabel, Notes } from "./notes.js";
import { References } from "./references.js";
import { scanElement, unescape } from "./scan.js";
import { cellCount, isDelimiterRow } from "./tables.js";

// What a block is. The text of a block and its place in the tree are in Block.
export class Whole {}
export class Quote {}
export class ListBlock {
    readonly mark: uint32;          // the character of its marks
    readonly ordered: boolean;
    readonly start: uint32;
    tight: boolean;                 // no blank line between its items

    constructor(marker: Marker) {
        this.mark = marker.code;
        this.ordered = marker.ordered;
        this.start = marker.start;
        this.tight = true;
    }
}
export class Item {
    readonly width: uint32;         // the columns that the lines of the item leave free
    constructor(width: uint32) { this.width = width; }
}
export class Note {
    readonly label: string;
    constructor(label: string) { this.label = label; }
}
// A list of terms and what they mean, as in `Term` and then `: Meaning`.
export class Terms {}
export class Term {}
export class Meaning {
    readonly width: uint32;
    readonly tight: boolean;
    constructor(width: uint32, tight: boolean) { this.width = width; this.tight = tight; }
}
export class Paragraph {}
export class Heading {
    readonly level: uint32;
    constructor(level: uint32) { this.level = level; }
}
export class Fenced {
    readonly mark: uint32;
    readonly size: uint32;
    readonly indent: uint32;
    info: string;

    constructor(mark: uint32, size: uint32, indent: uint32) {
        this.mark = mark;
        this.size = size;
        this.indent = indent;
        this.info = "";
    }
}
export class Indented {}
export class Markup {
    readonly form: uint32;          // the number of its start condition in CommonMark
    constructor(form: uint32) { this.form = form; }
}
export class Rule {}
export class Grid {}
export class Nothing {}
export type Content = Whole | Quote | ListBlock | Item | Note | Terms | Term | Meaning | Paragraph | Heading | Fenced | Indented | Markup | Rule | Grid | Nothing;

// Blocks refer to each other by position. Zero is the document, which is
// never a child, so a zero link means that there is no such block.
export class Block {
    content: Content;
    parent: uint32;
    first: uint32;
    last: uint32;
    next: uint32;
    open: boolean;
    endsBlank: boolean;
    text: Builder;
    readonly line: uint32;

    constructor(content: owned<Content>, parent: uint32, line: uint32) {
        this.content = move(content);
        this.parent = parent;
        this.first = 0;
        this.last = 0;
        this.next = 0;
        this.open = true;
        this.endsBlank = false;
        this.text = builder();
        this.line = line;
    }
}

function holdsBlocks(content: Content): boolean {
    return is<Whole>(content) || is<Quote>(content) || is<Item>(content) || is<Note>(content) || is<Meaning>(content);
}

function holdsLines(content: Content): boolean {
    return is<Fenced>(content) || is<Indented>(content) || is<Markup>(content);
}

class Marker implements ImplicitlyCopyable {
    readonly code: uint32;
    readonly length: uint32;
    readonly start: uint32;
    readonly ordered: boolean;
    constructor(code: uint32, length: uint32, start: uint32, ordered: boolean) {
        this.code = code;
        this.length = length;
        this.start = start;
        this.ordered = ordered;
    }
}

// What a line means for a block: it goes on, it ended before the line, or it
// used the whole line. For new blocks: none starts, a container starts, or
// one starts that takes the rest of the line itself.
class Step implements ImplicitlyCopyable {
    private readonly code: uint32;
    constructor(code: uint32) { this.code = code; }
    same(other: Step): boolean { return this.code === other.code; }
}
const goesOn = new Step(0);
const ended = new Step(1);
const lineUsed = new Step(2);
const noStart = new Step(3);
const container = new Step(4);
const leaf = new Step(5);

const htmlNames: string = " address article aside base basefont blockquote body caption center col colgroup dd details dialog dir div dl dt fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 head header hr html iframe legend li link main menu menuitem nav noframes ol optgroup option p param search section summary table tbody td tfoot th thead title tr track ul ";

function htmlName(line: string, start: uint32): string {
    let end = start;
    while (isLetter(codeAt(line, end)) || isDigit(codeAt(line, end))) end += 1;
    return lower(slice(line, start, end));
}

function named(names: string, name: string): boolean {
    let part = builder();
    put(part, " ");
    put(part, name);
    put(part, " ");
    return name !== "" && find(names, finish(part), 0) !== null;
}

function htmlKind(line: string, start: uint32, interrupts: boolean): uint32 {
    if (codeAt(line, start) !== 60) return 0;
    if (startsAt(line, "<!--", start)) return 2;
    if (startsAt(line, "<?", start)) return 3;
    if (startsAt(line, "<![CDATA[", start)) return 5;
    if (startsAt(line, "<!", start) && isLetter(codeAt(line, start + 2))) return 4;
    const closing = codeAt(line, start + 1) === 47;
    const nameStart = closing ? start + 2 : start + 1;
    const name = htmlName(line, nameStart);
    const next = nameStart + length(name);
    const code = codeAt(line, next);
    const ends = next === length(line) || isWhite(code) || code === 62;
    if (!closing && ends && named(" script pre style textarea ", name)) return 1;
    if ((ends || startsAt(line, "/>", next)) && named(htmlNames, name)) return 6;
    if (interrupts) return 0;
    const end = scanElement(line, start);
    if (end === null) return 0;
    return skipBlank(line, end) === length(line) ? 7 : 0;
}

function htmlEnds(kind: uint32, line: string): boolean {
    if (kind === 1) {
        const text = lower(line);
        return find(text, "</script>", 0) !== null || find(text, "</pre>", 0) !== null
            || find(text, "</style>", 0) !== null || find(text, "</textarea>", 0) !== null;
    }
    if (kind === 2) return find(line, "-->", 0) !== null;
    if (kind === 3) return find(line, "?>", 0) !== null;
    if (kind === 4) return find(line, ">", 0) !== null;
    return kind === 5 && find(line, "]]>", 0) !== null;
}

function isRule(line: string, start: uint32): boolean {
    const code = codeAt(line, start);
    if (code !== 42 && code !== 45 && code !== 95) return false;
    let marks: uint32 = 0;
    for (let i = start; i < length(line); i += 1) {
        if (codeAt(line, i) === code) marks += 1;
        else if (!isBlank(codeAt(line, i))) return false;
    }
    return marks >= 3;
}

function setextLevel(line: string, start: uint32): uint32 {
    const code = codeAt(line, start);
    if (code !== 61 && code !== 45) return 0;
    if (skipBlank(line, start + runLength(line, start)) !== length(line)) return 0;
    return code === 61 ? 1 : 2;
}

function fenceLength(line: string, start: uint32): uint32 {
    const code = codeAt(line, start);
    if (code !== 96 && code !== 126) return 0;
    const run = runLength(line, start);
    if (run < 3 || (code === 96 && find(line, "`", start + run) !== null)) return 0;
    return run;
}

function listMarker(line: string, start: uint32): Marker | null {
    const code = codeAt(line, start);
    if (code === 42 || code === 43 || code === 45) return new Marker(code, 1, 0, false);
    let i = start;
    let number: uint32 = 0;
    while (isDigit(codeAt(line, i)) && i - start < 9) {
        number = number * 10 + codeAt(line, i) - 48;
        i += 1;
    }
    const end = codeAt(line, i);
    if (i === start || (end !== 46 && end !== 41)) return null;
    return new Marker(end, i + 1 - start, number, true);
}

function headingText(line: string, start: uint32): string {
    const from = skipBlank(line, start);
    const end = trimEnd(line, from);
    let stop = end;
    while (stop > from && codeAt(line, stop - 1) === 35) stop -= 1;
    if (stop === from) return "";
    if (stop === end || !isBlank(codeAt(line, stop - 1))) return slice(line, from, end);
    return slice(line, from, trimEnd(slice(line, 0, stop), from));
}

function lastLine(text: string): uint32 {
    let i = length(text) - 1;
    while (i > 0 && codeAt(text, i - 1) !== 10) i -= 1;
    return i;
}

export class BlockParser {
    blocks: List<Block>;
    references: References;
    notes: Notes;
    private tip: uint32;
    private oldTip: uint32;
    private matched: uint32;
    private closed: boolean;
    private line: string;
    private number: uint32;
    private offset: uint32;
    private column: uint32;
    private partialTab: boolean;
    private next: uint32;
    private nextColumn: uint32;
    private indent: uint32;
    private blank: boolean;
    private blankBefore: boolean;   // the line before this one was blank
    private readonly terms: boolean;

    constructor(notes: boolean) {
        this.blocks = createList<Block>();
        this.references = new References();
        this.notes = new Notes(notes);
        this.tip = 0;
        this.oldTip = 0;
        this.matched = 0;
        this.closed = true;
        this.line = "";
        this.number = 0;
        this.offset = 0;
        this.column = 0;
        this.partialTab = false;
        this.next = 0;
        this.nextColumn = 0;
        this.indent = 0;
        this.blank = false;
        this.blankBefore = false;
        this.terms = notes;
        append<Block>(this.blocks, new Block(new Whole(), 0, 0));
    }

    private content(id: uint32): borrow<Content, this> { return at(this.blocks, id).content; }
    private peek(): uint32 { return codeAt(this.line, this.next); }

    private look(this: mut<BlockParser>): void {
        let i = this.offset;
        let column = this.column;
        while (isBlank(codeAt(this.line, i))) {
            column = codeAt(this.line, i) === 9 ? column + 4 - column % 4 : column + 1;
            i += 1;
        }
        this.next = i;
        this.nextColumn = column;
        this.indent = column - this.column;
        this.blank = i === length(this.line);
    }

    private advance(this: mut<BlockParser>, amount: uint32, columns: boolean): void {
        let left = amount;
        while (left > 0 && this.offset < length(this.line)) {
            if (codeAt(this.line, this.offset) !== 9) {
                this.partialTab = false;
                this.offset += 1;
                this.column += 1;
                left -= 1;
                continue;
            }
            const width = 4 - this.column % 4;
            this.partialTab = columns && width > left;
            const step = this.partialTab ? left : width;
            this.column += step;
            if (!this.partialTab) this.offset += 1;
            left -= columns ? step : uint32(1);
        }
    }

    private skipIndent(this: mut<BlockParser>): void {
        this.offset = this.next;
        this.column = this.nextColumn;
        this.partialTab = false;
    }

    private addLine(this: mut<BlockParser>): void {
        const id = this.tip;
        const line = this.line;
        let start = this.offset;
        let spaces: uint32 = 0;
        if (this.partialTab) {
            start += 1;
            spaces = 4 - this.column % 4;
        }
        let block: mut<Block> = edit(this.blocks, id);
        for (let i: uint32 = 0; i < spaces; i += 1) put(block.text, " ");
        put(block.text, slice(line, start, length(line)));
        put(block.text, "\n");
    }

    private holds(id: uint32, inner: Content): boolean {
        const outer = this.content(id);
        if (is<Item>(inner)) return is<ListBlock>(outer);
        if (is<Term>(inner) || is<Meaning>(inner)) return is<Terms>(outer);
        return holdsBlocks(outer);
    }

    private add(this: mut<BlockParser>, content: owned<Content>): uint32 {
        while (!this.holds(this.tip, content)) {
            const inner = this.tip;
            this.finalize(inner);
        }
        const id = count(this.blocks);
        const parent = this.tip;
        append<Block>(this.blocks, new Block(move(content), parent, this.number));
        const previous = at(this.blocks, parent).last;
        if (previous !== 0) {
            let sibling: mut<Block> = edit(this.blocks, previous);
            sibling.next = id;
        }
        let owner: mut<Block> = edit(this.blocks, parent);
        if (previous === 0) owner.first = id;
        owner.last = id;
        this.tip = id;
        return id;
    }

    private closeUnmatched(this: mut<BlockParser>): void {
        while (!this.closed && this.oldTip !== this.matched) {
            const last = this.oldTip;
            const parent = at(this.blocks, last).parent;
            this.finalize(last);
            this.oldTip = parent;
        }
        this.closed = true;
    }

    // Moves link definitions out of the front of a paragraph.
    private define(this: mut<BlockParser>, id: uint32): boolean {
        const text = finish(at(this.blocks, id).text);
        let start: uint32 = 0;
        while (codeAt(text, start) === 91) {
            const end = this.references.define(text, start);
            if (end === null) break;
            start = end;
        }
        if (start !== 0) {
            let block: mut<Block> = edit(this.blocks, id);
            truncate(block.text, 0);
            put(block.text, slice(text, start, length(text)));
        }
        return trimEnd(text, start) > start;
    }

    private endsBlank(id: uint32): boolean {
        let current = id;
        while (current !== 0) {
            const block = at(this.blocks, current);
            if (block.endsBlank) return true;
            if (!is<ListBlock>(block.content) && !is<Item>(block.content)) return false;
            current = block.last;
        }
        return false;
    }

    private isTight(id: uint32): boolean {
        let item = at(this.blocks, id).first;
        while (item !== 0) {
            const following = at(this.blocks, item).next;
            if (following !== 0 && this.endsBlank(item)) return false;
            let child = at(this.blocks, item).first;
            while (child !== 0) {
                const sibling = at(this.blocks, child).next;
                if ((following !== 0 || sibling !== 0) && this.endsBlank(child)) return false;
                child = sibling;
            }
            item = following;
        }
        return true;
    }

    // The first line after a fence is its info text.
    private finishFenced(this: mut<BlockParser>, id: uint32): void {
        const text = finish(at(this.blocks, id).text);
        const end = find(text, "\n", 0) ?? 0;
        const from = skipBlank(text, 0);
        const info = unescape(slice(text, from, trimEnd(slice(text, 0, end), from)));
        let block: mut<Block> = edit(this.blocks, id);
        if (is<Fenced>(block.content)) block.content.info = info;
        truncate(block.text, 0);
        put(block.text, slice(text, end + 1, length(text)));
    }

    // Blank lines at the end do not belong to indented code.
    private finishIndented(this: mut<BlockParser>, id: uint32): void {
        const text = finish(at(this.blocks, id).text);
        let end = length(text);
        while (end > 0) {
            const start = lastLine(slice(text, 0, end));
            if (skipBlank(text, start) !== end - 1) break;
            end = start;
        }
        let block: mut<Block> = edit(this.blocks, id);
        truncate(block.text, end);
    }

    private replace(this: mut<BlockParser>, id: uint32, content: owned<Content>): void {
        let block: mut<Block> = edit(this.blocks, id);
        block.content = move(content);
    }

    private finalize(this: mut<BlockParser>, id: uint32): void {
        const parent = at(this.blocks, id).parent;
        let block: mut<Block> = edit(this.blocks, id);
        block.open = false;
        if (is<Paragraph>(this.content(id))) {
            if (!this.define(id)) this.replace(id, new Nothing());
        } else if (is<Fenced>(this.content(id))) this.finishFenced(id);
        else if (is<Indented>(this.content(id))) this.finishIndented(id);
        else if (is<ListBlock>(this.content(id))) {
            const tight = this.isTight(id);
            let list: mut<Block> = edit(this.blocks, id);
            if (is<ListBlock>(list.content)) list.content.tight = tight;
        }
        this.tip = parent;
    }

    // Goes on with the lines that are indented enough.
    private resumeInner(this: mut<BlockParser>, id: uint32, width: uint32, emptyGoesOn: boolean): Step {
        if (this.blank) {
            if (!emptyGoesOn && at(this.blocks, id).first === 0) return ended;
            this.skipIndent();
        } else if (this.indent >= width) this.advance(width, true);
        else return ended;
        return goesOn;
    }

    private resumeFenced(this: mut<BlockParser>, id: uint32, mark: uint32, size: uint32, indent: uint32): Step {
        if (this.indent <= 3 && this.peek() === mark) {
            const run = runLength(this.line, this.next);
            if (run >= size && skipBlank(this.line, this.next + run) === length(this.line)) {
                this.finalize(id);
                return lineUsed;
            }
        }
        for (let i: uint32 = 0; i < indent && isBlank(codeAt(this.line, this.offset)); i += 1) this.advance(1, true);
        return goesOn;
    }

    private resume(this: mut<BlockParser>, id: uint32): Step {
        const content = this.content(id);
        if (is<ListBlock>(content) || is<Terms>(content)) return goesOn;
        if (is<Meaning>(content)) {
            const width = content.width;
            return this.resumeInner(id, width, false);
        }
        if (is<Quote>(content)) {
            if (this.indent > 3 || this.peek() !== 62) return ended;
            this.takeQuote();
            return goesOn;
        }
        if (is<Item>(content)) {
            const width = content.width;
            return this.resumeInner(id, width, false);
        }
        if (is<Note>(content)) return this.resumeInner(id, 4, true);
        if (is<Fenced>(content)) {
            const mark = content.mark;
            const size = content.size;
            const indent = content.indent;
            return this.resumeFenced(id, mark, size, indent);
        }
        if (is<Indented>(content)) {
            if (this.indent < 4) return this.resumeInner(id, 4, true);
            this.advance(4, true);
            return goesOn;
        }
        if (is<Markup>(content)) return this.blank && content.form >= 6 ? ended : goesOn;
        if (is<Paragraph>(content) || is<Grid>(content)) return this.blank ? ended : goesOn;
        return ended;
    }

    private takeQuote(this: mut<BlockParser>): void {
        this.skipIndent();
        this.advance(1, false);
        if (isBlank(codeAt(this.line, this.offset))) this.advance(1, true);
    }

    private startList(this: mut<BlockParser>, outer: uint32): Step {
        const marker = listMarker(this.line, this.next);
        if (marker === null) return noStart;
        const after = this.next + marker.length;
        if (after < length(this.line) && !isBlank(codeAt(this.line, after))) return noStart;
        if (is<Paragraph>(this.content(outer))
            && ((marker.ordered && marker.start !== 1) || skipBlank(this.line, after) === length(this.line))) return noStart;
        const offset = this.indent;
        this.skipIndent();
        this.advance(marker.length, true);
        const column = this.column;
        const start = this.offset;
        const partial = this.partialTab;
        this.advance(1, true);
        while (this.column - column < 5 && isBlank(codeAt(this.line, this.offset))) this.advance(1, true);
        const spaces = this.column - column;
        let padding = marker.length + spaces;
        if (spaces >= 5 || spaces < 1 || this.offset >= length(this.line)) {
            padding = marker.length + 1;
            this.column = column;
            this.offset = start;
            this.partialTab = partial;
            if (isBlank(codeAt(this.line, start))) this.advance(1, true);
        }
        this.closeUnmatched();
        const last = this.content(this.tip);
        if (!is<ListBlock>(last) || last.mark !== marker.code) this.add(new ListBlock(marker));
        this.add(new Item(offset + padding));
        return container;
    }

    // Turns the paragraph before a meaning into its terms, one on each line.
    private makeTerms(this: mut<BlockParser>, paragraph: uint32): void {
        const text = finish(at(this.blocks, paragraph).text);
        this.replace(paragraph, new Terms());
        let block: mut<Block> = edit(this.blocks, paragraph);
        truncate(block.text, 0);
        block.open = true;
        this.tip = paragraph;
        let start: uint32 = 0;
        while (start < length(text)) {
            const end = find(text, "\n", start) ?? length(text);
            const id = this.add(new Term());
            let term: mut<Block> = edit(this.blocks, id);
            put(term.text, slice(text, start, end));
            this.finalize(id);
            start = end + 1;
        }
    }

    // `: text` after a paragraph or another meaning says what a term means.
    private startMeaning(this: mut<BlockParser>, outer: uint32): Step {
        const start = this.next;
        if (this.indent > 2 || this.peek() !== 58 || !isBlank(codeAt(this.line, start + 1))) return noStart;
        const last = is<Paragraph>(this.content(outer)) || is<Terms>(this.content(outer)) ? outer : at(this.blocks, outer).last;
        if (last === 0) return noStart;
        const paragraph = is<Paragraph>(this.content(last));
        if (!paragraph && !is<Terms>(this.content(last))) return noStart;
        const tight = !at(this.blocks, last).endsBlank && !this.blankBefore;
        this.closeUnmatched();
        if (paragraph) {
            if (at(this.blocks, last).open) this.finalize(last);
            this.makeTerms(last);
        } else this.reopen(last);
        const column = this.column + this.indent;
        this.skipIndent();
        this.advance(1, false);
        this.look();
        const width = this.indent < 5 ? this.indent : uint32(1);
        this.advance(width, true);
        const space = this.column - column;
        this.add(new Meaning(space, tight));
        return container;
    }

    private reopen(this: mut<BlockParser>, id: uint32): void {
        let block: mut<Block> = edit(this.blocks, id);
        block.open = true;
        this.tip = id;
    }

    // `[^name]: text` starts the text of a note.
    private startNote(this: mut<BlockParser>): Step {
        if (this.peek() !== 91 || codeAt(this.line, this.next + 1) !== 94) return noStart;
        const end = find(this.line, "]:", this.next);
        if (end === null || end === this.next + 2) return noStart;
        const label = slice(this.line, this.next + 2, end);
        if (!isNoteLabel(label) || !this.notes.define(label, count(this.blocks))) return noStart;
        this.closeUnmatched();
        while (this.tip !== 0) {
            const last = this.tip;
            this.finalize(last);
        }
        this.add(new Note(label));
        this.offset = end + 2;
        this.column = end + 2;
        this.partialTab = false;
        return container;
    }

    private startTable(this: mut<BlockParser>, outer: uint32): Step {
        if (!isDelimiterRow(this.line, this.next)) return noStart;
        const text = finish(at(this.blocks, outer).text);
        const start = lastLine(text);
        const header = slice(text, start, length(text) - 1);
        if (cellCount(header) !== cellCount(this.line)) return noStart;
        this.closeUnmatched();
        let paragraph: mut<Block> = edit(this.blocks, outer);
        truncate(paragraph.text, start);
        const id = this.add(new Grid());
        let table: mut<Block> = edit(this.blocks, id);
        put(table.text, header);
        put(table.text, "\n");
        this.skipIndent();
        this.addLine();
        this.offset = length(this.line);
        return leaf;
    }

    private start(this: mut<BlockParser>, outer: uint32): Step {
        const paragraph = is<Paragraph>(this.content(outer));
        if (this.indent > 3) {
            if (is<Paragraph>(this.content(this.tip)) || this.blank) return noStart;
            this.advance(4, true);
            this.closeUnmatched();
            this.add(new Indented());
            return leaf;
        }
        const code = this.peek();
        if (code === 62) {
            this.takeQuote();
            this.closeUnmatched();
            this.add(new Quote());
            return container;
        }
        if (code === 35) {
            const level = runLength(this.line, this.next);
            const after = this.next + level;
            if (level <= 6 && (after === length(this.line) || isBlank(codeAt(this.line, after)))) {
                const text = headingText(this.line, after);
                this.closeUnmatched();
                const id = this.add(new Heading(level));
                let heading: mut<Block> = edit(this.blocks, id);
                put(heading.text, text);
                this.offset = length(this.line);
                return leaf;
            }
        }
        const fence = fenceLength(this.line, this.next);
        if (fence !== 0) {
            const indent = this.indent;
            this.closeUnmatched();
            this.add(new Fenced(code, fence, indent));
            this.skipIndent();
            this.advance(fence, false);
            return leaf;
        }
        const html = htmlKind(this.line, this.next, paragraph || (!this.closed && !this.blank && is<Paragraph>(this.content(this.tip))));
        if (html !== 0) {
            this.closeUnmatched();
            this.add(new Markup(html));
            return leaf;
        }
        if (paragraph) {
            const table = this.startTable(outer);
            if (!table.same(noStart)) return table;
            const level = setextLevel(this.line, this.next);
            if (level !== 0 && this.define(outer)) {
                this.closeUnmatched();
                this.replace(outer, new Heading(level));
                this.offset = length(this.line);
                return leaf;
            }
        }
        if (isRule(this.line, this.next)) {
            this.closeUnmatched();
            this.add(new Rule());
            this.offset = length(this.line);
            return leaf;
        }
        const note = this.notes.enabled ? this.startNote() : noStart;
        if (!note.same(noStart)) return note;
        const meaning = this.terms ? this.startMeaning(outer) : noStart;
        return meaning.same(noStart) ? this.startList(outer) : meaning;
    }

    private noteBlank(this: mut<BlockParser>, id: uint32): void {
        const last = at(this.blocks, id).last;
        if (this.blank && last !== 0) {
            let child: mut<Block> = edit(this.blocks, last);
            child.endsBlank = true;
        }
        const block = at(this.blocks, id);
        const ends = this.blank && !(is<Quote>(block.content) || is<Fenced>(block.content)
            || (is<Item>(block.content) && block.first === 0 && block.line === this.number));
        let current = id;
        while (current !== 0) {
            const parent = at(this.blocks, current).parent;
            let entry: mut<Block> = edit(this.blocks, current);
            entry.endsBlank = ends;
            current = parent;
        }
    }

    read(this: mut<BlockParser>, line: string): void {
        this.line = line;
        this.blankBefore = this.blank;
        this.number += 1;
        this.offset = 0;
        this.column = 0;
        this.partialTab = false;
        this.oldTip = this.tip;
        let current: uint32 = 0;
        while (true) {
            const last = at(this.blocks, current).last;
            if (last === 0 || !at(this.blocks, last).open) break;
            this.look();
            const result = this.resume(last);
            if (result.same(lineUsed)) return;
            if (result.same(ended)) break;
            current = last;
        }
        this.closed = current === this.oldTip;
        this.matched = current;
        let fixed = holdsLines(this.content(current));
        this.look();
        while (!fixed) {
            this.look();
            const result = this.start(current);
            if (result.same(noStart)) {
                this.skipIndent();
                break;
            }
            current = this.tip;
            fixed = result.same(leaf);
        }
        if (!this.closed && !this.blank && is<Paragraph>(this.content(this.tip))) {
            this.addLine();
            return;
        }
        this.closeUnmatched();
        this.noteBlank(current);
        const rest = this.offset < length(line);
        const content = this.content(current);
        const form: uint32 = is<Markup>(content) ? content.form : 0;
        if (holdsLines(content) || is<Paragraph>(content) || (rest && is<Grid>(content))) {
            this.addLine();
            if (form !== 0 && htmlEnds(form, slice(line, this.offset, length(line)))) this.finalize(current);
        } else if (rest && !this.blank) {
            this.add(new Paragraph());
            this.skipIndent();
            this.addLine();
        }
    }

    end(this: mut<BlockParser>): void {
        while (this.tip !== 0) {
            const last = this.tip;
            this.finalize(last);
        }
    }
}
