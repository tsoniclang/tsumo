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
    const sign = zeros && first !== null && first === 45;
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
    if (verb === 118) {
        putValue(output, value);
        return;
    }
    if (verb === 84) {
        output.add(goName(value));
        return;
    }
    if (verb === 115 && !is<int64 | float64 | boolean>(value) && value !== null) {
        const text = show(value);
        output.add(digits === null ? text : text.slice(text.start, offsetOf(text, digits)));
        return;
    }
    if (verb === 113 && is<string | SafeText>(value)) {
        putQuoted(output, show(value));
        return;
    }
    if (verb === 116 && is<boolean>(value)) {
        putValue(output, value);
        return;
    }
    if (is<Named>(value)) {
        putVerb(output, value.number, verb, digits, wrong);
        return;
    }
    if (is<int64>(value)) {
        if (verb === 100 || verb === 120 || verb === 88 || verb === 111 || verb === 98) {
            const base: int64 = verb === 100 ? 10 : verb === 111 ? 8 : verb === 98 ? 2 : 16;
            const text = radix(value, base);
            output.add(verb === 88 ? text.upper() : text);
            return;
        }
    }
    if (is<float64>(value)) {
        if (verb === 102 || verb === 70) {
            output.add(writeFixed(value, digits ?? 6));
            return;
        }
        if (verb === 103) {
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
        if (afterCode !== null && afterCode === 37) {
            output.add("%");
            const nextChar = i.next();
            if (nextChar === null) break;
            i = nextChar;
            continue;
        }
        let left = false;
        let zeros = false;
        let plus = false;
        while (i < layout.end) {
            const flag = i.code;
            if (flag === null || (flag !== 45 && flag !== 48 && flag !== 43 && flag !== 35)) break;
            if (flag === 45) left = true;
            if (flag === 48) zeros = true;
            if (flag === 43) plus = true;
            const nextChar = i.next();
            if (nextChar === null) break;
            i = nextChar;
        }
        let width: uint32 = 0;
        while (i < layout.end) {
            const code = i.code;
            if (code === null || !isDigit(code)) break;
            width = width * 10 + code - 48;
            const nextChar = i.next();
            if (nextChar === null) break;
            i = nextChar;
        }
        let digits: uint32 | null = null;
        if (i < layout.end) {
            const dotCode = i.code;
            if (dotCode !== null && dotCode === 46) {
                const afterDot = i.next();
                if (afterDot !== null) {
                    i = afterDot;
                    let size: uint32 = 0;
                    while (i < layout.end) {
                        const code = i.code;
                        if (code === null || !isDigit(code)) break;
                        size = size * 10 + code - 48;
                        const nextChar = i.next();
                        if (nextChar === null) break;
                        i = nextChar;
                    }
                    digits = size;
                }
            }
        }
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
        if (plus && is<int64 | float64>(value)) {
            const shown = show(value);
            const firstCode = shown.start.code;
            if (firstCode === null || firstCode !== 45) part.add("+");
        }
        putVerb(part, value, verbCode, digits, verb);
        putPadded(output, part.join(""), width, left, zeros);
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
