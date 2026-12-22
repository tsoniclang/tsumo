import type { Shared } from "tsonic/resources";
import type { Resource } from "../assets/resource.js";
import { append, at, count, createList, edit, type List } from "../native/list.js";
import { type Builder, builder, concat, finish, integerText, length, put, toFloat, toInteger, numberText } from "../native/text.js";
import type { Source } from "../source.js";
import type { State } from "../state.js";
import { listMember } from "../functions/lists.js";
import { momentMember } from "../functions/time.js";
import { Moment } from "../time.js";
import { escape } from "./escape.js";
import type { Place } from "./place.js";
import { show } from "./show.js";
import type { Definition, Templates, View } from "./templates.js";
import { Html, type Items, Named, Safe, type SafeText, safeText, type Subject, type Table, truth, type Value } from "./value.js";

// The state of one running definition.
export class Frame {
    readonly templates: borrow<Templates, templates>;
    readonly view: View;
    readonly source: Source;
    state: mut<State, state>;
    slots: List<Value>;          // the variables; the first is $
    output: Builder;

    constructor(templates: Templates, view: View, definition: Definition, root: owned<Value>, state: mut<State>) {
        this.templates = templates;
        this.view = view;
        this.source = definition.source;
        this.state = state;
        this.slots = createList<Value>();
        this.output = builder();
        append<Value>(this.slots, move(root));
        for (let i: uint32 = 1; i < definition.slots; i += 1) append<Value>(this.slots, null);
    }

    fail(position: uint32, message: string): never { this.source.fail(position, message); }

    set(this: mut<Frame>, slot: uint32, value: owned<Value>): void {
        let place: mut<Value> = edit(this.slots, slot);
        place = move(value);
    }
}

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
    readonly position: uint32;
    private readonly values: List<Value>;

    constructor(templates: Templates, source: Source, state: mut<State>, name: string, position: uint32, values: owned<List<Value>>) {
        this.templates = templates;
        this.source = source;
        this.state = state;
        this.name = name;
        this.position = position;
        this.values = move(values);
    }

    fail(message: string): never { this.source.fail(this.position, concat(concat(this.name, ": "), message)); }

    size(): uint32 { return count(this.values); }

    at(index: uint32): borrow<Value, this> {
        if (index >= count(this.values)) this.fail("too few arguments");
        return at(this.values, index);
    }

    value(index: uint32): Value { return copy(this.at(index)); }

    private wrong(index: uint32, wanted: string): never {
        this.fail(concat(concat(concat("expected ", wanted), ", found "), typeName(this.at(index))));
    }

    text(index: uint32): string {
        const value = this.at(index);
        if (is<Shared<Items>>(value) || is<Shared<Table>>(value) || is<Shared<Subject>>(value)) this.wrong(index, "text");
        return show(value);
    }

    integer(index: uint32): int64 {
        const value = this.at(index);
        if (value === null) return 0;
        if (is<int64>(value)) return value;
        if (is<Named>(value)) return value.number;
        if (is<float64>(value)) return int64(value);
        if (is<boolean>(value)) return value ? 1 : 0;
        if (is<string>(value)) {
            const number = toInteger(value);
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
            const number: int64 | float64 | null = toInteger(value) ?? toFloat(value);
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
        this.fail(concat("there is no such member of a ", owner));
    }
}

export function asFloat(value: int64 | float64): float64 { return is<int64>(value) ? float64(value) : value; }

export type Expression = Constant | Dot | Variable | Call | Member | Choice;

export function evaluate(expression: Expression, dot: Value, frame: mut<Frame>): Value {
    if (is<Constant>(expression)) return copy(expression.value);
    if (is<Dot>(expression)) return copy(dot);
    if (is<Variable>(expression)) return copy(at(frame.slots, expression.slot));
    if (is<Call>(expression)) return expression.evaluate(dot, frame);
    if (is<Member>(expression)) return expression.evaluate(dot, frame);
    return expression.evaluate(dot, frame);
}

export class Constant {
    readonly value: Value;
    constructor(value: owned<Value>) { this.value = move(value); }
}

export class Dot {}

export class Variable {
    readonly slot: uint32;
    constructor(slot: uint32) { this.slot = slot; }
}

function evaluateFrom(inputs: List<Expression>, first: uint32, dot: Value, frame: mut<Frame>): List<Value> {
    let values = createList<Value>();
    for (let i = first; i < count(inputs); i += 1) append<Value>(values, evaluate(at(inputs, i), dot, frame));
    return move(values);
}

export class Call {
    readonly operation: uint32;
    readonly name: string;
    readonly inputs: List<Expression>;
    readonly position: uint32;

