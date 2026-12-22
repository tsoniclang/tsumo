import { isBlank, isDigit, isLetter, isWhite, runLength, skipBlank, trimEnd } from "./characters.js";
import { append, at, count, createList, edit, type List } from "./native/list.js";
import { type Builder, builder, codeAt, find, finish, length, lower, put, slice, startsAt, truncate } from "./native/text.js";
import { References } from "./references.js";
import { scanElement, unescape } from "./scan.js";
import { cellCount, isDelimiterRow } from "./tables.js";

export const kindDocument: uint32 = 0;
export const kindQuote: uint32 = 1;
export const kindList: uint32 = 2;
export const kindItem: uint32 = 3;
export const kindParagraph: uint32 = 4;
export const kindHeading: uint32 = 5;
export const kindCode: uint32 = 6;
export const kindHtml: uint32 = 7;
export const kindRule: uint32 = 8;
export const kindTable: uint32 = 9;
export const kindEmpty: uint32 = 10;

// Blocks refer to each other by position. Zero is the document, which is
// never a child, so a zero link means that there is no such block.
export class Block {
    kind: uint32;
    parent: uint32;
    first: uint32;
    last: uint32;
    next: uint32;
    open: boolean;
    endsBlank: boolean;
    text: Builder;
    info: string;
    line: uint32;
    level: uint32;          // heading level, HTML kind or first list number
    marker: uint32;         // fence or list character, zero for indented code
    markerLength: uint32;
    offset: uint32;
    padding: uint32;
    ordered: boolean;
    tight: boolean;

    constructor(kind: uint32, parent: uint32, line: uint32) {
        this.kind = kind;
        this.parent = parent;
        this.first = 0;
        this.last = 0;
        this.next = 0;
        this.open = true;
        this.endsBlank = false;
        this.text = builder();
        this.info = "";
        this.line = line;
        this.level = 0;
        this.marker = 0;
        this.markerLength = 0;
        this.offset = 0;
        this.padding = 0;
        this.ordered = false;
        this.tight = true;
    }
}

export class Marker implements ImplicitlyCopyable {
    code: uint32;
    length: uint32;
    start: uint32;
    ordered: boolean;
    constructor(code: uint32, length: uint32, start: uint32, ordered: boolean) {
        this.code = code;
        this.length = length;
        this.start = start;
        this.ordered = ordered;
    }
}

