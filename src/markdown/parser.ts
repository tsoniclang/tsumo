import { isBlank, runLength, skipBlank } from "../characters.js";
import { at, count, edit } from "../native/list.js";
import { codeAt, find, finish, length, put, slice, truncate } from "../native/text.js";
import { type Block, type Content, Fenced, Grid, Heading, holdsLines, Indented, Item, ListBlock, Markup, Meaning, Note, Paragraph, Quote, Rule,
    Term, Terms } from "./blocks.js";
import { Cursor } from "./cursor.js";
import { htmlEnds, htmlKind } from "./markup.js";
import { isNoteLabel, Notes } from "./notes.js";
import { fenceLength, headingText, isRule, lastLine, listMarker, setextLevel } from "./starts.js";
import { cellCount, isDelimiterRow } from "./tables.js";
import { Tree } from "./tree.js";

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

// Reads a document line by line.
export class BlockParser {
    tree: Tree;
    notes: Notes;
    private cursor: Cursor;
    private oldTip: uint32;
    private matched: uint32;
    private closed: boolean;
    private blankBefore: boolean;   // the line before this one was blank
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
        let block: mut<Block> = edit(this.tree.blocks, this.tree.tip);
        this.cursor.write(block.text);
    }

    private closeUnmatched(this: mut<BlockParser>): void {
        while (!this.closed && this.oldTip !== this.matched) {
            const last = this.oldTip;
            const parent = at(this.tree.blocks, last).parent;
            this.tree.finalize(last);
            this.oldTip = parent;
        }
        this.closed = true;
    }

    // Goes on with the lines that are indented enough.
    private resumeInner(this: mut<BlockParser>, id: uint32, width: uint32, emptyGoesOn: boolean): Step {
        if (this.cursor.blank) {
            if (!emptyGoesOn && at(this.tree.blocks, id).first === 0) return ended;
            this.cursor.skipIndent();
        } else if (this.cursor.indent >= width) this.cursor.advance(width, true);
        else return ended;
        return goesOn;
    }

    private resumeFenced(this: mut<BlockParser>, id: uint32, mark: uint32, size: uint32, indent: uint32): Step {
        if (this.cursor.indent <= 3 && this.cursor.peek() === mark) {
            const run = runLength(this.cursor.line, this.cursor.next);
            if (run >= size && skipBlank(this.cursor.line, this.cursor.next + run) === length(this.cursor.line)) {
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
            if (this.cursor.indent > 3 || this.cursor.peek() !== 62) return ended;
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
        const marker = listMarker(this.cursor.line, this.cursor.next);
        if (marker === null) return noStart;
        const after = this.cursor.next + marker.length;
        if (after < length(this.cursor.line) && !isBlank(codeAt(this.cursor.line, after))) return noStart;
        if (is<Paragraph>(this.content(outer))
            && ((marker.ordered && marker.start !== 1) || skipBlank(this.cursor.line, after) === length(this.cursor.line))) return noStart;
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
            if (isBlank(codeAt(this.cursor.line, start))) this.cursor.advance(1, true);
        }
        this.closeUnmatched();
        const last = this.content(this.tree.tip);
        if (!is<ListBlock>(last) || last.mark !== marker.code) this.tree.add(new ListBlock(marker));
        this.tree.add(new Item(offset + padding));
        return container;
    }

    // Turns the paragraph before a meaning into its terms, one on each line.
    private makeTerms(this: mut<BlockParser>, paragraph: uint32): void {
        const text = finish(at(this.tree.blocks, paragraph).text);
        this.tree.replace(paragraph, new Terms());
        let block: mut<Block> = edit(this.tree.blocks, paragraph);
        truncate(block.text, 0);
        block.open = true;
        this.tree.tip = paragraph;
        let start: uint32 = 0;
        while (start < length(text)) {
            const end = find(text, "\n", start) ?? length(text);
            const id = this.tree.add(new Term());
            let term: mut<Block> = edit(this.tree.blocks, id);
            put(term.text, slice(text, start, end));
            this.tree.finalize(id);
            start = end + 1;
        }
    }

    // `: text` after a paragraph or another meaning says what a term means.
    private startMeaning(this: mut<BlockParser>, outer: uint32): Step {
        const start = this.cursor.next;
        if (this.cursor.indent > 2 || this.cursor.peek() !== 58 || !isBlank(codeAt(this.cursor.line, start + 1))) return noStart;
        const last = is<Paragraph>(this.content(outer)) || is<Terms>(this.content(outer)) ? outer : at(this.tree.blocks, outer).last;
        if (last === 0) return noStart;
        const paragraph = is<Paragraph>(this.content(last));
        if (!paragraph && !is<Terms>(this.content(last))) return noStart;
        const tight = !at(this.tree.blocks, last).endsBlank && !this.blankBefore;
        this.closeUnmatched();
        if (paragraph) {
            if (at(this.tree.blocks, last).open) this.tree.finalize(last);
            this.makeTerms(last);
        } else this.tree.reopen(last);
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

    // `[^name]: text` starts the text of a note.
    private startNote(this: mut<BlockParser>): Step {
        if (this.cursor.peek() !== 91 || codeAt(this.cursor.line, this.cursor.next + 1) !== 94) return noStart;
        const end = find(this.cursor.line, "]:", this.cursor.next);
        if (end === null || end === this.cursor.next + 2) return noStart;
        const label = slice(this.cursor.line, this.cursor.next + 2, end);
        if (!isNoteLabel(label) || !this.notes.define(label, count(this.tree.blocks))) return noStart;
        this.closeUnmatched();
        this.tree.finish();
        this.tree.add(new Note(label));
        this.cursor.move(end + 2, end + 2);
        return container;
    }

    private startTable(this: mut<BlockParser>, outer: uint32): Step {
        if (!isDelimiterRow(this.cursor.line, this.cursor.next)) return noStart;
        const text = finish(at(this.tree.blocks, outer).text);
        const start = lastLine(text);
        const header = slice(text, start, length(text) - 1);
        if (cellCount(header) !== cellCount(this.cursor.line)) return noStart;
        this.closeUnmatched();
        let paragraph: mut<Block> = edit(this.tree.blocks, outer);
        truncate(paragraph.text, start);
        const id = this.tree.add(new Grid());
        let table: mut<Block> = edit(this.tree.blocks, id);
        put(table.text, header);
        put(table.text, "\n");
        this.cursor.skipIndent();
        this.addLine();
        this.cursor.skipLine();
        return leaf;
    }

    private start(this: mut<BlockParser>, outer: uint32): Step {
        const paragraph = is<Paragraph>(this.content(outer));
        if (this.cursor.indent > 3) {
            if (is<Paragraph>(this.content(this.tree.tip)) || this.cursor.blank) return noStart;
            this.cursor.advance(4, true);
            this.closeUnmatched();
            this.tree.add(new Indented());
            return leaf;
        }
        const code = this.cursor.peek();
        if (code === 62) {
            this.takeQuote();
            this.closeUnmatched();
            this.tree.add(new Quote());
            return container;
        }
        if (code === 35) {
            const level = runLength(this.cursor.line, this.cursor.next);
            const after = this.cursor.next + level;
            if (level <= 6 && (after === length(this.cursor.line) || isBlank(codeAt(this.cursor.line, after)))) {
                const text = headingText(this.cursor.line, after);
                this.closeUnmatched();
                const id = this.tree.add(new Heading(level));
                let heading: mut<Block> = edit(this.tree.blocks, id);
                put(heading.text, text);
                this.cursor.skipLine();
                return leaf;
            }
        }
        const fence = fenceLength(this.cursor.line, this.cursor.next);
        if (fence !== 0) {
            const indent = this.cursor.indent;
            this.closeUnmatched();
            this.tree.add(new Fenced(code, fence, indent));
            this.cursor.skipIndent();
            this.cursor.advance(fence, false);
            return leaf;
        }
        const html = htmlKind(this.cursor.line, this.cursor.next, paragraph || (!this.closed && !this.cursor.blank && is<Paragraph>(this.content(this.tree.tip))));
        if (html !== 0) {
            this.closeUnmatched();
            this.tree.add(new Markup(html));
            return leaf;
        }
        if (paragraph) {
            const table = this.startTable(outer);
            if (!table.same(noStart)) return table;
            const level = setextLevel(this.cursor.line, this.cursor.next);
            if (level !== 0 && this.tree.define(outer)) {
                this.closeUnmatched();
                this.tree.replace(outer, new Heading(level));
                this.cursor.skipLine();
                return leaf;
            }
        }
        if (isRule(this.cursor.line, this.cursor.next)) {
            this.closeUnmatched();
            this.tree.add(new Rule());
            this.cursor.skipLine();
            return leaf;
        }
        const note = this.notes.enabled ? this.startNote() : noStart;
        if (!note.same(noStart)) return note;
        const meaning = this.terms ? this.startMeaning(outer) : noStart;
        return meaning.same(noStart) ? this.startList(outer) : meaning;
    }

    private noteBlank(this: mut<BlockParser>, id: uint32): void {
        const last = at(this.tree.blocks, id).last;
        if (this.cursor.blank && last !== 0) {
            let child: mut<Block> = edit(this.tree.blocks, last);
            child.endsBlank = true;
        }
        const block = at(this.tree.blocks, id);
        const ends = this.cursor.blank && !(is<Quote>(block.content) || is<Fenced>(block.content)
            || (is<Item>(block.content) && block.first === 0 && block.line === this.tree.number));
        let current = id;
        while (current !== 0) {
            const parent = at(this.tree.blocks, current).parent;
            let entry: mut<Block> = edit(this.tree.blocks, current);
            entry.endsBlank = ends;
            current = parent;
        }
    }

    read(this: mut<BlockParser>, line: string): void {
        this.blankBefore = this.cursor.blank;
        this.cursor.open(line);
        this.tree.number += 1;
        this.oldTip = this.tree.tip;
        let current: uint32 = 0;
        while (true) {
            const last = at(this.tree.blocks, current).last;
            if (last === 0 || !at(this.tree.blocks, last).open) break;
            this.cursor.look();
            const result = this.resume(last);
            if (result.same(lineUsed)) return;
            if (result.same(ended)) break;
            current = last;
        }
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
        if (!this.closed && !this.cursor.blank && is<Paragraph>(this.content(this.tree.tip))) {
            this.addLine();
            return;
        }
        this.closeUnmatched();
        this.noteBlank(current);
        const rest = !this.cursor.atEnd();
        const content = this.content(current);
        const form: uint32 = is<Markup>(content) ? content.form : 0;
        if (holdsLines(content) || is<Paragraph>(content) || (rest && is<Grid>(content))) {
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