    constructor(operation: uint32, name: string, inputs: owned<List<Expression>>, position: uint32) {
        this.operation = operation;
        this.name = name;
        this.inputs = move(inputs);
        this.position = position;
    }

    evaluate(dot: Value, frame: mut<Frame>): Value {
        const values = evaluateFrom(this.inputs, 0, dot, frame);
        let input = new Arguments(frame.templates, frame.source, frame.state, this.name, this.position, move(values));
        return frame.templates.operations.run(this.operation, input);
    }
}

export class Member {
    readonly name: string;
    readonly inputs: List<Expression>;       // the owner and then the arguments
    readonly position: uint32;

    constructor(name: string, inputs: owned<List<Expression>>, position: uint32) {
        this.name = name;
        this.inputs = move(inputs);
        this.position = position;
    }

    evaluate(dot: Value, frame: mut<Frame>): Value {
        const owner = evaluate(at(this.inputs, 0), dot, frame);
        if (is<Shared<Table>>(owner) && count(this.inputs) === 1) return owner.value.get(this.name);
        const values = evaluateFrom(this.inputs, 1, dot, frame);
        let input = new Arguments(frame.templates, frame.source, frame.state, this.name, this.position, move(values));
        if (is<Shared<Subject>>(owner)) return owner.value.member(this.name, input);
        if (is<Shared<Resource>>(owner)) return owner.value.member(this.name, input);
        if (is<Moment>(owner)) return momentMember(owner, this.name, input);
        if (is<Shared<Items>>(owner)) return listMember(owner.value, this.name, input);
        if (owner === null) input.fail("its owner has no value");
        input.unknown(typeName(owner));
    }
}

// `and` stops at the first false value and `or` at the first true one.
export class Choice {
    readonly inputs: List<Expression>;
    readonly stop: boolean;

    constructor(inputs: owned<List<Expression>>, stop: boolean) {
        this.inputs = move(inputs);
        this.stop = stop;
    }

    evaluate(dot: Value, frame: mut<Frame>): Value {
        const last = count(this.inputs) - 1;
        for (let i: uint32 = 0; i < last; i += 1) {
            const value = evaluate(at(this.inputs, i), dot, frame);
            if (truth(value) === this.stop) return move(value);
        }
        return evaluate(at(this.inputs, last), dot, frame);
    }
}

// Why a statement ended early. Most return null.
export class Break {}
export class Continue {}
export class Return {
    readonly value: Value;
    constructor(value: owned<Value>) { this.value = move(value); }
}
export type Exit = null | Break | Continue | Return;

export type Statement = Literal | Print | Assign | If | With | Range | Include | Leave | Give;

function run(statement: Statement, dot: Value, frame: mut<Frame>): Exit {
    if (is<Literal>(statement)) return statement.run(frame);
    if (is<Print>(statement)) return statement.run(dot, frame);
    if (is<Assign>(statement)) return statement.run(dot, frame);
    if (is<If>(statement)) return statement.run(dot, frame);
    if (is<With>(statement)) return statement.run(dot, frame);
    if (is<Range>(statement)) return statement.run(dot, frame);
    if (is<Include>(statement)) return statement.run(dot, frame);
    if (is<Give>(statement)) return new Return(evaluate(statement.value, dot, frame));
    return statement.again ? new Continue() : new Break();
}

export function runAll(body: List<Statement>, dot: Value, frame: mut<Frame>): Exit {
    for (let i: uint32 = 0; i < count(body); i += 1) {
        const exit = run(at(body, i), dot, frame);
        if (exit !== null) return move(exit);
    }
    return null;
}

export class Literal {
    readonly text: string;
    constructor(text: string) { this.text = text; }
    run(frame: mut<Frame>): Exit {
        put(frame.output, this.text);
        return null;
    }
}

export class Print {
    readonly value: Expression;
    readonly place: Place;

    constructor(value: owned<Expression>, place: Place) {
        this.value = move(value);
        this.place = place;
    }

    run(dot: Value, frame: mut<Frame>): Exit {
        const text = escape(this.place, evaluate(this.value, dot, frame));
        put(frame.output, text);
        return null;
    }
}

export class Assign {
    readonly slot: uint32;
    readonly value: Expression;

    constructor(slot: uint32, value: owned<Expression>) {
        this.slot = slot;
        this.value = move(value);
    }

    run(dot: Value, frame: mut<Frame>): Exit {
        const value = evaluate(this.value, dot, frame);
        frame.set(this.slot, move(value));
        return null;
    }
}

