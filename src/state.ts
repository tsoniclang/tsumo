// The changing state of a site while its pages are written.
import { Made, Stored } from "./assets/resource";
import type { Content, Resource } from "./assets/resource";
import type { Rendered } from "./site/rendered";
import { Table } from "./template/value";
import type { Items, Value } from "./template/value";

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
        const all = this.items.value.values.count;
        return all === 0 ? 1 : (all + this.size - 1) / this.size;
    }

    with(number: uint32): Part { return new Part(copy(this.items), this.size, number); }
}

export class Publication {
    readonly path: string;
    readonly content: Content;
    constructor(path: string, content: owned<Content>) { this.path = path; this.content = move(content); }
}

export class State {
    texts: Rendered[];
    stores: Table[];
    part: Part | null;
    number: uint32;
    published: Publication[];
    private publications: Map<string, uint32>;

    constructor(stores: uint32) {
        this.texts = [];
        this.stores = [];
        this.part = null;
        this.number = 1;
        this.published = [];
        this.publications = new Map<string, uint32>();
        for (let i: uint32 = 0; i < stores; i += 1) this.stores.add(new Table(false));
    }

    addStore(this: mut<State>): uint32 {
        this.stores.add(new Table(false));
        return this.stores.count - 1;
    }

    publish(this: mut<State>, resource: Resource): void {
        if (this.publications.has(resource.path)) return;
        this.publications.set(resource.path, this.published.count);
        const content: borrow<Content> = resource.content;
        if (is<Stored>(content)) this.published.add(new Publication(resource.path, new Stored(content.path)));
        else this.published.add(new Publication(resource.path, new Made(content.text)));
    }

    kept(store: uint32, name: string): Value {
        return this.stores[store].get(name);
    }

    keep(this: mut<State>, store: uint32, name: string, value: owned<Value>): void {
        this.stores[store].set(name, move(value));
    }

    start(this: mut<State>, number: uint32): void {
        this.number = number;
        this.part = null;
    }

    divide(this: mut<State>, items: owned<Shared<Items>>, size: uint32): Part {
        if (this.part !== null) return copy(this.part);
        const part = new Part(move(items), size, this.number);
        this.part = copy(part);
        return move(part);
    }
}
