import { append, createList } from "../native/list.js";
import { codeAt, length, slice } from "../native/text.js";
import type { Source } from "../source.js";
import { itemsOf, Table, tableOf, type Value } from "../template/value.js";
import { Cursor, parseNumber } from "./cursor.js";

function space(cursor: mut<Cursor>): void {
    while (cursor.code() === 32 || cursor.code() === 10 || cursor.code() === 13 || cursor.code() === 9) cursor.position += 1;
}

function word(cursor: mut<Cursor>, text: string): boolean {
    if (!cursor.sees(text)) return false;
    cursor.position += length(text);
    return true;
}

function readMap(cursor: mut<Cursor>, depth: uint32): Value {
    let table = new Table(false);
    space(cursor);
    if (cursor.take(125)) return tableOf(move(table));
    while (true) {
        space(cursor);
        cursor.expect(34, "Expected a quoted name");
        const name = cursor.quoted();
        space(cursor);
        cursor.expect(58, "Expected a colon");
        table.set(name, readValue(cursor, depth + 1));
        space(cursor);
        if (cursor.take(125)) return tableOf(move(table));
        cursor.expect(44, "Expected a comma or a closing brace");
    }
}

function readList(cursor: mut<Cursor>, depth: uint32): Value {
    let values = createList<Value>();
    space(cursor);
    if (cursor.take(93)) return itemsOf(move(values));
    while (true) {
        append<Value>(values, readValue(cursor, depth + 1));
        space(cursor);
        if (cursor.take(93)) return itemsOf(move(values));
        cursor.expect(44, "Expected a comma or a closing bracket");
    }
}

function readValue(cursor: mut<Cursor>, depth: uint32): Value {
    if (depth > 500) cursor.fail("Too many nested values");
    space(cursor);
    if (cursor.take(123)) return readMap(cursor, depth);
    if (cursor.take(91)) return readList(cursor, depth);
    if (cursor.take(34)) return cursor.quoted();
    if (word(cursor, "true")) return true;
    if (word(cursor, "false")) return false;
    if (word(cursor, "null")) return null;
    const start = cursor.position;
    while (!cursor.done() && cursor.code() > 32 && cursor.code() !== 44 && cursor.code() !== 93 && cursor.code() !== 125) cursor.position += 1;
    const text = slice(cursor.text, start, cursor.position);
    const mark = codeAt(text, 1);
    const number = codeAt(text, 0) === 43 || mark === 120 || mark === 111 || mark === 98 ? null : parseNumber(text);
    if (number === null) {
        cursor.position = start;
        cursor.fail("Expected a value");
    }
    return number;
}

// Reads one value and leaves the cursor behind it.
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
