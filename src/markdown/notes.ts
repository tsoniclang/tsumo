// Footnote labels, their definitions, and the notes a text refers to.
import { isWhite } from "../text/characters";
import { foldLabel } from "./references";

export function isNoteLabel(label: string): boolean {
    for (const code of label) {
        if (isWhite(code) || code === "[".code || code === "]".code) return false;
    }
    return !label.isEmpty;
}

// The footnotes that a document has.
export class Notes {
    readonly enabled: boolean;
    private index: Map<string, uint32>;
    private blocks: uint32[];

    constructor(enabled: boolean) {
        this.enabled = enabled;
        this.index = new Map<string, uint32>();
        this.blocks = [];
    }

    define(this: mut<Notes>, label: string, block: uint32): boolean {
        const key = foldLabel(label);
        if (this.index.has(key)) return false;
        const position = this.blocks.count;
        this.index.set(key, position);
        this.blocks.add(block);
        return true;
    }

    find(label: string): uint32 | null {
        return this.enabled ? this.index.get(foldLabel(label)) : null;
    }

    block(note: uint32): uint32 {
        return this.blocks[note];
    }
}

// The footnotes that a text refers to, numbered by their first reference.
export class NoteUses {
    private uses: uint32[];
    shown: uint32[];

    constructor() {
        this.uses = [];
        this.shown = [];
    }

    private place(note: uint32): uint32 | null {
        for (let i: uint32 = 0; i < this.shown.count; i += 1) {
            if (this.shown[i] === note) return i;
        }
        return null;
    }

    number(note: uint32): uint32 {
        const place = this.place(note);
        return (place ?? 0) + 1;
    }

    references(note: uint32): uint32 {
        const place = this.place(note) ?? 0;
        return this.uses[place];
    }

    refer(this: mut<NoteUses>, note: uint32): uint32 {
        const place = this.place(note);
        if (place === null) {
            this.shown.add(note);
            this.uses.add(1);
            return 0;
        }
        const before = this.uses[place];
        this.uses[place] = before + 1;
        return before;
    }
}
