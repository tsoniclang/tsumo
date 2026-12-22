import type { Shared } from "tsonic/resources";
import type { Resource } from "../assets/resource.js";
import { at, count } from "../native/list.js";
import { type Builder, builder, codeAt, finish, floatText, integerText, length, numberText, put, slice } from "../native/text.js";
import { Moment } from "../time.js";
import { type Items, Named, type SafeText, safeText, type Subject, type Table, type Value } from "./value.js";

// Writes a value the way `print` does.
export function putValue(output: mut<Builder>, value: Value): void {
    if (value === null) put(output, "<nil>");
    else if (is<boolean>(value)) put(output, value ? "true" : "false");
    else if (is<int64>(value)) put(output, integerText(value));
    else if (is<float64>(value)) put(output, floatText(value));
    else if (is<string>(value)) put(output, value);
    else if (is<SafeText>(value)) put(output, safeText(value));
    else if (is<Named>(value)) put(output, value.name);
    else if (is<Moment>(value)) put(output, value.toText());
    else if (is<Shared<Items>>(value)) {
        put(output, "[");
        for (let i: uint32 = 0; i < count(value.value.values); i += 1) {
            if (i !== 0) put(output, " ");
            putValue(output, at(value.value.values, i));
        }
        put(output, "]");
    } else if (is<Shared<Table>>(value)) {
        put(output, "map[");
        const order = value.value.order();
        for (let i: uint32 = 0; i < count(order); i += 1) {
            if (i !== 0) put(output, " ");
            put(output, value.value.name(at(order, i)));
            put(output, ":");
            putValue(output, value.value.value(at(order, i)));
        }
        put(output, "]");
    } else if (is<Shared<Resource>>(value)) put(output, value.value.name);
    else put(output, value.value.label());
}

// The text of a value in the output of a template. An absent value has none.
export function show(value: Value): string {
    if (value === null) return "";
    if (is<string>(value)) return value;
    let output = builder();
    putValue(output, value);
    return finish(output);
}

function hexDigit(value: uint32): string { return slice("0123456789abcdef", value, value + 1); }

// Also escapes the characters that could end a script element.
export function putQuoted(output: mut<Builder>, text: string): void {
    put(output, "\"");
    let start: uint32 = 0;
    for (let i: uint32 = 0; i < length(text); i += 1) {
        const code = codeAt(text, i);
        const plain = code >= 32 && code !== 34 && code !== 92 && code !== 38 && code !== 60 && code !== 62
            && code !== 0x2028 && code !== 0x2029;
        if (plain) continue;
        put(output, slice(text, start, i));
        start = i + 1;
        if (code === 34) put(output, "\\\"");
        else if (code === 92) put(output, "\\\\");
        else if (code === 10) put(output, "\\n");
        else if (code === 13) put(output, "\\r");
        else if (code === 9) put(output, "\\t");
        else if (code > 0xff) put(output, code === 0x2028 ? "\\u2028" : "\\u2029");
        else {
            put(output, "\\u00");
            put(output, hexDigit(code / 16));
            put(output, hexDigit(code % 16));
        }
    }
    put(output, slice(text, start, length(text)));
    put(output, "\"");
}

function newLine(output: mut<Builder>, prefix: string, indent: string, depth: uint32): void {
    if (length(indent) === 0 && length(prefix) === 0) return;
    put(output, "\n");
    put(output, prefix);
    for (let i: uint32 = 0; i < depth; i += 1) put(output, indent);
}

export function putJson(output: mut<Builder>, value: Value, prefix: string, indent: string, depth: uint32): void {
    if (value === null) put(output, "null");
    else if (is<boolean>(value)) put(output, value ? "true" : "false");
    else if (is<int64>(value)) put(output, integerText(value));
    else if (is<Named>(value)) put(output, integerText(value.number));
    else if (is<float64>(value)) put(output, value - value === 0.0 ? numberText(value) : "null");
    else if (is<Shared<Items>>(value)) {
        const size = count(value.value.values);
        put(output, "[");
        for (let i: uint32 = 0; i < size; i += 1) {
            if (i !== 0) put(output, ",");
            newLine(output, prefix, indent, depth + 1);
            putJson(output, at(value.value.values, i), prefix, indent, depth + 1);
        }
        if (size !== 0) newLine(output, prefix, indent, depth);
        put(output, "]");
    } else if (is<Shared<Table>>(value)) {
        const order = value.value.order();
        put(output, "{");
        for (let i: uint32 = 0; i < count(order); i += 1) {
            if (i !== 0) put(output, ",");
            newLine(output, prefix, indent, depth + 1);
            putQuoted(output, value.value.name(at(order, i)));
            put(output, length(indent) === 0 && length(prefix) === 0 ? ":" : ": ");
            putJson(output, value.value.value(at(order, i)), prefix, indent, depth + 1);
        }
        if (count(order) !== 0) newLine(output, prefix, indent, depth);
        put(output, "}");
    } else if (is<Moment>(value)) putQuoted(output, value.format("2006-01-02T15:04:05Z07:00"));
    else putQuoted(output, show(value));
}

export function jsonOf(value: Value): string {
    let output = builder();
    putJson(output, value, "", "", 0);
    return finish(output);
}
