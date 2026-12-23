// Reads a template text into definitions and statements.
import { isDigit, isLetter, isWhite } from "../characters";
import { Cursor } from "../data/cursor";
import { readFloat, readInteger } from "../numbers";
import { Output } from "../output";
import type { Source } from "../source";
import type { Operations } from "./operations";
import { afterAction, follow, type Place } from "./place";
import {
    Assign, Call, Choice, Constant, Dot, type Expression, Give, If, Include, Leave, Literal, Member, Print, Range,
    type Statement, Variable, With,
} from "./run";
import { Definition, Template } from "./templates";

function advance(at: Position): Position {
    const next = at.next();
    return next === null ? at : next;
}

function trimBack(from: Position, start: Position): Position {
    let stop = from;
    while (start < stop) {
        const before = stop.previous();
        if (before === null) break;
        const code = before.code;
        if (code === null || !isWhite(code)) break;
        stop = before;
    }
    return stop;
}

// The names that can be used at one point, and the place in the page there.
class Scope {
    names: string[];
    width: uint32;
    loops: uint32;
    place: Place;

    constructor(place: Place) {
        this.names = [""];
        this.width = 1;
        this.loops = 0;
        this.place = place;
    }

    declare(this: mut<Scope>, name: string): uint32 {
        this.names.add(name);
        if (this.names.count > this.width) this.width = this.names.count;
        return this.names.count - 1;
    }

    find(name: string): uint32 | null {
        for (let i = this.names.count; i > 0; i -= 1) if (this.names[i - 1] === name) return i - 1;
        return null;
    }

    leave(this: mut<Scope>, size: uint32): void {
        while (this.names.count > size) this.names.pop();
    }
}

// What ended a body.
class Finished {}
class End {}
class Else {}
type Ending = Finished | End | Else;

// The variables in front of a pipeline, as in `$key, $value := .Pages`.
class Binding {
    readonly names: string[];
    readonly declares: boolean;
    constructor(names: owned<string[]>, declares: boolean) {
        this.names = move(names);
        this.declares = declares;
    }
}

class Parser {
    readonly operations: borrow<Operations, operations>;
    cursor: Cursor;
    definitions: Definition[];
    private readonly start: Place;
    private trims: boolean;      // the last action ended with -}}
    private ending: Ending;

    constructor(source: Source, operations: Operations, start: Place) {
        this.start = move(start);
        this.operations = operations;
        this.cursor = new Cursor(source);
        this.definitions = [];
        this.trims = false;
        this.ending = new Finished();
    }

    private white(this: mut<Parser>): void {
        while (true) {
            const code = this.cursor.code();
            if (code === null || !isWhite(code)) return;
            this.cursor.position = advance(this.cursor.position);
        }
    }

    private closes(): boolean { return this.cursor.sees("}}") || this.cursor.sees("-}}"); }

    private close(this: mut<Parser>): void {
        this.white();
        this.trims = this.cursor.take(45);
        if (!this.cursor.sees("}}")) this.cursor.fail("Expected the end of the action");
        this.cursor.position = advance(advance(this.cursor.position));
    }

    private word(this: mut<Parser>): string {
        const start = this.cursor.position;
        while (true) {
            const code = this.cursor.code();
            if (code === null) break;
            if (!isLetter(code) && !isDigit(code) && code !== 95) break;
            this.cursor.position = advance(this.cursor.position);
        }
        return this.cursor.text.slice(start, this.cursor.position);
    }

    private name(this: mut<Parser>): string {
        this.white();
        if (this.cursor.take(34)) return this.cursor.quoted();
        if (this.cursor.take(96)) return this.rawText();
        this.cursor.fail("Expected a name in quotes");
    }

    private rawText(this: mut<Parser>): string {
        const start = this.cursor.position;
        const end = this.cursor.text.find("`", start);
        if (end === null) this.cursor.fail("The string has no closing quote");
        this.cursor.position = advance(end);
        return this.cursor.text.slice(start, end);
    }

