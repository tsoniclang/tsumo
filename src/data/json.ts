// Reads JSON values into template values.
import type { Source } from "../source";
import { itemsOf, Table, tableOf, type Value } from "../template/value";
import { Cursor, parseNumber } from "./cursor";

function advance(cursor: mut<Cursor>): void {
    const next = cursor.position.next();
    if (next === null) return;
    cursor.position = next;
}

function space(cursor: mut<Cursor>): void {
    while (true) {
        const code = cursor.code();
        if (code === null) return;
        if (code !== " ".code && code !== "\n".code && code !== "\r".code && code !== "\t".code) return;
        advance(cursor);
    }
}

function word(cursor: mut<Cursor>, text: string): boolean {
    const at = cursor.position.after(text);
    if (at === null) return false;
    cursor.position = at;
    return true;
}

function readMap(cursor: mut<Cursor>, depth: uint32): Value {
    let table = new Table(false);
    space(cursor);
    if (cursor.take("}".code)) return tableOf(move(table));
    while (true) {
        space(cursor);
        cursor.expect('"'.code, "Expected a quoted name");
        const name = cursor.quoted();
        space(cursor);
        cursor.expect(":".code, "Expected a colon");
        table.set(name, readValue(cursor, depth + 1));
        space(cursor);
        if (cursor.take("}".code)) return tableOf(move(table));
        cursor.expect(",".code, "Expected a comma or a closing brace");
    }
}

function readList(cursor: mut<Cursor>, depth: uint32): Value {
    let values: Value[] = [];
    space(cursor);
    if (cursor.take("]".code)) return itemsOf(move(values));
    while (true) {
        values.add(readValue(cursor, depth + 1));
        space(cursor);
        if (cursor.take("]".code)) return itemsOf(move(values));
        cursor.expect(",".code, "Expected a comma or a closing bracket");
    }
}

function readValue(cursor: mut<Cursor>, depth: uint32): Value {
    if (depth > 500) cursor.fail("Too many nested values");
    space(cursor);
    if (cursor.take("{".code)) return readMap(cursor, depth);
    if (cursor.take("[".code)) return readList(cursor, depth);
    if (cursor.take('"'.code)) return cursor.quoted();
    if (word(cursor, "true")) return true;
    if (word(cursor, "false")) return false;
    if (word(cursor, "null")) return null;
    const start = cursor.position;
    while (!cursor.done()) {
        const code = cursor.code();
        if (code === null) break;
        if (code <= " ".code || code === ",".code || code === "]".code || code === "}".code) break;
        advance(cursor);
    }
    const text = cursor.text.slice(start, cursor.position);
    const first = text.start.code;
    const second = text.start.next();
    const mark = second === null ? null : second.code;
    const signed = first !== null && first === "+".code;
    const radix = mark !== null && (mark === "x".code || mark === "o".code || mark === "b".code);
    const number = signed || radix ? null : parseNumber(text);
    if (number === null) {
        cursor.position = start;
        cursor.fail("Expected a value");
    }
    return number;
}

export function readJson(cursor: mut<Cursor>): Value {
    cursor.strict = true;
    return readValue(cursor, 0);
}

export function parseJson(source: Source): Value {
    let cursor = new Cursor(source);
    cursor.strict = true;
    const value = readValue(cursor, 0);
    space(cursor);
    if (!cursor.done()) cursor.fail("Unexpected text after the value");
    return move(value);
}
