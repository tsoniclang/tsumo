// Template values as text, quoted text and JSON.
import { type Arguments, typeName } from "../values/arguments";
import type { Resource } from "../values/resource";
import { writeFloat } from "../text/numbers";
import { Moment } from "../text/time";
import { type Items, Named, type SafeText, safeText, type Subject, type Table, type Value } from "../values/value";

const quote: string = '"';
const slash: string = "\\";

function putItems(output: mut<string[]>, items: Items): void {
    output.add("[");
    let first = true;
    for (const item of items.values) {
        if (!first) output.add(" ");
        first = false;
        putValue(output, item);
    }
    output.add("]");
}

function putTable(output: mut<string[]>, table: Table): void {
    output.add("map[");
    let first = true;
    for (const name of table.names()) {
        if (!first) output.add(" ");
        first = false;
        output.add(name);
        output.add(":");
        putValue(output, table.value(name));
    }
    output.add("]");
}

export function putValue(output: mut<string[]>, value: Value): void {
    if (value === null) output.add("<nil>");
    else if (is<boolean>(value)) output.add(value ? "true" : "false");
    else if (is<int64>(value)) output.add(`${value}`);
    else if (is<float64>(value)) output.add(writeFloat(value));
    else if (is<string>(value)) output.add(value);
    else if (is<SafeText>(value)) output.add(safeText(value));
    else if (is<Named>(value)) output.add(value.name);
    else if (is<Moment>(value)) output.add(value.toText());
    else if (is<Shared<Items>>(value)) putItems(output, value.value);
    else if (is<Shared<Table>>(value)) putTable(output, value.value);
    else if (is<Shared<Resource>>(value)) output.add(value.value.name);
    else output.add(value.value.label());
}

export function show(value: Value): string {
    if (value === null) return "";
    if (is<string>(value)) return value;
    let output: string[] = [];
    putValue(output, value);
    return output.join("");
}

// The text that a value becomes where a text is needed: the input of a function or a setting. A number up to 1e21 has no
// exponent then, as it has when it is printed.
export function textOf(value: Value): string {
    if (is<float64>(value) && value > -1e21 && value < 1e21 && (value >= 1e-6 || value <= -1e-6)) return `${value}`;
    return show(value);
}

// A template argument can stand for a scalar text only.
export function argumentText(input: Arguments, index: uint32): string {
    const value = input.at(index);
    if (is<Shared<Items>>(value) || is<Shared<Table>>(value) || is<Shared<Subject>>(value)) {
        input.fail(`expected text, found ${typeName(value)}`);
    }
    return textOf(value);
}

function hexDigit(value: uint32): string {
    const base: uint32 = value < 10 ? "0".code : 87;
    return string.fromCode(base + value) ?? "";
}

function isPlainCode(code: uint32): boolean {
    return code >= " ".code && code !== '"'.code && code !== "\\".code && code !== "&".code
        && code !== "<".code && code !== ">".code && code !== 0x2028 && code !== 0x2029;
}

function escapeCode(code: uint32): string {
    if (code === '"'.code) return slash + quote;
    if (code === "\\".code) return slash + slash;
    if (code === 10) return slash + "n";
    if (code === 13) return slash + "r";
    if (code === 9) return slash + "t";
    if (code === 0x2028) return slash + "u2028";
    if (code === 0x2029) return slash + "u2029";
    return slash + "u00" + hexDigit(code / 16) + hexDigit(code % 16);
}

export function putQuoted(output: mut<string[]>, text: string): void {
    output.add(quote);
    let start = text.start;
    let at = start;
    while (at < text.end) {
        const code = at.code;
        if (code === null) break;
        const next = at.next();
        if (next === null) break;
        if (!isPlainCode(code)) {
            output.add(text.slice(start, at));
            output.add(escapeCode(code));
            start = next;
        }
        at = next;
    }
    output.add(text.slice(start, text.end));
    output.add(quote);
}

function newLine(output: mut<string[]>, prefix: string, indent: string, depth: uint32): void {
    if (indent.isEmpty && prefix.isEmpty) return;
    output.add("\n");
    output.add(prefix);
    for (let i: uint32 = 0; i < depth; i += 1) output.add(indent);
}

function putJsonItems(
    output: mut<string[]>,
    items: Items,
    prefix: string,
    indent: string,
    depth: uint32
): void {
    const size = items.values.count;
    output.add("[");
    for (let i: uint32 = 0; i < size; i += 1) {
        if (i !== 0) output.add(",");
        newLine(output, prefix, indent, depth + 1);
        putJson(output, items.values[i], prefix, indent, depth + 1);
    }
    if (size !== 0) newLine(output, prefix, indent, depth);
    output.add("]");
}

function putJsonTable(
    output: mut<string[]>,
    table: Table,
    prefix: string,
    indent: string,
    depth: uint32
): void {
    const names = table.names();
    const size = names.count;
    output.add("{");
    let first = true;
    for (const name of names) {
        if (!first) output.add(",");
        first = false;
        newLine(output, prefix, indent, depth + 1);
        putQuoted(output, name);
        output.add(indent.isEmpty && prefix.isEmpty ? ":" : ": ");
        putJson(output, table.value(name), prefix, indent, depth + 1);
    }
    if (size !== 0) newLine(output, prefix, indent, depth);
    output.add("}");
}

export function putJson(output: mut<string[]>, value: Value, prefix: string, indent: string, depth: uint32): void {
    if (value === null) output.add("null");
    else if (is<boolean>(value)) output.add(value ? "true" : "false");
    else if (is<int64>(value)) output.add(`${value}`);
    else if (is<Named>(value)) output.add(`${value.number}`);
    else if (is<float64>(value)) output.add(value - value === 0.0 ? `${value}` : "null");
    else if (is<Shared<Items>>(value)) putJsonItems(output, value.value, prefix, indent, depth);
    else if (is<Shared<Table>>(value)) putJsonTable(output, value.value, prefix, indent, depth);
    else if (is<Moment>(value)) putQuoted(output, value.format("2006-01-02T15:04:05Z07:00"));
    else putQuoted(output, show(value));
}

export function jsonOf(value: Value): string {
    let output: string[] = [];
    putJson(output, value, "", "", 0);
    return output.join("");
}
