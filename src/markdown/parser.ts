// The reading of a Markdown document, line by line, into a tree of blocks.
import { isBlank, runLength, skipBlank } from "../text/characters";
import {
    Content, Fenced, Grid, Heading, holdsLines, Indented, Item, ListBlock, Markup, Meaning, Note,
    Paragraph, Quote, Rule, Term, Terms
} from "./blocks";
import { Cursor } from "./cursor";
import { htmlEnds, htmlKind } from "./markup";
import { isNoteLabel, Notes } from "./notes";
import { fenceLength, headingText, isRule, lastLine, listMarker, setextLevel } from "./starts";
import { cellCount, isDelimiterRow } from "./tables";
import { Tree } from "./tree";

function forward(at: Position, count: uint32): Position {
    let current = at;
    for (let i: uint32 = 0; i < count; i += 1) {
        const next = current.next();
        if (next === null) return current;
        current = next;
    }
    return current;
}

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

export class BlockParser {
    tree: Tree;
    notes: Notes;
    private cursor: Cursor;
    private oldTip: uint32;
    private matched: uint32;
    private closed: boolean;
    private blankBefore: boolean;
    private readonly terms: boolean;

    constructor(notes: boolean) {
        this.tree = new Tree();
        this.notes = new Notes(notes);
        this.cursor = new Cursor();
        this.oldTip = 0;
        this.matched = 0;
        this.closed = true;
        this.blankBefore = false;
        this.terms = notes;
    }

    private content(id: uint32): borrow<Content, this> { return this.tree.content(id); }

    private addLine(this: mut<BlockParser>): void {
        this.cursor.write(this.tree.blocks[this.tree.tip].text);
    }

    private closeUnmatched(this: mut<BlockParser>): void {
        while (!this.closed && this.oldTip !== this.matched) {
            const last = this.oldTip;
            const parent = this.tree.blocks[last].parent;
            this.tree.finalize(last);
            this.oldTip = parent;
        }
        this.closed = true;
    }

    private resumeInner(this: mut<BlockParser>, id: uint32, width: uint32, emptyGoesOn: boolean): Step {
        if (this.cursor.blank) {
            if (!emptyGoesOn && this.tree.blocks[id].first === 0) return ended;
            this.cursor.skipIndent();
        } else if (this.cursor.indent >= width) {
            this.cursor.advance(width, true);
        } else {
            return ended;
        }
        return goesOn;
    }

