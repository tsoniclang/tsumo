import { Shared } from "tsonic/resources";
import type { Resource } from "../assets/resource.js";
import { append, at, count, createList, edit, type List } from "../native/list.js";
import { createIndex, type Index, insert, lookup } from "../native/index.js";
import { compareText, length, lower } from "../native/text.js";
import { sortedPositions } from "../order.js";
import type { Moment } from "../time.js";
import type { Arguments } from "./run.js";

// The languages a text can be written in. They exist only as type arguments.
export class Html {}
export class Url {}
export class Script {}
export class Style {}
export class Attribute {}

// Text that an author has declared to be correct in one language.
export class Safe<Language> implements Copyable {
    readonly text: string;
    constructor(text: string) { this.text = text; }
}

// A number with a name, such as a month. It prints as the name.
export class Named implements Copyable {
    readonly number: int64;
    readonly name: string;
    constructor(number: int64, name: string) { this.number = number; this.name = name; }
}

export type SafeText = Safe<Html> | Safe<Url> | Safe<Script> | Safe<Style> | Safe<Attribute>;
export type Value = null | boolean | int64 | float64 | string | SafeText | Named | Moment
    | Shared<Items> | Shared<Table> | Shared<Resource> | Shared<Subject>;

// Something with members of its own, such as a page or the site.
export interface Subject {
    member(name: string, input: mut<Arguments>): Value;
    label(): string;
}

export class Items {
    readonly values: List<Value>;
    constructor(values: owned<List<Value>>) { this.values = move(values); }
}

export function itemsOf(values: owned<List<Value>>): Value { return new Shared<Items>(new Items(move(values))); }

export class Table {
    private index: Index;
    private names: List<string>;
    private values: List<Value>;
    private readonly folded: boolean;   // names differ in more than case

    constructor(folded: boolean) {
        this.index = createIndex();
        this.names = createList<string>();
        this.values = createList<Value>();
        this.folded = folded;
    }

    size(): uint32 { return count(this.names); }
    name(position: uint32): string { return at(this.names, position); }
    value(position: uint32): borrow<Value, this> { return at(this.values, position); }
    find(name: string): uint32 | null { return lookup(this.index, this.folded ? lower(name) : name); }

    get(name: string): Value {
        const position = this.find(name);
        if (position === null) return null;
        return copy(at(this.values, position));
    }

    set(this: mut<Table>, name: string, value: owned<Value>): void {
        const key = this.folded ? lower(name) : name;
        const position = lookup(this.index, key);
        if (position === null) {
            const next = count(this.names);
            insert(this.index, key, next);
            append<string>(this.names, key);
            append<Value>(this.values, move(value));
            return;
        }
        let place: mut<Value> = edit(this.values, position);
        place = move(value);
    }

    // The positions in the order of their names, which is the order templates see.
    order(): List<uint32> {
        return sortedPositions(this.size(), (first: uint32, second: uint32): boolean => compareText(this.name(first), this.name(second)) < 0);
    }
}

export function tableOf(table: owned<Table>): Value { return new Shared<Table>(move(table)); }

export function safeText(value: SafeText): string {
    if (is<Safe<Html>>(value)) return value.text;
    if (is<Safe<Url>>(value)) return value.text;
    if (is<Safe<Script>>(value)) return value.text;
    if (is<Safe<Style>>(value)) return value.text;
    return value.text;
}

// The rule of `if`: zero, empty and absent values count as false.
export function truth(value: Value): boolean {
    if (value === null) return false;
    if (is<boolean>(value)) return value;
    if (is<int64>(value)) return value !== 0;
    if (is<float64>(value)) return value !== 0.0;
    if (is<string>(value)) return length(value) !== 0;
    if (is<SafeText>(value)) return length(safeText(value)) !== 0;
    if (is<Named>(value)) return value.number !== 0;
    if (is<Moment>(value)) return !value.zero();
    if (is<Shared<Items>>(value)) return count(value.value.values) !== 0;
    if (is<Shared<Table>>(value)) return value.value.size() !== 0;
    return true;
}
