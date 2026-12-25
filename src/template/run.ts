// Template execution: frames, arguments, expressions and statements.
import type { Resource } from "../assets/resource";
import { listMember } from "../functions/members/lists";
import { momentMember } from "../functions/members/time";
import { readFloat, readInteger } from "../text/numbers";
import { Output } from "../text/output";
import type { Source } from "../text/source";
import type { State } from "../values/state";
import { Moment } from "../text/time";
import { escape } from "../format/escape";
import type { Place } from "../format/place";
import { show, textOf } from "../format/show";
import type { Definition, Templates, View } from "./templates";
import { Named, truth, type Items, type SafeText, type Subject, type Table, type Value } from "../values/value";

// The state of one running definition.
export class Frame {
    readonly templates: borrow<Templates, templates>;
    readonly view: View;
    readonly source: Source;
    state: mut<State, state>;
    slots: Value[];              // the variables; the first is $
    output: Output;

    constructor(templates: Templates, view: View, definition: Definition, root: owned<Value>,
        state: mut<State>) {
        this.templates = templates;
        this.view = view;
        this.source = definition.source;
        this.state = state;
        this.slots = [];
        this.output = new Output();
        this.slots.add(move(root));
        for (let i: uint32 = 1; i < definition.slots; i += 1) this.slots.add(null);
    }

    fail(position: Position, message: string): never { this.source.fail(position, message); }

