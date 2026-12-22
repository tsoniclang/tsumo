import type { Shared } from "tsonic/resources";
import { type Content, Made, type Resource, Stored } from "./assets/resource.js";
import { createIndex, type Index, insert } from "./native/index.js";
import { append, at, count, createList, edit, type List } from "./native/list.js";
import type { Rendered } from "./site/rendered.js";
import { type Items, Table, type Value } from "./template/value.js";

// One part of a page whose list of pages is divided.
export class Part implements Copyable {
    readonly items: Shared<Items>;
    readonly size: uint32;
    readonly number: uint32;

    constructor(items: owned<Shared<Items>>, size: uint32, number: uint32) {
        this.items = move(items);
        this.size = size;
        this.number = number;
    }

    total(): uint32 {
        const all = count(this.items.value.values);
        return all === 0 ? 1 : (all + this.size - 1) / this.size;
    }

    with(number: uint32): Part { return new Part(copy(this.items), this.size, number); }
}

// A file that has to be written because a page refers to it.
export class Publication {
    readonly path: string;
    readonly content: Content;
    constructor(path: string, content: owned<Content>) { this.path = path; this.content = move(content); }
}

// What changes while the pages of a site are written. Templates hand it on
// from call to call, so that only one of them can change it at a time.
export class State {
    texts: List<Rendered>;          // of the pages, in their order
    stores: List<Table>;            // values that templates keep under names
    part: Part | null;              // the part of the page that is being written
    number: uint32;
    published: List<Publication>;   // files that templates asked for
    private publications: Index;

    constructor(stores: uint32) {
        this.texts = createList<Rendered>();
        this.stores = createList<Table>();
        this.part = null;
        this.number = 1;
        this.published = createList<Publication>();
        this.publications = createIndex();
        for (let i: uint32 = 0; i < stores; i += 1) append<Table>(this.stores, new Table(false));
    }

    addStore(this: mut<State>): uint32 {
        append<Table>(this.stores, new Table(false));
        return count(this.stores) - 1;
    }

    publish(this: mut<State>, resource: Resource): void {
        if (!insert(this.publications, resource.path, count(this.published))) return;
        const content: borrow<Content> = resource.content;
        if (is<Stored>(content)) append<Publication>(this.published, new Publication(resource.path, new Stored(content.path)));
        else append<Publication>(this.published, new Publication(resource.path, new Made(content.text)));
    }

    kept(store: uint32, name: string): Value { return at(this.stores, store).get(name); }

    keep(this: mut<State>, store: uint32, name: string, value: owned<Value>): void {
        let table: mut<Table> = edit(this.stores, store);
        table.set(name, move(value));
    }

    // Starts to write a part of a page.
    start(this: mut<State>, number: uint32): void {
        this.number = number;
        this.part = null;
    }

    // Divides the page that is being written. Only the first call for a page counts.
    divide(this: mut<State>, items: owned<Shared<Items>>, size: uint32): Part {
        const old: borrow<Part | null> = this.part;
        if (old !== null) return copy(old);
        const part = new Part(move(items), size, this.number);
        this.part = copy(part);
        return move(part);
    }
}
