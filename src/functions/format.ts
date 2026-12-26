// Values as text by the rules of printf in Go.
import { characters, isDigit, offsetOf } from "../text/characters";
import { writeFixed } from "../text/numbers";
import type { Arguments } from "../values/arguments";
import { argumentText, putQuoted, putValue, show } from "../format/show";
import { type Items, Named, type SafeText, type Table, type Value } from "../values/value";

function putPadded(output: mut<string[]>, text: string, width: uint32, left: boolean, zeros: boolean): void {
    const size = characters(text);
    if (left) output.add(text);
    const first = text.start.code;
    const sign = zeros && first !== null && first === "-".code;
    if (sign) output.add("-");
    for (let i = size; i < width; i += 1) output.add(zeros && !left ? "0" : " ");
    if (!left) {
        if (sign) {
            const after = text.start.next();
            output.add(after === null ? "" : text.slice(after));
        } else {
            output.add(text);
        }
    }
}

function radix(value: int64, base: int64): string {
    if (value < 0) return "-" + radix(-value, base);
    const digit = uint32(value % base);
    const digits = "0123456789abcdef";
    const at = offsetOf(digits, digit);
    const next = at.next();
    const last = next === null ? digits.slice(at) : digits.slice(at, next);
    return value < base ? last : radix(value / base, base) + last;
}

function goName(value: Value): string {
    if (value === null) return "<nil>";
    if (is<boolean>(value)) return "bool";
    if (is<int64>(value)) return "int";
    if (is<float64>(value)) return "float64";
    if (is<string>(value)) return "string";
    if (is<SafeText>(value)) return "template.HTML";
    if (is<Shared<Items>>(value)) return "[]interface {}";
    if (is<Named>(value)) return "time.Month";
    return is<Shared<Table>>(value) ? "map[string]interface {}" : "time.Time";
}

function putVerb(output: mut<string[]>, value: Value, verb: uint32, digits: uint32 | null, wrong: string): void {
    if (verb === "v".code) {
        putValue(output, value);
        return;
    }
    if (verb === "T".code) {
        output.add(goName(value));
        return;
    }
    if (verb === "s".code && !is<int64 | float64 | boolean>(value) && value !== null) {
        const text = show(value);
        output.add(digits === null ? text : text.slice(text.start, offsetOf(text, digits)));
        return;
    }
    if (verb === "q".code && is<string | SafeText>(value)) {
        putQuoted(output, show(value));
        return;
    }
    if (verb === "t".code && is<boolean>(value)) {
        putValue(output, value);
        return;
    }
    if (is<Named>(value)) {
        putVerb(output, value.number, verb, digits, wrong);
        return;
    }
    if (is<int64>(value)) {
        if (verb === "d".code || verb === "x".code || verb === "X".code || verb === "o".code || verb === "b".code) {
            const base: int64 = verb === "d".code ? 10 : verb === "o".code ? 8 : verb === "b".code ? 2 : 16;
            const text = radix(value, base);
            output.add(verb === "X".code ? text.upper() : text);
            return;
        }
    }
    if (is<float64>(value)) {
        if (verb === "f".code || verb === "F".code) {
            output.add(writeFixed(value, digits ?? 6));
            return;
        }
        if (verb === "g".code) {
            putValue(output, value);
            return;
        }
    }
    output.add("%!");
    output.add(wrong);
    output.add("(");
    output.add(goName(value));
    if (value !== null) {
        output.add("=");
        putValue(output, value);
    }
    output.add(")");
}

// The flags and the two decimal fields after % stop just before the verb.
class Directive {
    readonly left: boolean;
    readonly zeros: boolean;
    readonly plus: boolean;
    readonly width: uint32;
    readonly digits: uint32 | null;
    readonly verb: Position;

    constructor(start: Position, end: Position) {
        let i = start;
        let left = false;
        let zeros = false;
        let plus = false;
        while (i < end) {
            const flag = i.code;
            if (flag === null || (flag !== "-".code && flag !== "0".code && flag !== "+".code && flag !== "#".code)) break;
            if (flag === "-".code) left = true;
            if (flag === "0".code) zeros = true;
            if (flag === "+".code) plus = true;
            const nextChar = i.next();
            if (nextChar === null) break;
            i = nextChar;
        }
        this.left = left;
        this.zeros = zeros;
        this.plus = plus;
        let width: uint32 | null = null;
        let number: uint32 = 0;
        while (i < end) {
            const code = i.code;
            if (code === null) break;
            if (isDigit(code)) number = number * 10 + code - "0".code;
            else if (width === null && code === ".".code) {
                width = number;
                number = 0;
            } else break;
            const next = i.next();
            if (next === null) break;
            i = next;
        }
        this.width = width ?? number;
        this.digits = width === null ? null : number;
        this.verb = i;
    }
}

export function format(input: mut<Arguments>): string {
    const layout = argumentText(input, 0);
    let output: string[] = [];
    let next: uint32 = 1;
    let i = layout.start;
    while (i < layout.end) {
        const found = layout.find("%", i);
        const start = found ?? layout.end;
        output.add(layout.slice(i, start));
        if (start === layout.end) break;
        const afterPercent = start.next();
        if (afterPercent === null) break;
        i = afterPercent;
        const afterCode = i.code;
        if (afterCode !== null && afterCode === "%".code) {
            output.add("%");
            const nextChar = i.next();
            if (nextChar === null) break;
            i = nextChar;
            continue;
        }
        const field = new Directive(i, layout.end);
        i = field.verb;
        if (i === layout.end) {
            output.add("%!(NOVERB)");
            break;
        }
        const verbEnd = i.next() ?? layout.end;
        const verb = layout.slice(i, verbEnd);
        const verbCode = i.code ?? 0;
        i = verbEnd;
        if (next >= input.size()) {
            output.add("%!");
            output.add(verb);
            output.add("(MISSING)");
            continue;
        }
        const value = input.at(next);
        next += 1;
        let part: string[] = [];
        if (field.plus && is<int64 | float64>(value)) {
            const shown = show(value);
            const firstCode = shown.start.code;
            if (firstCode === null || firstCode !== "-".code) part.add("+");
        }
        putVerb(part, value, verbCode, field.digits, verb);
        putPadded(output, part.join(""), field.width, field.left, field.zeros);
    }
    if (next < input.size()) {
        output.add("%!(EXTRA ");
        for (let extra = next; extra < input.size(); extra += 1) {
            if (extra !== next) output.add(", ");
            output.add(goName(input.at(extra)));
            output.add("=");
            putValue(output, input.at(extra));
        }
        output.add(")");
    }
    return output.join("");
}

// Adjacent values get a space between them unless one of them is text.
export function printAll(input: mut<Arguments>, line: boolean): string {
    let output: string[] = [];
    for (let i: uint32 = 0; i < input.size(); i += 1) {
        const apart = i !== 0 && (line || (!is<string>(input.at(i - 1)) && !is<string>(input.at(i))));
        if (apart) output.add(" ");
        putValue(output, input.at(i));
    }
    if (line) output.add("\n");
    return output.join("");
}

export function joinAll(input: mut<Arguments>): string {
    let output: string[] = [];
    for (let i: uint32 = 0; i < input.size(); i += 1) output.add(argumentText(input, i));
    return output.join("");
}