    private resumeFenced(this: mut<BlockParser>, id: uint32, mark: uint32, size: uint32, indent: uint32): Step {
        const code = this.cursor.peek();
        if (this.cursor.indent <= 3 && code !== null && code === mark) {
            const run = runLength(this.cursor.next);
            const after = forward(this.cursor.next, run);
            if (run >= size && skipBlank(after) === this.cursor.line.end) {
                this.tree.finalize(id);
                return lineUsed;
            }
        }
        for (let i: uint32 = 0; i < indent && this.cursor.atBlank(); i += 1) this.cursor.advance(1, true);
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
            const code = this.cursor.peek();
            if (this.cursor.indent > 3 || code === null || code !== ">".code) return ended;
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
            if (this.cursor.indent < 4) return this.resumeInner(id, 4, true);
            this.cursor.advance(4, true);
            return goesOn;
        }
        if (is<Markup>(content)) return this.cursor.blank && content.form >= 6 ? ended : goesOn;
        if (is<Paragraph>(content) || is<Grid>(content)) return this.cursor.blank ? ended : goesOn;
        return ended;
    }

    private takeQuote(this: mut<BlockParser>): void {
        this.cursor.skipIndent();
        this.cursor.advance(1, false);
        if (this.cursor.atBlank()) this.cursor.advance(1, true);
    }

    private startList(this: mut<BlockParser>, outer: uint32): Step {
        const marker = listMarker(this.cursor.next);
        if (marker === null) return noStart;
        const after = forward(this.cursor.next, marker.length);
        const afterCode = after.code;
        if (afterCode !== null && !isBlank(afterCode)) return noStart;
        if (is<Paragraph>(this.content(outer))
            && ((marker.ordered && marker.start !== 1)
                || skipBlank(after) === this.cursor.line.end)) return noStart;
        const offset = this.cursor.indent;
        this.cursor.skipIndent();
        this.cursor.advance(marker.length, true);
        const column = this.cursor.column;
        const start = this.cursor.offset;
        const partial = this.cursor.partialTab;
        this.cursor.advance(1, true);
        while (this.cursor.column - column < 5 && this.cursor.atBlank()) this.cursor.advance(1, true);
        const spaces = this.cursor.column - column;
        let padding = marker.length + spaces;
        if (spaces >= 5 || spaces < 1 || this.cursor.atEnd()) {
            padding = marker.length + 1;
            this.cursor.column = column;
            this.cursor.offset = start;
            this.cursor.partialTab = partial;
            const startCode = this.cursor.offset.code;
            if (startCode !== null && isBlank(startCode)) this.cursor.advance(1, true);
        }
        this.closeUnmatched();
        const last = this.content(this.tree.tip);
        if (!is<ListBlock>(last) || last.mark !== marker.code) this.tree.add(new ListBlock(marker));
        this.tree.add(new Item(offset + padding));
        return container;
    }

    private makeTerms(this: mut<BlockParser>, paragraph: uint32): void {
        const text = this.tree.blocks[paragraph].text.finish();
        this.tree.replace(paragraph, new Terms());
        this.tree.blocks[paragraph].text.cut(0);
        this.tree.blocks[paragraph].open = true;
        this.tree.tip = paragraph;
        let at = text.start;
        while (at < text.end) {
            const stop = text.find("\n", at) ?? text.end;
            const id = this.tree.add(new Term());
            this.tree.blocks[id].text.put(text.slice(at, stop));
            this.tree.finalize(id);
            const next = stop.next();
            if (next === null) break;
            at = next;
        }
    }

    private startMeaning(this: mut<BlockParser>, outer: uint32): Step {
        if (this.cursor.indent > 2) return noStart;
        const mark = this.cursor.peek();
        if (mark === null || mark !== ":".code) return noStart;
        const afterCode = forward(this.cursor.next, 1).code;
        if (afterCode === null || !isBlank(afterCode)) return noStart;
        const last = is<Paragraph>(this.content(outer)) || is<Terms>(this.content(outer))
            ? outer : this.tree.blocks[outer].last;
        if (last === 0) return noStart;
        const paragraph = is<Paragraph>(this.content(last));
        if (!paragraph && !is<Terms>(this.content(last))) return noStart;
        const tight = !this.tree.blocks[last].endsBlank && !this.blankBefore;
        this.closeUnmatched();
        if (paragraph) {
            if (this.tree.blocks[last].open) this.tree.finalize(last);
            this.makeTerms(last);
        } else {
            this.tree.reopen(last);
        }
        const column = this.cursor.column + this.cursor.indent;
        this.cursor.skipIndent();
        this.cursor.advance(1, false);
        this.cursor.look();
        const width = this.cursor.indent < 5 ? this.cursor.indent : uint32(1);
        this.cursor.advance(width, true);
        const space = this.cursor.column - column;
        this.tree.add(new Meaning(space, tight));
        return container;
    }

    private startNote(this: mut<BlockParser>): Step {
        const first = this.cursor.peek();
        if (first === null || first !== "[".code) return noStart;
        const second = forward(this.cursor.next, 1).code;
        if (second === null || second !== "^".code) return noStart;
        const labelStart = forward(this.cursor.next, 2);
        const end = this.cursor.line.find("]:", this.cursor.next);
        if (end === null || end === labelStart) return noStart;
        const label = this.cursor.line.slice(labelStart, end);
        if (!isNoteLabel(label) || !this.notes.define(label, this.tree.blocks.count)) return noStart;
        this.closeUnmatched();
        this.tree.finish();
        this.tree.add(new Note(label));
        const after = forward(end, 2);
        const column = this.cursor.line.slice(this.cursor.line.start, after).characterCount;
        this.cursor.move(after, column);
        return container;
    }

    private startTable(this: mut<BlockParser>, outer: uint32): Step {
        if (!isDelimiterRow(this.cursor.line, this.cursor.next)) return noStart;
        const text = this.tree.blocks[outer].text.finish();
        const start = lastLine(text);
        const stop = text.end.previous() ?? text.start;
        const header = text.slice(start, stop);
        if (cellCount(header) !== cellCount(this.cursor.line)) return noStart;
        this.closeUnmatched();
        this.tree.blocks[outer].text.cut(text.slice(text.start, start).characterCount);
        const id = this.tree.add(new Grid());
        this.tree.blocks[id].text.put(header);
        this.tree.blocks[id].text.put("\n");
        this.cursor.skipIndent();
        this.addLine();
        this.cursor.skipLine();
        return leaf;
    }

    private startIndented(this: mut<BlockParser>): Step {
        if (is<Paragraph>(this.content(this.tree.tip)) || this.cursor.blank) return noStart;
        this.cursor.advance(4, true);
        this.closeUnmatched();
        this.tree.add(new Indented());
        return leaf;
    }

    private startQuote(this: mut<BlockParser>): Step {
        const code = this.cursor.peek();
        if (code === null || code !== ">".code) return noStart;
        this.takeQuote();
        this.closeUnmatched();
        this.tree.add(new Quote());
        return container;
    }

    private startHeading(this: mut<BlockParser>): Step {
        const code = this.cursor.peek();
        if (code === null || code !== "#".code) return noStart;
        const level = runLength(this.cursor.next);
        const after = forward(this.cursor.next, level);
        const afterCode = after.code;
        if (level > 6 || (afterCode !== null && !isBlank(afterCode))) return noStart;
        const text = headingText(this.cursor.line, after);
        this.closeUnmatched();
        const id = this.tree.add(new Heading(level));
        this.tree.blocks[id].text.put(text);
        this.cursor.skipLine();
        return leaf;
    }

    private startFence(this: mut<BlockParser>): Step {
        const fence = fenceLength(this.cursor.line, this.cursor.next);
        if (fence === 0) return noStart;
        const code = this.cursor.peek();
        if (code === null) return noStart;
        const indent = this.cursor.indent;
        this.closeUnmatched();
        this.tree.add(new Fenced(code, fence, indent));
        this.cursor.skipIndent();
        this.cursor.advance(fence, false);
        return leaf;
    }

    private startMarkup(this: mut<BlockParser>, paragraph: boolean): Step {
        const interrupts = paragraph
            || (!this.closed && !this.cursor.blank && is<Paragraph>(this.content(this.tree.tip)));
        const html = htmlKind(this.cursor.line, this.cursor.next, interrupts);
        if (html === 0) return noStart;
        this.closeUnmatched();
        this.tree.add(new Markup(html));
        return leaf;
    }

    private startLeading(this: mut<BlockParser>, paragraph: boolean): Step {
        const quote = this.startQuote();
        if (!quote.same(noStart)) return quote;
        const heading = this.startHeading();
        if (!heading.same(noStart)) return heading;
        const fence = this.startFence();
        if (!fence.same(noStart)) return fence;
        return this.startMarkup(paragraph);
    }

    private startParagraph(this: mut<BlockParser>, outer: uint32): Step {
        const table = this.startTable(outer);
        if (!table.same(noStart)) return table;
        const level = setextLevel(this.cursor.line, this.cursor.next);
        if (level === 0 || !this.tree.define(outer)) return noStart;
        this.closeUnmatched();
        this.tree.replace(outer, new Heading(level));
        this.cursor.skipLine();
        return leaf;
    }

    private startTrailing(this: mut<BlockParser>, outer: uint32): Step {
        if (isRule(this.cursor.line, this.cursor.next)) {
            this.closeUnmatched();
            this.tree.add(new Rule());
            this.cursor.skipLine();
            return leaf;
        }
        const note = this.notes.enabled ? this.startNote() : noStart;
        if (!note.same(noStart)) return note;
        const meaning = this.terms ? this.startMeaning(outer) : noStart;
        if (!meaning.same(noStart)) return meaning;
        return this.startList(outer);
    }

    private start(this: mut<BlockParser>, outer: uint32): Step {
        if (this.cursor.indent > 3) return this.startIndented();
        const paragraph = is<Paragraph>(this.content(outer));
        const leading = this.startLeading(paragraph);
        if (!leading.same(noStart)) return leading;
        if (paragraph) {
            const inside = this.startParagraph(outer);
            if (!inside.same(noStart)) return inside;
        }
        return this.startTrailing(outer);
    }

    private blankEnds(id: uint32): boolean {
        const content = this.content(id);
        return this.cursor.blank && !(is<Quote>(content) || is<Fenced>(content)
            || (is<Item>(content) && this.tree.blocks[id].first === 0
                && this.tree.blocks[id].line === this.tree.number));
    }

    private noteBlank(this: mut<BlockParser>, id: uint32): void {
        const last = this.tree.blocks[id].last;
        if (this.cursor.blank && last !== 0) this.tree.blocks[last].endsBlank = true;
        const ends = this.blankEnds(id);
        let current = id;
        while (current !== 0) {
            const parent = this.tree.blocks[current].parent;
            this.tree.blocks[current].endsBlank = ends;
            current = parent;
        }
    }

    private matchOpen(this: mut<BlockParser>): uint32 | null {
        let current: uint32 = 0;
        while (true) {
            const last = this.tree.blocks[current].last;
            if (last === 0 || !this.tree.blocks[last].open) return current;
            this.cursor.look();
            const result = this.resume(last);
            if (result.same(lineUsed)) return null;
            if (result.same(ended)) return current;
            current = last;
        }
    }

    read(this: mut<BlockParser>, line: string): void {
        this.blankBefore = this.cursor.blank;
        this.cursor.open(line);
        this.tree.number += 1;
        this.oldTip = this.tree.tip;
        const found = this.matchOpen();
        if (found === null) return;
        let current = found;
        this.closed = current === this.oldTip;
        this.matched = current;
        let fixed = holdsLines(this.content(current));
        this.cursor.look();
        while (!fixed) {
            this.cursor.look();
            const result = this.start(current);
            if (result.same(noStart)) {
                this.cursor.skipIndent();
                break;
            }
            current = this.tree.tip;
            fixed = result.same(leaf);
        }
        this.finishLine(current);
    }

    private finishLine(this: mut<BlockParser>, current: uint32): void {
        if (!this.closed && !this.cursor.blank && is<Paragraph>(this.content(this.tree.tip))) {
            this.addLine();
            return;
        }
        this.closeUnmatched();
        this.noteBlank(current);
        const rest = !this.cursor.atEnd();
        const content = this.content(current);
        const lines = holdsLines(content);
        const paragraph = is<Paragraph>(content);
        const form: uint32 = is<Markup>(content) ? content.form : 0;
        const grid = is<Grid>(content);
        if (lines || paragraph || (rest && grid)) {
            this.addLine();
            if (form !== 0 && htmlEnds(form, this.cursor.rest())) this.tree.finalize(current);
        } else if (rest && !this.cursor.blank) {
            this.tree.add(new Paragraph());
            this.cursor.skipIndent();
            this.addLine();
        }
    }

    end(this: mut<BlockParser>): void { this.tree.finish(); }
}
