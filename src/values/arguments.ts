// A template call borrows its template set so it can run another template.
import { readFloat, readInteger } from "../text/numbers";
import type { Source } from "../text/source";
import { Moment } from "../text/time";
import type { Templates } from "../template/templates";
import type { Resource } from "./resource";
import type { State } from "./state";
import { Named, type Items, type SafeText, type Subject, type Table, type Value } from "./value";

// The name of a type in error messages.
export function typeName(value: Value): string {
    if (value === null) return "nil";
    if (is<boolean>(value)) return "bool";
    if (is<int64>(value)) return "int";
    if (is<float64>(value)) return "float";
    if (is<string>(value)) return "string";
    if (is<SafeText>(value)) return "safe text";
    if (is<Named>(value)) return "named number";
    if (is<Moment>(value)) return "time";
    if (is<Shared<Items>>(value)) return "slice";
    if (is<Shared<Table>>(value)) return "map";
    if (is<Shared<Resource>>(value)) return "resource";
    return value.value.label();
}

// The inputs of one call, with the place to report a mistake in them.
export class Arguments {
    readonly templates: borrow<Templates, templates>;
    readonly source: Source;
    state: mut<State, state>;
    readonly name: string;
    readonly position: Position;
    private readonly values: Value[];

    constructor(templates: Templates, source: Source, state: mut<State>, name: string,
        position: Position, values: owned<Value[]>) {
        this.templates = templates;
        this.source = source;
        this.state = state;
        this.name = name;
        this.position = position;
        this.values = move(values);
    }

    fail(message: string): never { this.source.fail(this.position, `${this.name}: ${message}`); }

    size(): uint32 { return this.values.count; }

    at(index: uint32): borrow<Value, this> {
        if (index >= this.values.count) this.fail("too few arguments");
        return this.values[index];
    }

    value(index: uint32): Value { return copy(this.at(index)); }

    private wrong(index: uint32, wanted: string): never {
        this.fail(`expected ${wanted}, found ${typeName(this.at(index))}`);
    }

    integer(index: uint32): int64 {
        const value = this.at(index);
        if (value === null) return 0;
        if (is<int64>(value)) return value;
        if (is<Named>(value)) return value.number;
        if (is<float64>(value)) return int64(value);
        if (is<boolean>(value)) return value ? 1 : 0;
        if (is<string>(value)) {
            const number = readInteger(value);
            if (number !== null) return number;
        }
        this.wrong(index, "an integer");
    }

    // A count of things, where a negative number is a mistake.
    size32(index: uint32): uint32 {
        const value = this.integer(index);
        if (value < 0 || value > 4294967295) this.fail("the number is out of range");
        return uint32(value);
    }

    number(index: uint32): int64 | float64 {
        const value = this.at(index);
        if (is<int64>(value)) return value;
        if (is<float64>(value)) return value;
        if (is<Named>(value)) return value.number;
        if (is<string>(value)) {
            const number: int64 | float64 | null = readInteger(value) ?? readFloat(value);
            if (number !== null) return number;
        }
        this.wrong(index, "a number");
    }

    items(index: uint32): Shared<Items> {
        const value = this.at(index);
        if (!is<Shared<Items>>(value)) this.wrong(index, "a slice");
        return copy(value);
    }

    table(index: uint32): Shared<Table> {
        const value = this.at(index);
        if (!is<Shared<Table>>(value)) this.wrong(index, "a map");
        return copy(value);
    }

    unknown(owner: string): never {
        this.fail(`there is no such member of a ${owner}`);
    }
}

export function asFloat(value: int64 | float64): float64 { return is<int64>(value) ? float64(value) : value; }