    set(this: mut<Frame>, slot: uint32, value: owned<Value>): void {
        this.slots[slot] = move(value);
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

    text(index: uint32): string {
        const value = this.at(index);
        if (is<Shared<Items>>(value) || is<Shared<Table>>(value) || is<Shared<Subject>>(value)) {
            this.wrong(index, "text");
        }
        return textOf(value);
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

export type Expression = Constant | Dot | Variable | Call | Member | Choice | Pipe;

export function evaluate(expression: Expression, dot: Value, frame: mut<Frame>): Value {
    if (is<Constant>(expression)) return copy(expression.value);
    if (is<Dot>(expression)) return copy(dot);
    if (is<Variable>(expression)) return copy(frame.slots[expression.slot]);
    if (is<Call>(expression)) return expression.evaluate(dot, frame);
    if (is<Member>(expression)) return expression.evaluate(dot, frame);
    if (is<Choice>(expression)) return expression.evaluate(dot, frame);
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

function evaluateFrom(inputs: Expression[], first: uint32, dot: Value, frame: mut<Frame>): Value[] {
    let values: Value[] = [];
    for (let i = first; i < inputs.count; i += 1) values.add(evaluate(inputs[i], dot, frame));
    return move(values);
}

export class Call {
    readonly operation: uint32;
    readonly name: string;
    readonly inputs: Expression[];
    readonly position: Position;

    constructor(operation: uint32, name: string, inputs: owned<Expression[]>, position: Position) {
        this.operation = operation;
        this.name = name;
        this.inputs = move(inputs);
        this.position = position;
    }

    evaluate(dot: Value, frame: mut<Frame>): Value {
        const values = evaluateFrom(this.inputs, 0, dot, frame);
        let input = new Arguments(frame.templates, frame.source, frame.state, this.name,
            this.position, move(values));
        return frame.templates.operations.run(this.operation, input);
    }
}

export class Member {
    readonly name: string;
    readonly inputs: Expression[];       // the owner and then the arguments
    readonly position: Position;

    constructor(name: string, inputs: owned<Expression[]>, position: Position) {
        this.name = name;
        this.inputs = move(inputs);
        this.position = position;
    }

    evaluate(dot: Value, frame: mut<Frame>): Value {
        const owner = evaluate(this.inputs[0], dot, frame);
        if (is<Shared<Table>>(owner) && this.inputs.count === 1) return owner.value.get(this.name);
        const values = evaluateFrom(this.inputs, 1, dot, frame);
        let input = new Arguments(frame.templates, frame.source, frame.state, this.name,
            this.position, move(values));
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
    readonly inputs: Expression[];
    readonly stop: boolean;

    constructor(inputs: owned<Expression[]>, stop: boolean) {
        this.inputs = move(inputs);
        this.stop = stop;
    }

    evaluate(dot: Value, frame: mut<Frame>): Value {
        const last = this.inputs.count - 1;
        for (let i: uint32 = 0; i < last; i += 1) {
            const value = evaluate(this.inputs[i], dot, frame);
            if (truth(value) === this.stop) return move(value);
        }
        return evaluate(this.inputs[last], dot, frame);
    }
}

// `a | b | c`. Each command ends before the next one starts, which reads the value of the one before it from the slot.
export class Pipe {
    readonly commands: Expression[];
    readonly slot: uint32;

    constructor(commands: owned<Expression[]>, slot: uint32) {
        this.commands = move(commands);
        this.slot = slot;
    }

    evaluate(dot: Value, frame: mut<Frame>): Value {
        const last = this.commands.count - 1;
        for (let i: uint32 = 0; i < last; i += 1) {
            const value = evaluate(this.commands[i], dot, frame);
            frame.set(this.slot, move(value));
        }
        return evaluate(this.commands[last], dot, frame);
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

export function runAll(body: Statement[], dot: Value, frame: mut<Frame>): Exit {
    for (let i: uint32 = 0; i < body.count; i += 1) {
        const exit = run(body[i], dot, frame);
        if (exit !== null) return move(exit);
    }
    return null;
}

export class Literal {
    readonly text: string;
    constructor(text: string) { this.text = text; }
    run(frame: mut<Frame>): Exit {
        frame.output.put(this.text);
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
        frame.output.put(text);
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
    readonly body: Statement[];
    readonly otherwise: Statement[];

    constructor(test: owned<Expression>, slot: uint32 | null, body: owned<Statement[]>,
        otherwise: owned<Statement[]>) {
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
    readonly body: Statement[];
    readonly otherwise: Statement[];

    constructor(value: owned<Expression>, slot: uint32 | null, body: owned<Statement[]>,
        otherwise: owned<Statement[]>) {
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
    readonly body: Statement[];
    readonly otherwise: Statement[];
    readonly position: Position;

    constructor(source: owned<Expression>, keySlot: uint32 | null, valueSlot: uint32 | null,
        body: owned<Statement[]>, otherwise: owned<Statement[]>, position: Position) {
        this.source = move(source);
        this.keySlot = keySlot;
        this.valueSlot = valueSlot;
        this.body = move(body);
        this.otherwise = move(otherwise);
        this.position = position;
    }

    private step(key: owned<Value>, value: Value, frame: mut<Frame>): Exit {
        const keySlot = this.keySlot;
        const valueSlot = this.valueSlot;
        if (keySlot !== null) frame.set(keySlot, move(key));
        if (valueSlot !== null) frame.set(valueSlot, copy(value));
        const exit = runAll(this.body, value, frame);
        if (is<Continue>(exit)) return null;
        return move(exit);
    }

    private runItems(source: Shared<Items>, frame: mut<Frame>): Exit {
        for (let i: uint32 = 0; i < source.value.values.count; i += 1) {
            const exit = this.step(int64(i), source.value.values[i], frame);
            if (is<Break>(exit)) return null;
            if (exit !== null) return move(exit);
        }
        return null;
    }

    private runTable(source: Shared<Table>, frame: mut<Frame>): Exit {
        const names = source.value.names();
        for (let i: uint32 = 0; i < names.count; i += 1) {
            const name = names[i];
            const exit = this.step(name, source.value.value(name), frame);
            if (is<Break>(exit)) return null;
            if (exit !== null) return move(exit);
        }
        return null;
    }

    private runCount(source: int64, frame: mut<Frame>): Exit {
        for (let i: int64 = 0; i < source; i += 1) {
            const exit = this.step(i, i, frame);
            if (is<Break>(exit)) return null;
            if (exit !== null) return move(exit);
        }
        return null;
    }

    run(dot: Value, frame: mut<Frame>): Exit {
        const source = evaluate(this.source, dot, frame);
        const keySlot = this.keySlot;
        const valueSlot = this.valueSlot;
        if (keySlot !== null) frame.set(keySlot, copy(source));
        if (valueSlot !== null) frame.set(valueSlot, copy(source));
        if (is<Shared<Items>>(source)) {
            if (source.value.values.count !== 0) return this.runItems(source, frame);
        } else if (is<Shared<Table>>(source)) {
            if (source.value.size() !== 0) return this.runTable(source, frame);
        } else if (is<int64>(source)) {
            if (source > 0) return this.runCount(source, frame);
        } else if (source !== null) frame.fail(this.position, `range cannot go over a ${typeName(source)}`);
        return runAll(this.otherwise, dot, frame);
    }
}

export class Include {
    readonly name: string;
    readonly value: Expression;
    readonly position: Position;

    constructor(name: string, value: owned<Expression>, position: Position) {
        this.name = name;
        this.value = move(value);
        this.position = position;
    }

    run(dot: Value, frame: mut<Frame>): Exit {
        const value = evaluate(this.value, dot, frame);
        const found = frame.templates.resolve(frame.view, this.name);
        if (found === null) frame.fail(this.position, `there is no template named "${this.name}"`);
        const result = frame.templates.run(found, frame.view, move(value), frame.state);
        const text = show(result);
        frame.output.put(text);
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
