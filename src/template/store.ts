// Values that templates keep under names, and the sum that Add makes.
import type { Arguments } from "../values/arguments";
import { argumentText, show } from "../format/show";
import { type Items, itemsOf, type Subject, Table, tableOf, type Value } from "../values/value";

// The sum that `Add` makes: numbers add up, texts join, and lists grow.
function together(old: Value, more: Value): Value {
    if (old === null) return copy(more);
    if (is<int64>(old) && is<int64>(more)) return old + more;
    if (is<float64>(old) && is<float64>(more)) return old + more;
    if (!is<Shared<Items>>(old)) return show(old) + show(more);
    let values: Value[] = [];
    for (const item of old.value.values) values.add(copy(item));
    if (is<Shared<Items>>(more)) {
        for (const item of more.value.values) values.add(copy(item));
    } else values.add(copy(more));
    return itemsOf(move(values));
}

function copied(table: Table): Table {
    let result = new Table(false);
    for (const name of table.names()) {
        if (table.value(name) !== null) result.set(name, copy(table.value(name)));
    }
    return move(result);
}

function sorted(table: Table): Value {
    const names = table.names();
    let values: Value[] = [];
    for (const name of names) values.add(copy(table.value(name)));
    return itemsOf(move(values));
}

// Values that templates keep under names while a site is made.
class Store implements Subject {
    private readonly id: uint32;
    constructor(id: uint32) { this.id = id; }

    label(): string { return "store"; }

    // A table inside the store. Holders of the old one do not see it change.
    private inner(input: mut<Arguments>): Table {
        const old = input.state.kept(this.id, argumentText(input, 0));
        return is<Shared<Table>>(old) ? copied(old.value) : new Table(false);
    }

    member(name: string, input: mut<Arguments>): Value {
        if (name === "Values") return tableOf(copied(input.state.stores[this.id]));
        const key = argumentText(input, 0);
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
            table.set(argumentText(input, 1), name === "SetInMap" ? input.value(2) : null);
            input.state.keep(this.id, key, tableOf(move(table)));
        } else input.unknown("store");
        return "";
    }
}

export function storeValue(id: uint32): Value { return new Shared<Subject>(new Store(id)); }
