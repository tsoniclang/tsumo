import { isWhite } from "../characters.js";
import { createIndex, type Index, insert, lookup } from "../native/index.js";
import { append, at, count, createList, edit, type List } from "../native/list.js";
import { codeAt, foldLabel, length } from "../native/text.js";

export function isNoteLabel(label: string): boolean {
    for (let i: uint32 = 0; i < length(label); i += 1) {
        const code = codeAt(label, i);
        if (isWhite(code) || code === 91 || code === 93) return false;
    }
    return label !== "";
}

// The footnotes that a document has.
export class Notes {
    readonly enabled: boolean;
    private index: Index;
    private blocks: List<uint32>;       // where the text of each note is

    constructor(enabled: boolean) {
        this.enabled = enabled;
        this.index = createIndex();
        this.blocks = createList<uint32>();
    }

    define(this: mut<Notes>, label: string, block: uint32): boolean {
        if (!insert(this.index, foldLabel(label), count(this.blocks))) return false;
        append<uint32>(this.blocks, block);
        return true;
    }

    find(label: string): uint32 | null { return this.enabled ? lookup(this.index, foldLabel(label)) : null; }
    block(note: uint32): uint32 { return at(this.blocks, note); }
}

// The footnotes that a text refers to. They get their numbers in the order
// of their first references. A note without one is not shown.
export class NoteUses {
    private uses: List<uint32>;
    shown: List<uint32>;

    constructor() {
        this.uses = createList<uint32>();
        this.shown = createList<uint32>();
    }

    private place(note: uint32): uint32 | null {
        for (let i: uint32 = 0; i < count(this.shown); i += 1) if (at(this.shown, i) === note) return i;
        return null;
    }

    number(note: uint32): uint32 { return (this.place(note) ?? 0) + 1; }
    references(note: uint32): uint32 { return at(this.uses, this.place(note) ?? 0); }

    // Counts one more reference and returns how many there were before.
    refer(this: mut<NoteUses>, note: uint32): uint32 {
        const place = this.place(note);
        if (place === null) {
            append<uint32>(this.shown, note);
            append<uint32>(this.uses, 1);
            return 0;
        }
        const before: uint32 = at(this.uses, place);
        let uses: mut<uint32> = edit(this.uses, place);
        uses = before + 1;
        return before;
    }
}
