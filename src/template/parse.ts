import { isDigit, isLetter, isWhite, trimEnd } from "../characters.js";
import { Cursor } from "../data/cursor.js";
import { append, at, count, createList, type List, pop } from "../native/list.js";
import { builder, codeAt, concat, find, finish, length, slice, toFloat, toInteger } from "../native/text.js";
import type { Source } from "../source.js";
import type { Operations } from "./operations.js";
import { afterAction, follow, type Place } from "./place.js";
import {
    Assign, Call, Choice, Constant, Dot, type Expression, Give, If, Include, Leave, Literal, Member, Print, Range,
    type Statement, Variable, With,
} from "./run.js";
import { Definition, Template } from "./templates.js";

// The names that can be used at one point, and the place in the page there.
class Scope {
    names: List<string>;
    width: uint32;
    loops: uint32;
    place: Place;

    constructor(place: Place) {
        this.names = createList<string>();
        append<string>(this.names, "");
        this.width = 1;
        this.loops = 0;
        this.place = place;
    }

    declare(this: mut<Scope>, name: string): uint32 {
        append<string>(this.names, name);
        if (count(this.names) > this.width) this.width = count(this.names);
        return count(this.names) - 1;
    }

    find(name: string): uint32 | null {
        for (let i = count(this.names); i > 0; i -= 1) if (at(this.names, i - 1) === name) return i - 1;
        return null;
    }

    leave(this: mut<Scope>, size: uint32): void {
        while (count(this.names) > size) pop<string>(this.names);
    }
}

// What ended a body.
class Finished {}
class End {}
class Else {}
type Ending = Finished | End | Else;

// The variables in front of a pipeline, as in `$key, $value := .Pages`.
class Binding {
    readonly names: List<string>;
    readonly declares: boolean;
    constructor(names: owned<List<string>>, declares: boolean) {
        this.names = move(names);
        this.declares = declares;
    }
}

class Parser {
    readonly operations: borrow<Operations, operations>;
    cursor: Cursor;
    definitions: List<Definition>;
    private readonly start: Place;
    private trims: boolean;      // the last action ended with -}}
    private ending: Ending;

    constructor(source: Source, operations: Operations, start: Place) {
        this.start = start;
        this.operations = operations;
        this.cursor = new Cursor(source);
        this.definitions = createList<Definition>();
        this.trims = false;
        this.ending = new Finished();
    }

    private white(this: mut<Parser>): void { while (isWhite(this.cursor.code())) this.cursor.position += 1; }

    private closes(): boolean { return this.cursor.sees("}}") || this.cursor.sees("-}}"); }

    private close(this: mut<Parser>): void {
        this.white();
        this.trims = this.cursor.take(45);
        if (!this.cursor.sees("}}")) this.cursor.fail("Expected the end of the action");
        this.cursor.position += 2;
    }

    private word(this: mut<Parser>): string {
        const start = this.cursor.position;
        while (isLetter(this.cursor.code()) || isDigit(this.cursor.code()) || this.cursor.code() === 95) this.cursor.position += 1;
        return slice(this.cursor.text, start, this.cursor.position);
    }

    private name(this: mut<Parser>): string {
        this.white();
        if (this.cursor.take(34)) return this.cursor.quoted();
        if (this.cursor.take(96)) return this.rawText();
        this.cursor.fail("Expected a name in quotes");
    }

    private rawText(this: mut<Parser>): string {
        const start = this.cursor.position;
        const end = find(this.cursor.text, "`", start);
        if (end === null) this.cursor.fail("The string has no closing quote");
        this.cursor.position = end + 1;
        return slice(this.cursor.text, start, end);
    }

    // Reads the text up to the next action. Returns false at the end.
    private text(this: mut<Parser>, scope: mut<Scope>, body: mut<List<Statement>>): boolean {
        const text = this.cursor.text;
        let start = this.cursor.position;
        if (this.trims) while (isWhite(codeAt(text, start))) start += 1;
        const open = find(text, "{{", start);
        let end = open ?? length(text);
        if (open !== null && codeAt(text, open + 2) === 45 && isWhite(codeAt(text, open + 3))) {
            end = trimEnd(slice(text, 0, open), start);
            this.cursor.position = open + 3;
        } else this.cursor.position = open === null ? end : open + 2;
        this.trims = false;
        if (end > start) {
            let output = builder();
            scope.place = follow(scope.place, slice(text, start, end), output);
            const kept = finish(output);
            if (length(kept) !== 0) append<Statement>(body, new Literal(kept));
        }
        return open !== null;
    }

