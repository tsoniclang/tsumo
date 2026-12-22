import { type Builder, builder, codeAt, finish, length, put, slice } from "../native/text.js";
import { addNumber, Cursor } from "./cursor.js";
import { Data, dataBoolean, dataDate, dataFloat, dataInteger, dataList, dataMap, dataString } from "./data.js";

function space(cursor: mut<Cursor>): void {
    while (cursor.code() === 32 || cursor.code() === 10 || cursor.code() === 13 || cursor.code() === 9) cursor.position += 1;
}

function word(cursor: mut<Cursor>, text: string): boolean {
    if (!cursor.sees(text)) return false;
    cursor.position += length(text);
    return true;
}

function readValue(cursor: mut<Cursor>, data: mut<Data>, parent: uint32, key: string, depth: uint32): void {
    if (depth > 500) cursor.fail("Too many nested values");
    space(cursor);
    const start = cursor.position;
    if (cursor.take(123)) {
        const map = data.add(parent, key, dataMap, "", 0.0);
        space(cursor);
        if (cursor.take(125)) return;
        while (true) {
            space(cursor);
            cursor.expect(34, "Expected a quoted name");
            const name = cursor.quoted();
            space(cursor);
            cursor.expect(58, "Expected a colon");
            readValue(cursor, data, map, name, depth + 1);
            space(cursor);
            if (cursor.take(125)) return;
            cursor.expect(44, "Expected a comma or a closing brace");
        }
    }
    if (cursor.take(91)) {
        const list = data.add(parent, key, dataList, "", 0.0);
        space(cursor);
        if (cursor.take(93)) return;
        while (true) {
            readValue(cursor, data, list, "", depth + 1);
            space(cursor);
            if (cursor.take(93)) return;
            cursor.expect(44, "Expected a comma or a closing bracket");
        }
    }
    if (cursor.take(34)) {
        const text = cursor.quoted();
        data.addText(parent, key, text);
    } else if (word(cursor, "true")) data.addBoolean(parent, key, true);
    else if (word(cursor, "false")) data.addBoolean(parent, key, false);
    else if (word(cursor, "null")) data.addNull(parent, key);
    else {
        while (!cursor.done() && cursor.code() > 32 && cursor.code() !== 44 && cursor.code() !== 93 && cursor.code() !== 125) cursor.position += 1;
        const text = slice(cursor.text, start, cursor.position);
        if (codeAt(text, 0) === 43 || !addNumber(data, parent, key, text) || codeAt(text, 1) === 120) {
            cursor.position = start;
            cursor.fail("Expected a value");
        }
    }
}

export function parseJson(text: string, name: string): Data {
    let cursor = new Cursor(text, name, 1);
    cursor.strict = true;
    let data = new Data();
    readValue(cursor, data, 0, "", 0);
    space(cursor);
    if (!cursor.done()) cursor.fail("Unexpected text after the value");
    return move(data);
}

function hexDigit(value: uint32): string { return slice("0123456789abcdef", value, value + 1); }

export function putJsonText(output: mut<Builder>, text: string): void {
    put(output, "\"");
    let start: uint32 = 0;
    for (let i: uint32 = 0; i < length(text); i += 1) {
        const code = codeAt(text, i);
        if (code >= 32 && code !== 34 && code !== 92 && code !== 0x2028 && code !== 0x2029) continue;
        put(output, slice(text, start, i));
        start = i + 1;
        if (code === 34) put(output, "\\\"");
        else if (code === 92) put(output, "\\\\");
        else if (code === 10) put(output, "\\n");
        else if (code === 13) put(output, "\\r");
        else if (code === 9) put(output, "\\t");
        else if (code > 32) put(output, code === 0x2028 ? "\\u2028" : "\\u2029");
        else {
            put(output, code < 16 ? "\\u000" : "\\u001");
            put(output, hexDigit(code % 16));
        }
    }
    put(output, slice(text, start, length(text)));
    put(output, "\"");
}

export function putJson(output: mut<Builder>, data: Data, id: uint32): void {
    const entry = data.at(id);
    if (entry.kind === dataString || entry.kind === dataDate) putJsonText(output, entry.text);
    else if (entry.kind === dataBoolean || entry.kind === dataInteger) put(output, entry.text);
    else if (entry.kind === dataFloat) {
        // JSON has no spelling for these.
        const finite = entry.number - entry.number === 0.0;
        put(output, finite ? entry.text : "null");
    } else if (entry.kind !== dataList && entry.kind !== dataMap) put(output, "null");
    else {
        const map = entry.kind === dataMap;
        put(output, map ? "{" : "[");
        let child = entry.first;
        while (child !== 0) {
            if (child !== entry.first) put(output, ",");
            if (map) {
                putJsonText(output, data.at(child).key);
                put(output, ":");
            }
            putJson(output, data, child);
            child = data.at(child).next;
        }
        put(output, map ? "}" : "]");
    }
}

export function jsonText(data: Data): string {
    let output = builder();
    putJson(output, data, data.root());
    return finish(output);
}
