// The functions that templates can call.
import type { Arguments } from "./run";
import type { Value } from "./value";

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

export class Operations {
    private index: Map<string, uint32>;
    private entries: Entry[];

    constructor() {
        this.index = new Map<string, uint32>();
        this.entries = [];
    }

    // Names are separated by spaces.
    add(this: mut<Operations>, names: string, least: uint32, most: uint32, operation: owned<Operation>): void {
        const id = this.entries.count;
        this.entries.add(new Entry(least, most, move(operation)));
        for (const name of names.split(" ")) {
            if (!this.index.has(name)) this.index.set(name, id);
        }
    }

    find(name: string): uint32 | null {
        return this.index.get(name);
    }

    accepts(id: uint32, inputs: uint32): boolean {
        return inputs >= this.entries[id].least && inputs <= this.entries[id].most;
    }

    run(id: uint32, input: mut<Arguments>): Value {
        return this.entries[id].operation(input);
    }
}
