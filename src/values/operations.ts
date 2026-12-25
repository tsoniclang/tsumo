// The functions that templates can call.
import type { Arguments } from "../template/run";
import type { Value } from "./value";

export type Operation = (input: mut<Arguments>) => Value;

// Something that templates can call. The names are separated by spaces.
export class Entry {
    readonly names: string;
    readonly least: uint32;
    readonly most: uint32;
    readonly operation: origins<Operation, operation>;

    constructor(names: string, least: uint32, most: uint32, operation: owned<Operation>) {
        this.names = copy(names);
        this.least = least;
        this.most = most;
        this.operation = move(operation);
    }
}

export const many: uint32 = 0xffff_ffff;

export class Operations {
    private index: Map<string, uint32>;
    entries: Entry[];

    constructor() {
        this.index = new Map<string, uint32>();
        this.entries = [];
    }

    // Makes the names of all entries known, after the last one was added.
    indexNames(this: mut<Operations>): void {
        for (let id: uint32 = 0; id < this.entries.count; id += 1) {
            for (const name of this.entries[id].names.split(" ")) {
                if (!this.index.has(name)) this.index.set(name, id);
            }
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
