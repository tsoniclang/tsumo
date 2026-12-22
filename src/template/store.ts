import { Shared } from "tsonic/resources";
import { append, at, count, createList } from "../native/list.js";
import { concat } from "../native/text.js";
import type { Arguments } from "./run.js";
import { show } from "./show.js";
import { type Items, itemsOf, type Subject, Table, tableOf, type Value } from "./value.js";

// The sum that `Add` makes: numbers add up, texts join, and lists grow.
function together(old: Value, more: Value): Value {
    if (old === null) return copy(more);
    if (is<int64>(old) && is<int64>(more)) return old + more;
    if (is<float64>(old) && is<float64>(more)) return old + more;
    if (!is<Shared<Items>>(old)) return concat(show(old), show(more));
    let values = createList<Value>();
    for (let i: uint32 = 0; i < count(old.value.values); i += 1) append<Value>(values, copy(at(old.value.values, i)));
    if (is<Shared<Items>>(more)) {
        for (let i: uint32 = 0; i < count(more.value.values); i += 1) append<Value>(values, copy(at(more.value.values, i)));
    } else append<Value>(values, copy(more));
    return itemsOf(move(values));
}

function copied(table: Table): Table {
    let result = new Table(false);
    for (let i: uint32 = 0; i < table.size(); i += 1) if (table.value(i) !== null) result.set(table.name(i), copy(table.value(i)));
    return move(result);
}

function sorted(table: Table): Value {
    const order = table.order();
    let values = createList<Value>();
    for (let i: uint32 = 0; i < count(order); i += 1) append<Value>(values, copy(table.value(at(order, i))));
    return itemsOf(move(values));
}

// Values that templates keep under names while a site is made.
class Store implements Subject {
    private readonly id: uint32;
    constructor(id: uint32) { this.id = id; }

    label(): string { return "store"; }

    // A table inside the store. Holders of the old one do not see it change.
    private inner(input: mut<Arguments>): Table {
        const old = input.state.kept(this.id, input.text(0));
        return is<Shared<Table>>(old) ? copied(old.value) : new Table(false);
    }

    member(name: string, input: mut<Arguments>): Value {
        if (name === "Values") return tableOf(copied(at(input.state.stores, this.id)));
        const key = input.text(0);
        if (name === "Get") return input.state.kept(this.id, key);
        if (name === "GetSortedMapValues") return sorted(this.inner(input));
        if (name === "Set") {
            const value = input.value(1);
            input.state.keep(this.id, key, move(value));
        } else if (name === "Add") {
            const sum = together(input.state.kept(this.id, key), input.at(1));
            input.state.keep(this.id, key, move(sum));
        } else if (name === "Delete") input.state.keep(this.id, key, null);
        else if (name === "SetInMap" || name === "DeleteInMap") {
            let table = this.inner(input);
            table.set(input.text(1), name === "SetInMap" ? input.value(2) : null);
            input.state.keep(this.id, key, tableOf(move(table)));
        } else input.unknown("store");
        return "";
    }
}

export function storeValue(id: uint32): Value { return new Shared<Subject>(new Store(id)); }