const none: uint32 = 0;
const container: uint32 = 1;
const leaf: uint32 = 2;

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

    constructor() {
        this.blocks = createList<Block>();
        this.references = new References();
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
        append<Block>(this.blocks, new Block(kindDocument, 0, 0));
    }

    private kind(id: uint32): uint32 { return at(this.blocks, id).kind; }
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

    private add(this: mut<BlockParser>, kind: uint32): uint32 {
        while (true) {
            const outer = this.kind(this.tip);
            if (outer === kindList ? kind === kindItem : outer <= kindItem && kind !== kindItem) break;
            const inner = this.tip;
            this.finalize(inner);
        }
        const id = count(this.blocks);
        const parent = this.tip;
        append<Block>(this.blocks, new Block(kind, parent, this.number));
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
            if (block.kind !== kindList && block.kind !== kindItem) return false;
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

    private finalizeCode(this: mut<BlockParser>, id: uint32): void {
        const text = finish(at(this.blocks, id).text);
        const fenced = at(this.blocks, id).marker !== 0;
        let block: mut<Block> = edit(this.blocks, id);
        if (fenced) {
            const end = find(text, "\n", 0) ?? 0;
            const from = skipBlank(text, 0);
            block.info = unescape(slice(text, from, trimEnd(slice(text, 0, end), from)));
            truncate(block.text, 0);
            put(block.text, slice(text, end + 1, length(text)));
            return;
        }
        let end = length(text);
        while (end > 0) {
            const start = lastLine(slice(text, 0, end));
            if (skipBlank(text, start) !== end - 1) break;
            end = start;
        }
        truncate(block.text, end);
    }

    private finalize(this: mut<BlockParser>, id: uint32): void {
        const kind = this.kind(id);
        const parent = at(this.blocks, id).parent;
        let block: mut<Block> = edit(this.blocks, id);
        block.open = false;
        if (kind === kindParagraph && !this.define(id)) {
            let empty: mut<Block> = edit(this.blocks, id);
            empty.kind = kindEmpty;
        }
        if (kind === kindCode) this.finalizeCode(id);
        if (kind === kindList) {
            const tight = this.isTight(id);
            let list: mut<Block> = edit(this.blocks, id);
            list.tight = tight;
        }
        this.tip = parent;
    }

    // Returns none when the block goes on, container when it ends here and
    // leaf when the block has used the whole line.
    private resume(this: mut<BlockParser>, id: uint32): uint32 {
        const kind = this.kind(id);
        if (kind === kindList) return none;
        if (kind === kindQuote) {
            if (this.indent > 3 || this.peek() !== 62) return container;
            this.takeQuote();
            return none;
        }
        const wanted = at(this.blocks, id).offset + at(this.blocks, id).padding;
        if (kind === kindItem) {
            if (this.blank) {
                if (at(this.blocks, id).first === 0) return container;
                this.skipIndent();
            } else if (this.indent >= wanted) this.advance(wanted, true);
            else return container;
            return none;
        }
        if (kind === kindCode) {
            const marker = at(this.blocks, id).marker;
            if (marker === 0) {
                if (this.indent > 3) this.advance(4, true);
                else if (this.blank) this.skipIndent();
                else return container;
                return none;
            }
            if (this.indent <= 3 && this.peek() === marker) {
                const run = runLength(this.line, this.next);
                if (run >= at(this.blocks, id).markerLength && skipBlank(this.line, this.next + run) === length(this.line)) {
                    this.finalize(id);
                    return leaf;
                }
            }
            for (let i: uint32 = 0; i < wanted && isBlank(codeAt(this.line, this.offset)); i += 1) this.advance(1, true);
            return none;
        }
        if (kind === kindHtml) return this.blank && at(this.blocks, id).level >= 6 ? container : none;
        if (kind === kindParagraph || kind === kindTable) return this.blank ? container : none;
        return container;
    }

    private takeQuote(this: mut<BlockParser>): void {
        this.skipIndent();
        this.advance(1, false);
        if (isBlank(codeAt(this.line, this.offset))) this.advance(1, true);
    }

    private startList(this: mut<BlockParser>, outer: uint32): uint32 {
        const marker = listMarker(this.line, this.next);
        if (marker === null) return none;
        const after = this.next + marker.length;
        if (after < length(this.line) && !isBlank(codeAt(this.line, after))) return none;
        if (this.kind(outer) === kindParagraph
            && ((marker.ordered && marker.start !== 1) || skipBlank(this.line, after) === length(this.line))) return none;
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
        const same = this.kind(this.tip) === kindList && at(this.blocks, this.tip).marker === marker.code;
        if (!same) {
            const id = this.add(kindList);
            let list: mut<Block> = edit(this.blocks, id);
            list.marker = marker.code;
            list.ordered = marker.ordered;
            list.level = marker.start;
        }
        const id = this.add(kindItem);
        let item: mut<Block> = edit(this.blocks, id);
        item.offset = offset;
        item.padding = padding;
        return container;
    }

    private startTable(this: mut<BlockParser>, outer: uint32): uint32 {
        if (!isDelimiterRow(this.line, this.next)) return none;
        const text = finish(at(this.blocks, outer).text);
        const start = lastLine(text);
        const header = slice(text, start, length(text) - 1);
        if (cellCount(header) !== cellCount(this.line)) return none;
        this.closeUnmatched();
        let paragraph: mut<Block> = edit(this.blocks, outer);
        truncate(paragraph.text, start);
        const id = this.add(kindTable);
        let table: mut<Block> = edit(this.blocks, id);
        put(table.text, header);
        put(table.text, "\n");
        this.skipIndent();
        this.addLine();
        this.offset = length(this.line);
        return leaf;
    }

    private start(this: mut<BlockParser>, outer: uint32): uint32 {
        const kind = this.kind(outer);
        if (this.indent > 3) {
            if (this.kind(this.tip) === kindParagraph || this.blank) return none;
            this.advance(4, true);
            this.closeUnmatched();
            this.add(kindCode);
            return leaf;
        }
        const code = this.peek();
        if (code === 62) {
            this.takeQuote();
            this.closeUnmatched();
            this.add(kindQuote);
            return container;
        }
        if (code === 35) {
            const level = runLength(this.line, this.next);
            const after = this.next + level;
            if (level <= 6 && (after === length(this.line) || isBlank(codeAt(this.line, after)))) {
                const text = headingText(this.line, after);
                this.closeUnmatched();
                const id = this.add(kindHeading);
                let heading: mut<Block> = edit(this.blocks, id);
                heading.level = level;
                put(heading.text, text);
                this.offset = length(this.line);
                return leaf;
            }
        }
        const fence = fenceLength(this.line, this.next);
        if (fence !== 0) {
            const indent = this.indent;
            this.closeUnmatched();
            const id = this.add(kindCode);
            let block: mut<Block> = edit(this.blocks, id);
            block.marker = code;
            block.markerLength = fence;
            block.offset = indent;
            this.skipIndent();
            this.advance(fence, false);
            return leaf;
        }
        const html = htmlKind(this.line, this.next, kind === kindParagraph || (!this.closed && !this.blank && this.kind(this.tip) === kindParagraph));
        if (html !== 0) {
            this.closeUnmatched();
            const id = this.add(kindHtml);
            let block: mut<Block> = edit(this.blocks, id);
            block.level = html;
            return leaf;
        }
        if (kind === kindParagraph) {
            const table = this.startTable(outer);
            if (table !== none) return table;
            const level = setextLevel(this.line, this.next);
            if (level !== 0 && this.define(outer)) {
                this.closeUnmatched();
                let heading: mut<Block> = edit(this.blocks, outer);
                heading.kind = kindHeading;
                heading.level = level;
                this.offset = length(this.line);
                return leaf;
            }
        }
        if (isRule(this.line, this.next)) {
            this.closeUnmatched();
            this.add(kindRule);
            this.offset = length(this.line);
            return leaf;
        }
        return this.startList(outer);
    }

    private noteBlank(this: mut<BlockParser>, id: uint32): void {
        const last = at(this.blocks, id).last;
        if (this.blank && last !== 0) {
            let child: mut<Block> = edit(this.blocks, last);
            child.endsBlank = true;
        }
        const block = at(this.blocks, id);
        const ends = this.blank && !(block.kind === kindQuote || (block.kind === kindCode && block.marker !== 0)
            || (block.kind === kindItem && block.first === 0 && block.line === this.number));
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
            if (result === leaf) return;
            if (result === container) break;
            current = last;
        }
        this.closed = current === this.oldTip;
        this.matched = current;
        let fixed = this.kind(current) === kindCode || this.kind(current) === kindHtml;
        this.look();
        while (!fixed) {
            this.look();
            const result = this.start(current);
            if (result === none) {
                this.skipIndent();
                break;
            }
            current = this.tip;
            fixed = result === leaf;
        }
        if (!this.closed && !this.blank && this.kind(this.tip) === kindParagraph) {
            this.addLine();
            return;
        }
        this.closeUnmatched();
        this.noteBlank(current);
        const kind = this.kind(current);
        if (kind === kindCode || kind === kindHtml || kind === kindParagraph || (kind === kindTable && this.offset < length(line))) {
            this.addLine();
            if (kind === kindHtml && htmlEnds(at(this.blocks, current).level, slice(line, this.offset, length(line)))) this.finalize(current);
        } else if (this.offset < length(line) && !this.blank) {
            this.add(kindParagraph);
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