export class If {
    readonly test: Expression;
    readonly slot: uint32 | null;
    readonly body: List<Statement>;
    readonly otherwise: List<Statement>;

    constructor(test: owned<Expression>, slot: uint32 | null, body: owned<List<Statement>>, otherwise: owned<List<Statement>>) {
        this.test = move(test);
        this.slot = slot;
        this.body = move(body);
        this.otherwise = move(otherwise);
    }

    run(dot: Value, frame: mut<Frame>): Exit {
        const value = evaluate(this.test, dot, frame);
        const slot = this.slot;
        if (slot !== null) frame.set(slot, copy(value));
        return runAll(truth(value) ? this.body : this.otherwise, dot, frame);
    }
}

export class With {
    readonly value: Expression;
    readonly slot: uint32 | null;
    readonly body: List<Statement>;
    readonly otherwise: List<Statement>;

    constructor(value: owned<Expression>, slot: uint32 | null, body: owned<List<Statement>>, otherwise: owned<List<Statement>>) {
        this.value = move(value);
        this.slot = slot;
        this.body = move(body);
        this.otherwise = move(otherwise);
    }

    run(dot: Value, frame: mut<Frame>): Exit {
        const value = evaluate(this.value, dot, frame);
        const slot = this.slot;
        if (slot !== null) frame.set(slot, copy(value));
        if (truth(value)) return runAll(this.body, value, frame);
        return runAll(this.otherwise, dot, frame);
    }
}

export class Range {
    readonly source: Expression;
    readonly keySlot: uint32 | null;
    readonly valueSlot: uint32 | null;
    readonly body: List<Statement>;
    readonly otherwise: List<Statement>;
    readonly position: uint32;

    constructor(source: owned<Expression>, keySlot: uint32 | null, valueSlot: uint32 | null,
        body: owned<List<Statement>>, otherwise: owned<List<Statement>>, position: uint32) {
        this.source = move(source);
        this.keySlot = keySlot;
        this.valueSlot = valueSlot;
        this.body = move(body);
        this.otherwise = move(otherwise);
        this.position = position;
    }

    // Runs the body once. True means that the loop has to stop with `exit`.
    private step(key: owned<Value>, value: Value, frame: mut<Frame>): Exit {
        const keySlot = this.keySlot;
        const valueSlot = this.valueSlot;
        if (keySlot !== null) frame.set(keySlot, move(key));
        if (valueSlot !== null) frame.set(valueSlot, copy(value));
        const exit = runAll(this.body, value, frame);
        if (is<Continue>(exit)) return null;
        return move(exit);
    }

    run(dot: Value, frame: mut<Frame>): Exit {
        const source = evaluate(this.source, dot, frame);
        if (!truth(source)) return runAll(this.otherwise, dot, frame);
        if (is<Shared<Items>>(source)) {
            for (let i: uint32 = 0; i < count(source.value.values); i += 1) {
                const exit = this.step(int64(i), at(source.value.values, i), frame);
                if (is<Break>(exit)) return null;
                if (exit !== null) return move(exit);
            }
            return null;
        }
        if (is<Shared<Table>>(source)) {
            const order = source.value.order();
            for (let i: uint32 = 0; i < count(order); i += 1) {
                const position = at(order, i);
                const exit = this.step(source.value.name(position), source.value.value(position), frame);
                if (is<Break>(exit)) return null;
                if (exit !== null) return move(exit);
            }
            return null;
        }
        if (is<int64>(source)) {
            for (let i: int64 = 0; i < source; i += 1) {
                const exit = this.step(i, i, frame);
                if (is<Break>(exit)) return null;
                if (exit !== null) return move(exit);
            }
            return null;
        }
        frame.fail(this.position, concat("range cannot go over a ", typeName(source)));
    }
}

export class Include {
    readonly name: string;
    readonly value: Expression;
    readonly position: uint32;

    constructor(name: string, value: owned<Expression>, position: uint32) {
        this.name = name;
        this.value = move(value);
        this.position = position;
    }

    run(dot: Value, frame: mut<Frame>): Exit {
        const value = evaluate(this.value, dot, frame);
        const found = frame.templates.resolve(frame.view, this.name);
        if (found === null) frame.fail(this.position, concat(concat("there is no template named \"", this.name), "\""));
        const result = frame.templates.run(found, frame.view, move(value), frame.state);
        const text = show(result);
        put(frame.output, text);
        return null;
    }
}

export class Leave {
    readonly again: boolean;
    constructor(again: boolean) { this.again = again; }
}

export class Give {
    readonly value: Expression;
    constructor(value: owned<Expression>) { this.value = move(value); }
}