    // Reads the text up to the next action. Returns false at the end.
    private text(this: mut<Parser>, scope: mut<Scope>, body: mut<Statement[]>): boolean {
        const text = this.cursor.text;
        let start = this.cursor.position;
        if (this.trims) {
            while (true) {
                const code = start.code;
                if (code === null || !isWhite(code)) break;
                const next = start.next();
                if (next === null) break;
                start = next;
            }
        }
        const open = text.find("{{", start);
        let end = open ?? text.end;
        if (open === null) {
            this.cursor.position = end;
        } else {
            const second = open.next();
            const afterOpen = second === null ? null : second.next();
            const afterDash = afterOpen === null ? null : afterOpen.next();
            const openCode = afterOpen === null ? uint32(0) : (afterOpen.code ?? 0);
            const dashCode = afterDash === null ? uint32(0) : (afterDash.code ?? 0);
            if (openCode === 45 && isWhite(dashCode)) {
                end = trimBack(open, start);
                this.cursor.position = afterDash ?? open;
            } else {
                this.cursor.position = afterOpen ?? open;
            }
        }
        this.trims = false;
        if (start < end) {
            let output = new Output();
            scope.place = follow(scope.place, text.slice(start, end), output);
            const kept = output.finish();
            if (!kept.isEmpty) body.add(new Literal(kept));
        }
        return open !== null;
    }

    private body(this: mut<Parser>, scope: mut<Scope>): Statement[] {
        let body: Statement[] = [];
        const names = scope.names.count;
        while (this.text(scope, body)) {
            this.white();
            if (this.cursor.sees("/*")) {
                const end = this.cursor.text.find("*/", this.cursor.position);
                if (end === null) this.cursor.fail("The comment is not closed");
                this.cursor.position = advance(advance(end));
                this.close();
                continue;
            }
            const start = this.cursor.position;
            const word = this.word();
            if (word === "end") {
                this.close();
                this.ending = new End();
                scope.leave(names);
                return move(body);
            }
            if (word === "else") {
                this.ending = new Else();
                scope.leave(names);
                return move(body);
            }
            if (this.keyword(word, start, scope, body)) continue;
            this.cursor.position = start;
            this.action(scope, body);
            this.close();
        }
        this.ending = new Finished();
        scope.leave(names);
        return move(body);
    }

    private keyword(
        this: mut<Parser>,
        word: string,
        start: Position,
        scope: mut<Scope>,
        body: mut<Statement[]>
    ): boolean {
        if (word === "if" || word === "with" || word === "range") {
            const statement = this.block(word, start, scope);
            body.add(move(statement));
            return true;
        }
        if (word === "define" || word === "block") {
            const name = this.name();
            if (word === "block") {
                const value = this.optional(scope);
                body.add(new Include(name, move(value), start));
            }
            this.close();
            this.define(name, start);
            return true;
        }
        if (word === "template") {
            const name = this.name();
            const value = this.optional(scope);
            body.add(new Include(name, move(value), start));
        } else if (word === "break" || word === "continue") {
            if (scope.loops === 0) this.cursor.fail("This can only be used in a range");
            body.add(new Leave(word === "continue"));
        } else if (word === "return") {
            const value = this.optional(scope);
            body.add(new Give(move(value)));
        } else return false;
        this.close();
        return true;
    }

    // The value given to a template, or no value if there is none.
    private optional(this: mut<Parser>, scope: mut<Scope>): Expression {
        this.white();
        if (this.closes()) return new Constant(null);
        return this.pipeline(scope);
    }

    private expectEnd(this: mut<Parser>, start: Position): void {
        if (is<End>(this.ending)) return;
        this.cursor.position = start;
        this.cursor.fail("This block has no end");
    }

    private define(this: mut<Parser>, name: string, start: Position): void {
        let scope = new Scope(this.start);
        const body = this.body(scope);
        this.expectEnd(start);
        this.definitions.add(new Definition(name, this.cursor.source, move(body), scope.width));
    }

    private binding(this: mut<Parser>): Binding | null {
        const start = this.cursor.position;
        let names: string[] = [];
        while (this.cursor.take(36)) {
            const name = this.word();
            names.add(name);
            this.white();
            if (!this.cursor.take(44)) break;
            this.white();
        }
        const declares = this.cursor.sees(":=");
        const code = this.cursor.code() ?? 0;
        if (names.count !== 0 && (declares || code === 61)) {
            if (declares) this.cursor.position = advance(advance(this.cursor.position));
            else this.cursor.position = advance(this.cursor.position);
            return new Binding(move(names), declares);
        }
        this.cursor.position = start;
        return null;
    }

    private slot(this: mut<Parser>, scope: mut<Scope>, binding: Binding, index: uint32): uint32 {
        const name = binding.names[index];
        if (binding.declares) return scope.declare(name);
        const slot = scope.find(name);
        if (slot === null || name.isEmpty) this.cursor.fail("There is no variable $" + name);
        return slot;
    }

