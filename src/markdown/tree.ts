import { skipBlank, trimEnd } from "../characters.js";
import { append, at, count, createList, edit, type List } from "../native/list.js";
import { codeAt, find, finish, length, put, slice, truncate } from "../native/text.js";
import { Block, type Content, Fenced, holdsBlocks, Indented, Item, ListBlock, Meaning, Nothing, Paragraph, Term, Terms, Whole } from "./blocks.js";
import { References } from "./references.js";
import { unescape } from "./scan.js";
import { lastLine } from "./starts.js";

// The blocks of a document. New blocks go into the deepest open block that can hold them.
export class Tree {
    blocks: List<Block>;
    references: References;
    tip: uint32;                    // the deepest open block
    number: uint32;                 // of the current line

    constructor() {
        this.blocks = createList<Block>();
        this.references = new References();
        this.tip = 0;
        this.number = 0;
        append<Block>(this.blocks, new Block(new Whole(), 0, 0));
    }

    content(id: uint32): borrow<Content, this> { return at(this.blocks, id).content; }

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

    // Moves link definitions out of the front of a paragraph.
    define(this: mut<Tree>, id: uint32): boolean {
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
    private finishFenced(this: mut<Tree>, id: uint32): void {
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
    private finishIndented(this: mut<Tree>, id: uint32): void {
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

    replace(this: mut<Tree>, id: uint32, content: owned<Content>): void {
        let block: mut<Block> = edit(this.blocks, id);
        block.content = move(content);
    }

    finalize(this: mut<Tree>, id: uint32): void {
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

    reopen(this: mut<Tree>, id: uint32): void {
        let block: mut<Block> = edit(this.blocks, id);
        block.open = true;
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
