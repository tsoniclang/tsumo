// Template values: text, named numbers, moments, items and tables.
import type { Resource } from "../assets/resource";
import { sortedNames } from "../text/order";
import type { Moment } from "../text/time";
import type { Arguments } from "../template/run";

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
    readonly values: Value[];
    constructor(values: owned<Value[]>) { this.values = move(values); }
}

export function itemsOf(values: owned<Value[]>): Value {
    return new Shared<Items>(new Items(move(values)));
}

export class Table {
    private entries: Map<string, Value>;
    private readonly folded: boolean;

    constructor(folded: boolean) {
        this.entries = new Map<string, Value>();
        this.folded = folded;
    }

    private key(name: string): string {
        return this.folded ? name.lower() : name;
    }

    size(): uint32 {
        return this.entries.count;
    }

    has(name: string): boolean {
        const key = this.key(name);
        return this.entries.has(key);
    }

    value(name: string): borrow<Value, this> {
        const key = this.key(name);
        return this.entries[key];
    }

    get(name: string): Value {
        const key = this.key(name);
        if (!this.entries.has(key)) return null;
        return copy(this.entries[key]);
    }

    set(this: mut<Table>, name: string, value: owned<Value>): void {
        const key = this.key(name);
        this.entries.set(key, move(value));
    }

    // The names in the order in which templates see them.
    names(): string[] {
        let list: string[] = [];
        for (const entry of this.entries) list.add(entry.key);
        return sortedNames(list);
    }
}

export function tableOf(table: owned<Table>): Value {
    return new Shared<Table>(move(table));
}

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
    if (is<string>(value)) return !value.isEmpty;
    if (is<SafeText>(value)) return !safeText(value).isEmpty;
    if (is<Named>(value)) return value.number !== 0;
    if (is<Moment>(value)) return !value.zero();
    if (is<Shared<Items>>(value)) return value.value.values.count !== 0;
    if (is<Shared<Table>>(value)) return value.value.size() !== 0;
    return true;
}