    private action(this: mut<Parser>, scope: mut<Scope>, body: mut<Statement[]>): void {
        const binding = this.binding();
        const value = this.pipeline(scope);
        if (binding === null) {
            body.add(new Print(move(value), scope.place));
            scope.place = afterAction(scope.place);
            return;
        }
        if (binding.names.count !== 1) this.cursor.fail("Only a range can set two variables");
        const slot = this.slot(scope, binding, 0);
        body.add(new Assign(slot, move(value)));
    }

    // Reads `if`, `with` or `range` from its condition to its end.
    private block(this: mut<Parser>, word: string, start: Position, scope: mut<Scope>): Statement {
        const names = scope.names.count;
        this.white();
        const binding = this.binding();
        const value = this.pipeline(scope);
        let first: uint32 | null = null;
        let second: uint32 | null = null;
        if (binding !== null) {
            const size = binding.names.count;
            if (size > (word === "range" ? uint32(2) : uint32(1))) this.cursor.fail("Too many variables");
            first = this.slot(scope, binding, 0);
            if (size === 2) second = this.slot(scope, binding, 1);
        }
        this.close();
        const before = scope.place;
        if (word === "range") scope.loops += 1;
        const body = this.body(scope);
        if (word === "range") scope.loops -= 1;
        const after = scope.place;
        let other: Statement[] = [];
        if (is<Else>(this.ending)) {
            scope.place = before;
            this.white();
            const next = this.cursor.position;
            const more = this.word();
            if (more === "if" || more === "with") {
                const inner = this.block(more, next, scope);
                other.add(move(inner));
            } else {
                this.close();
                other = this.body(scope);
                this.expectEnd(start);
            }
        } else this.expectEnd(start);
        scope.place = after;
        scope.leave(names);
        if (word === "if") return new If(move(value), first, move(body), move(other));
        if (word === "with") return new With(move(value), first, move(body), move(other));
        // One variable is the value. With two, the first is the key.
        return new Range(move(value), second === null ? null : first, second ?? first, move(body), move(other), start);
    }

    private pipeline(this: mut<Parser>, scope: mut<Scope>): Expression {
        let value = this.operand(scope, null, true);
        this.white();
        while (this.cursor.take(124)) {
            value = this.operand(scope, move(value), true);
            this.white();
        }
        return move(value);
    }

    // The arguments up to the end of a command. A piped value comes last.
    private inputs(
        this: mut<Parser>,
        scope: mut<Scope>,
        piped: owned<Expression | null>,
        inputs: mut<Expression[]>
    ): void {
        while (true) {
            this.white();
            const code = this.cursor.code() ?? 0;
            if (this.cursor.done() || code === 124 || code === 41 || this.closes()) break;
            const input = this.operand(scope, null, false);
            inputs.add(move(input));
        }
        if (piped !== null) inputs.add(move(piped));
    }

    private operand(
        this: mut<Parser>,
        scope: mut<Scope>,
        piped: owned<Expression | null>,
        command: boolean
    ): Expression {
        this.white();
        const start = this.cursor.position;
        const code = this.cursor.code() ?? 0;
        if (isLetter(code)) return this.call(scope, move(piped), command);
        if (code === 36) {
            this.cursor.position = advance(this.cursor.position);
            const name = this.word();
            const slot = scope.find(name);
            if (slot === null) {
                this.cursor.position = start;
                this.cursor.fail("There is no variable $" + name);
            }
            return this.members(new Variable(slot), scope, move(piped), command);
        }
        if (code === 46) {
            const after = start.next();
            const nextCode = after === null ? uint32(0) : (after.code ?? 0);
            if (!isDigit(nextCode)) {
                if (!isLetter(nextCode)) this.cursor.position = advance(this.cursor.position);
                return this.members(new Dot(), scope, move(piped), command);
            }
        }
        if (this.cursor.take(40)) {
            const inner = this.pipeline(scope);
            this.white();
            this.cursor.expect(41, "Expected a closing parenthesis");
            return this.members(move(inner), scope, move(piped), command);
        }
        const value = this.constant();
        return this.members(move(value), scope, move(piped), command);
    }

