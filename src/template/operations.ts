import { createIndex, type Index, insert, lookup } from "../native/index.js";
import { append, at, count, createList, type List } from "../native/list.js";
import { codeAt, length, slice } from "../native/text.js";
import type { Arguments } from "./run.js";
import type { Value } from "./value.js";

export type Operation = (input: mut<Arguments>) => Value;

class Entry {
    readonly least: uint32;
    readonly most: uint32;
    readonly operation: origins<Operation, operation>;

    constructor(least: uint32, most: uint32, operation: owned<Operation>) {
        this.least = least;
        this.most = most;
        this.operation = move(operation);
    }
}

export const many: uint32 = 0xffff_ffff;

// The functions that templates can call.
export class Operations {
    private index: Index;
    private entries: List<Entry>;

    constructor() {
        this.index = createIndex();
        this.entries = createList<Entry>();
    }

    // Names are separated by spaces.
    add(this: mut<Operations>, names: string, least: uint32, most: uint32, operation: owned<Operation>): void {
        const id = count(this.entries);
        append<Entry>(this.entries, new Entry(least, most, move(operation)));
        let start: uint32 = 0;
        for (let i: uint32 = 0; i <= length(names); i += 1) {
            if (i !== length(names) && codeAt(names, i) !== 32) continue;
            insert(this.index, slice(names, start, i), id);
            start = i + 1;
        }
    }

    find(name: string): uint32 | null { return lookup(this.index, name); }
    accepts(id: uint32, inputs: uint32): boolean { return inputs >= at(this.entries, id).least && inputs <= at(this.entries, id).most; }
    run(id: uint32, input: mut<Arguments>): Value { return at(this.entries, id).operation(input); }
}