    private body(this: mut<Parser>, scope: mut<Scope>): List<Statement> {
        let body = createList<Statement>();
        const names = count(scope.names);
        while (this.text(scope, body)) {
            this.white();
            if (this.cursor.sees("/*")) {
                const end = find(this.cursor.text, "*/", this.cursor.position);
                if (end === null) this.cursor.fail("The comment is not closed");
                this.cursor.position = end + 2;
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

    private keyword(this: mut<Parser>, word: string, start: uint32, scope: mut<Scope>, body: mut<List<Statement>>): boolean {
        if (word === "if" || word === "with" || word === "range") {
            const statement = this.block(word, start, scope);
            append<Statement>(body, move(statement));
            return true;
        }
        if (word === "define" || word === "block") {
            const name = this.name();
            if (word === "block") {
                const value = this.optional(scope);
                append<Statement>(body, new Include(name, move(value), start));
            }
            this.close();
            this.define(name, start);
            return true;
        }
        if (word === "template") {
            const name = this.name();
            const value = this.optional(scope);
            append<Statement>(body, new Include(name, move(value), start));
        } else if (word === "break" || word === "continue") {
            if (scope.loops === 0) this.cursor.fail("This can only be used in a range");
            append<Statement>(body, new Leave(word === "continue"));
        } else if (word === "return") {
            const value = this.optional(scope);
            append<Statement>(body, new Give(move(value)));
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

    private expectEnd(this: mut<Parser>, start: uint32): void {
        if (is<End>(this.ending)) return;
        this.cursor.position = start;
        this.cursor.fail("This block has no end");
    }

    private define(this: mut<Parser>, name: string, start: uint32): void {
        let scope = new Scope(this.start);
        const body = this.body(scope);
        this.expectEnd(start);
        append<Definition>(this.definitions, new Definition(name, this.cursor.source, move(body), scope.width));
    }

    private binding(this: mut<Parser>): Binding | null {
        const start = this.cursor.position;
        let names = createList<string>();
        while (this.cursor.take(36)) {
            const name = this.word();
            append<string>(names, name);
            this.white();
            if (!this.cursor.take(44)) break;
            this.white();
        }
        const declares = this.cursor.sees(":=");
        if (count(names) !== 0 && (declares || this.cursor.code() === 61)) {
            this.cursor.position += declares ? uint32(2) : uint32(1);
            return new Binding(move(names), declares);
        }
        this.cursor.position = start;
        return null;
    }

    private slot(this: mut<Parser>, scope: mut<Scope>, binding: Binding, index: uint32): uint32 {
        const name = at(binding.names, index);
        if (binding.declares) return scope.declare(name);
        const slot = scope.find(name);
        if (slot === null || length(name) === 0) this.cursor.fail(concat("There is no variable $", name));
        return slot;
    }

    private action(this: mut<Parser>, scope: mut<Scope>, body: mut<List<Statement>>): void {
        const binding = this.binding();
        const value = this.pipeline(scope);
        if (binding === null) {
            append<Statement>(body, new Print(move(value), scope.place));
            scope.place = afterAction(scope.place);
            return;
        }
        if (count(binding.names) !== 1) this.cursor.fail("Only a range can set two variables");
        const slot = this.slot(scope, binding, 0);
        append<Statement>(body, new Assign(slot, move(value)));
    }

    // Reads `if`, `with` or `range` from its condition to its end.
    private block(this: mut<Parser>, word: string, start: uint32, scope: mut<Scope>): Statement {
        const names = count(scope.names);
        this.white();
        const binding = this.binding();
        const value = this.pipeline(scope);
        let first: uint32 | null = null;
        let second: uint32 | null = null;
        if (binding !== null) {
            const size = count(binding.names);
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
        let otherwise = createList<Statement>();
        if (is<Else>(this.ending)) {
            scope.place = before;
            this.white();
            const next = this.cursor.position;
            const more = this.word();
            if (more === "if" || more === "with") {
                const inner = this.block(more, next, scope);
                append<Statement>(otherwise, move(inner));
            } else {
                this.close();
                otherwise = this.body(scope);
                this.expectEnd(start);
            }
        } else this.expectEnd(start);
        scope.place = after;
        scope.leave(names);
        if (word === "if") return new If(move(value), first, move(body), move(otherwise));
        if (word === "with") return new With(move(value), first, move(body), move(otherwise));
        // One variable is the value. With two, the first is the key.
        return new Range(move(value), second === null ? null : first, second ?? first, move(body), move(otherwise), start);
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
    private inputs(this: mut<Parser>, scope: mut<Scope>, piped: owned<Expression | null>, inputs: mut<List<Expression>>): void {
        while (true) {
            this.white();
            const code = this.cursor.code();
            if (this.cursor.done() || code === 124 || code === 41 || this.closes()) break;
            const input = this.operand(scope, null, false);
            append<Expression>(inputs, move(input));
        }
        if (piped !== null) append<Expression>(inputs, move(piped));
    }

    private operand(this: mut<Parser>, scope: mut<Scope>, piped: owned<Expression | null>, command: boolean): Expression {
        this.white();
        const start = this.cursor.position;
        const code = this.cursor.code();
        if (isLetter(code)) return this.call(scope, move(piped), command);
        if (code === 36) {
            this.cursor.position += 1;
            const name = this.word();
            const slot = scope.find(name);
            if (slot === null) {
                this.cursor.position = start;
                this.cursor.fail(concat("There is no variable $", name));
            }
            return this.members(new Variable(slot), scope, move(piped), command);
        }
        if (code === 46 && !isDigit(codeAt(this.cursor.text, start + 1))) {
            if (!isLetter(codeAt(this.cursor.text, start + 1))) this.cursor.position += 1;
            return this.members(new Dot(), scope, move(piped), command);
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
        if (this.cursor.code() === 45 || this.cursor.code() === 43) this.cursor.position += 1;
        while (true) {
            const code = this.cursor.code();
            const before = codeAt(this.cursor.text, this.cursor.position - 1);
            const sign = (code === 45 || code === 43) && (before === 101 || before === 69) && !this.cursor.sees("-}}");
            if (!isLetter(code) && !isDigit(code) && code !== 46 && code !== 95 && !sign) break;
            this.cursor.position += 1;
        }
        const text = slice(this.cursor.text, start, this.cursor.position);
        const integer = toInteger(text);
        if (integer !== null) return new Constant(integer);
        const number = toFloat(text);
        if (number !== null) return new Constant(number);
        this.cursor.position = start;
        this.cursor.fail("Expected a value");
    }

    // Reads the members after a value. The last one of a command takes the arguments.
    private members(this: mut<Parser>, first: owned<Expression>, scope: mut<Scope>, piped: owned<Expression | null>, command: boolean): Expression {
        let value: Expression = move(first);
        while (this.cursor.code() === 46 && isLetter(codeAt(this.cursor.text, this.cursor.position + 1))) {
            const start = this.cursor.position;
            this.cursor.position += 1;
            const name = this.word();
            if (command && this.cursor.code() !== 46) {
                let inputs = createList<Expression>();
                append<Expression>(inputs, move(value));
                this.inputs(scope, move(piped), inputs);
                return new Member(name, move(inputs), start);
            }
            let owner = createList<Expression>();
            append<Expression>(owner, move(value));
            value = new Member(name, move(owner), start);
        }
        if (!command) return move(value);
        const start = this.cursor.position;
        let rest = createList<Expression>();
        this.inputs(scope, move(piped), rest);
        if (count(rest) !== 0) {
            this.cursor.position = start;
            this.cursor.fail("Only a function or a method can have arguments");
        }
        return move(value);
    }

    private call(this: mut<Parser>, scope: mut<Scope>, piped: owned<Expression | null>, command: boolean): Expression {
        const start = this.cursor.position;
        let name = this.word();
        if (name === "true" || name === "false") return this.members(new Constant(name === "true"), scope, move(piped), command);
        if (name === "nil") return this.members(new Constant(null), scope, move(piped), command);
        if (name === "and" || name === "or") {
            let inputs = createList<Expression>();
            if (command) this.inputs(scope, move(piped), inputs);
            if (count(inputs) === 0) this.cursor.fail("Expected arguments");
            return new Choice(move(inputs), name === "or");
        }
        let operation = this.operations.find(name);
        if (this.cursor.code() === 46 && isLetter(codeAt(this.cursor.text, this.cursor.position + 1))) {
            const back = this.cursor.position;
            this.cursor.position += 1;
            const member = this.word();
            const longer = concat(concat(name, "."), member);
            const found = this.operations.find(longer);
            if (found !== null) {
                operation = found;
                name = longer;
            } else this.cursor.position = back;
        }
        if (operation === null) {
            this.cursor.position = start;
            this.cursor.fail(concat(concat("There is no function named \"", name), "\""));
        }
        if (!command || this.cursor.code() === 46) {
            const value = this.checked(operation, name, createList<Expression>(), start);
            return this.members(move(value), scope, move(piped), command);
        }
        let inputs = createList<Expression>();
        this.inputs(scope, move(piped), inputs);
        return this.checked(operation, name, move(inputs), start);
    }

    private checked(this: mut<Parser>, operation: uint32, name: string, inputs: owned<List<Expression>>, start: uint32): Expression {
        if (!this.operations.accepts(operation, count(inputs))) {
            this.cursor.position = start;
            this.cursor.fail(concat("Wrong number of arguments for ", name));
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
    let definitions = createList<Definition>();
    append<Definition>(definitions, move(main));
    while (count(parser.definitions) !== 0) append<Definition>(definitions, pop<Definition>(parser.definitions));
    return new Template(move(definitions));
}