    private constant(this: mut<Parser>): Expression {
        const start = this.cursor.position;
        if (this.cursor.take(34)) return new Constant(this.cursor.quoted());
        if (this.cursor.take(96)) return new Constant(this.rawText());
        const first = this.cursor.code() ?? 0;
        if (first === 45 || first === 43) this.cursor.position = advance(this.cursor.position);
        while (true) {
            const code = this.cursor.code() ?? 0;
            const beforePos = this.cursor.position.previous();
            const before = beforePos === null ? uint32(0) : (beforePos.code ?? 0);
            const sign = (code === 45 || code === 43) && (before === 101 || before === 69)
                && !this.cursor.sees("-}}");
            if (!isLetter(code) && !isDigit(code) && code !== 46 && code !== 95 && !sign) break;
            this.cursor.position = advance(this.cursor.position);
        }
        const text = this.cursor.text.slice(start, this.cursor.position);
        const integer = readInteger(text);
        if (integer !== null) return new Constant(integer);
        const number = readFloat(text);
        if (number !== null) return new Constant(number);
        this.cursor.position = start;
        this.cursor.fail("Expected a value");
    }

    private memberDot(): boolean {
        if ((this.cursor.code() ?? 0) !== 46) return false;
        const after = this.cursor.position.next();
        if (after === null) return false;
        return isLetter(after.code ?? 0);
    }

    // Reads the members after a value. The last one of a command takes the arguments.
    private members(
        this: mut<Parser>,
        first: owned<Expression>,
        scope: mut<Scope>,
        piped: owned<Expression | null>,
        command: boolean
    ): Expression {
        let value: Expression = move(first);
        while (this.memberDot()) {
            const start = this.cursor.position;
            this.cursor.position = advance(this.cursor.position);
            const name = this.word();
            if (command && (this.cursor.code() ?? 0) !== 46) {
                let inputs: Expression[] = [];
                inputs.add(move(value));
                this.inputs(scope, move(piped), inputs);
                return new Member(name, move(inputs), start);
            }
            let owner: Expression[] = [];
            owner.add(move(value));
            value = new Member(name, move(owner), start);
        }
        if (!command) return move(value);
        const start = this.cursor.position;
        let rest: Expression[] = [];
        this.inputs(scope, move(piped), rest);
        if (rest.count !== 0) {
            this.cursor.position = start;
            this.cursor.fail("Only a function or a method can have arguments");
        }
        return move(value);
    }

    private call(this: mut<Parser>, scope: mut<Scope>, piped: owned<Expression | null>, command: boolean): Expression {
        const start = this.cursor.position;
        let name = this.word();
        if (name === "true" || name === "false") {
            return this.members(new Constant(name === "true"), scope, move(piped), command);
        }
        if (name === "nil") {
            return this.members(new Constant(null), scope, move(piped), command);
        }
        if (name === "and" || name === "or") {
            let inputs: Expression[] = [];
            if (command) this.inputs(scope, move(piped), inputs);
            if (inputs.count === 0) this.cursor.fail("Expected arguments");
            return new Choice(move(inputs), name === "or");
        }
        let operation = this.operations.find(name);
        if (this.memberDot()) {
            const back = this.cursor.position;
            this.cursor.position = advance(this.cursor.position);
            const member = this.word();
            const longer = name + "." + member;
            const found = this.operations.find(longer);
            if (found !== null) {
                operation = found;
                name = longer;
            } else this.cursor.position = back;
        }
        if (operation === null) {
            this.cursor.position = start;
            this.cursor.fail(`There is no function named "${name}"`);
        }
        if (!command || (this.cursor.code() ?? 0) === 46) {
            let none: Expression[] = [];
            const value = this.checked(operation, name, move(none), start);
            return this.members(move(value), scope, move(piped), command);
        }
        let inputs: Expression[] = [];
        this.inputs(scope, move(piped), inputs);
        return this.checked(operation, name, move(inputs), start);
    }

    private checked(
        this: mut<Parser>,
        operation: uint32,
        name: string,
        inputs: owned<Expression[]>,
        start: Position
    ): Expression {
        if (!this.operations.accepts(operation, inputs.count)) {
            this.cursor.position = start;
            this.cursor.fail("Wrong number of arguments for " + name);
        }
        return new Call(operation, name, move(inputs), start);
    }

    whole(this: mut<Parser>): Definition {
        let scope = new Scope(this.start);
        const body = this.body(scope);
        if (!is<Finished>(this.ending)) this.cursor.fail("There is no open block here");
        return new Definition("", this.cursor.source, move(body), scope.width);
    }
}

// `start` says what the text of the template is: HTML or something else.
export function parseTemplate(source: Source, operations: Operations, start: Place): Template {
    let parser = new Parser(source, operations, start);
    const main = parser.whole();
    let definitions: Definition[] = [];
    definitions.add(move(main));
    while (parser.definitions.count !== 0) {
        const item = parser.definitions.pop();
        if (item !== null) definitions.add(move(item));
    }
    return new Template(move(definitions));
}
