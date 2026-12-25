// The blocks of a document. New blocks go into the deepest open block that can hold them.
import { skipBlank, trimEnd } from "../text/characters";
import {
    Block,
    type Content,
    Fenced,
    holdsBlocks,
    Indented,
    Item,
    ListBlock,
    Meaning,
    Nothing,
    Paragraph,
    Term,
    Terms,
    Whole
} from "./blocks";
import { References } from "./references";
import { unescape } from "./html/scan";
import { lastLine } from "./starts";

export class Tree {
    blocks: Block[];
    references: References;
    tip: uint32;                    // the deepest open block
    number: uint32;                 // of the current line

    constructor() {
        this.blocks = [];
        this.blocks.add(new Block(new Whole(), 0, 0));
        this.references = new References();
        this.tip = 0;
        this.number = 0;
    }

    content(id: uint32): borrow<Content, this> {
        return this.blocks[id].content;
    }

    private holds(id: uint32, inner: Content): boolean {
        const outer = this.content(id);
        if (is<Item>(inner)) return is<ListBlock>(outer);
        if (is<Term>(inner) || is<Meaning>(inner)) return is<Terms>(outer);
        return holdsBlocks(outer);
    }

    add(this: mut<Tree>, content: owned<Content>): uint32 {
        while (!this.holds(this.tip, content)) {
            const inner = this.tip;
            this.finalize(inner);
        }
        const id = this.blocks.count;
        const parent = this.tip;
        this.blocks.add(new Block(move(content), parent, this.number));
        const previous = this.blocks[parent].last;
        if (previous === 0) {
            this.blocks[parent].first = id;
        } else {
            this.blocks[previous].next = id;
        }
        this.blocks[parent].last = id;
        this.tip = id;
        return id;
    }

    // Moves link definitions out of the front of a paragraph.
    define(this: mut<Tree>, id: uint32): boolean {
        const text = this.blocks[id].text.finish();
        let start = text.start;
        while (true) {
            const code = start.code;
            if (code === null || code !== "[".code) break;
            const end = this.references.define(text, start);
            if (end === null) break;
            start = end;
        }
        if (start !== text.start) {
            this.blocks[id].text.cut(0);
            this.blocks[id].text.put(text.slice(start));
        }
        return start < trimEnd(text, start);
    }

    private endsBlank(id: uint32): boolean {
        let current = id;
        while (current !== 0) {
            const block: borrow<Block> = this.blocks[current];
            if (block.endsBlank) return true;
            if (!is<ListBlock>(block.content) && !is<Item>(block.content)) return false;
            current = block.last;
        }
        return false;
    }

    private isTight(id: uint32): boolean {
        let item = this.blocks[id].first;
        while (item !== 0) {
            const following = this.blocks[item].next;
            if (following !== 0 && this.endsBlank(item)) return false;
            let child = this.blocks[item].first;
            while (child !== 0) {
                const sibling = this.blocks[child].next;
                if ((following !== 0 || sibling !== 0) && this.endsBlank(child)) return false;
                child = sibling;
            }
            item = following;
        }
        return true;
    }

    // The first line after a fence is its info text.
    private finishFenced(this: mut<Tree>, id: uint32): void {
        const text = this.blocks[id].text.finish();
        const newline = text.find("\n");
        const end = newline ?? text.start;
        const line = text.slice(text.start, end);
        const from = skipBlank(line.start);
        const info = unescape(line.slice(from, trimEnd(line, from)));
        const next = end.next();
        const rest = next === null ? "" : text.slice(next);
        let block: mut<Block> = this.blocks[id];
        if (is<Fenced>(block.content)) block.content.info = info;
        block.text.cut(0);
        block.text.put(rest);
    }

    // Blank lines at the end do not belong to indented code.
    private finishIndented(this: mut<Tree>, id: uint32): void {
        const text = this.blocks[id].text.finish();
        let kept = text;
        while (!kept.isEmpty) {
            const start = lastLine(kept);
            const last = kept.end.previous();
            if (last === null) break;
            if (skipBlank(start) !== last) break;
            kept = kept.slice(kept.start, start);
        }
        this.blocks[id].text.cut(kept.characterCount);
    }

    replace(this: mut<Tree>, id: uint32, content: owned<Content>): void {
        this.blocks[id].content = move(content);
    }

    finalize(this: mut<Tree>, id: uint32): void {
        const parent = this.blocks[id].parent;
        this.blocks[id].open = false;
        if (is<Paragraph>(this.content(id))) {
            if (!this.define(id)) this.replace(id, new Nothing());
        } else if (is<Fenced>(this.content(id))) {
            this.finishFenced(id);
        } else if (is<Indented>(this.content(id))) {
            this.finishIndented(id);
        } else if (is<ListBlock>(this.content(id))) {
            const tight = this.isTight(id);
            let block: mut<Block> = this.blocks[id];
            if (is<ListBlock>(block.content)) block.content.tight = tight;
        }
        this.tip = parent;
    }

    reopen(this: mut<Tree>, id: uint32): void {
        this.blocks[id].open = true;
        this.tip = id;
    }

    // Closes every block but the document.
    finish(this: mut<Tree>): void {
        while (this.tip !== 0) {
            const last = this.tip;
            this.finalize(last);
        }
    }
}
