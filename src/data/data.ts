import { append, at, count, createList, edit, type List } from "../native/list.js";

export const dataNull: uint32 = 0;
export const dataBoolean: uint32 = 1;
export const dataInteger: uint32 = 2;
export const dataFloat: uint32 = 3;
export const dataString: uint32 = 4;
export const dataDate: uint32 = 5;
export const dataList: uint32 = 6;
export const dataMap: uint32 = 7;

// A TOML table can be named by a later header while it is only implied, take
// more dotted keys while it was made by one, and never change when inline.
export const stateImplied: uint32 = 0;
export const stateHeader: uint32 = 1;
export const stateDotted: uint32 = 2;
export const stateInline: uint32 = 3;

export class Entry {
    kind: uint32;
    key: string;
    text: string;        // the string, date, or canonical spelling of a number or boolean
    number: float64;
    first: uint32;
    last: uint32;
    next: uint32;
    size: uint32;
    state: uint32;       // how a TOML table was made, see below

    constructor(kind: uint32, key: string, text: string, number: float64) {
        this.kind = kind;
        this.key = key;
        this.text = text;
        this.number = number;
        this.first = 0;
        this.last = 0;
        this.next = 0;
        this.size = 0;
        this.state = stateImplied;
    }
}

// All values of one document. Zero is the holder of the document's single
// value and also means that there is no such value.
export class Data {
    private entries: List<Entry>;

    constructor() {
        this.entries = createList<Entry>();
        append<Entry>(this.entries, new Entry(dataNull, "", "", 0.0));
    }

    at(id: uint32): borrow<Entry, this> { return at(this.entries, id); }
    root(): uint32 { return at(this.entries, 0).first; }

    find(parent: uint32, key: string): uint32 {
        let id = at(this.entries, parent).first;
        while (id !== 0) {
            const entry = at(this.entries, id);
            if (entry.key === key) return id;
            id = entry.next;
        }
        return 0;
    }

    add(this: mut<Data>, parent: uint32, key: string, kind: uint32, text: string, number: float64): uint32 {
        const id = count(this.entries);
        append<Entry>(this.entries, new Entry(kind, key, text, number));
        const last = at(this.entries, parent).last;
        if (last !== 0) {
            let previous: mut<Entry> = edit(this.entries, last);
            previous.next = id;
        }
        let owner: mut<Entry> = edit(this.entries, parent);
        if (last === 0) owner.first = id;
        owner.last = id;
        owner.size += 1;
        return id;
    }

    addText(this: mut<Data>, parent: uint32, key: string, text: string): uint32 { return this.add(parent, key, dataString, text, 0.0); }
    addNull(this: mut<Data>, parent: uint32, key: string): uint32 { return this.add(parent, key, dataNull, "null", 0.0); }
    addBoolean(this: mut<Data>, parent: uint32, key: string, value: boolean): uint32 {
        return this.add(parent, key, dataBoolean, value ? "true" : "false", value ? 1.0 : 0.0);
    }

    mark(this: mut<Data>, id: uint32, state: uint32): void {
        let entry: mut<Entry> = edit(this.entries, id);
        entry.state = state;
    }
}
