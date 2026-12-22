import { isDigit } from "../characters.js";
import { builder, codeAt, finish, length, put, slice } from "../native/text.js";
import { addNumber, Cursor, isName } from "./cursor.js";
import { Data, dataDate, dataFloat, dataList, dataMap, stateDotted, stateHeader, stateImplied, stateInline } from "./data.js";

function space(cursor: mut<Cursor>, lines: boolean): void {
    while (true) {
        const code = cursor.code();
        if (code === 32 || code === 9 || (lines && (code === 10 || code === 13))) cursor.position += 1;
        else if (code === 35) {
            while (!cursor.done() && cursor.code() !== 10) cursor.position += 1;
            if (!lines) return;
        } else return;
    }
}

function isHex(code: uint32): boolean {
    return isDigit(code) || (code >= 65 && code <= 70) || (code >= 97 && code <= 102);
}

function endLine(cursor: mut<Cursor>): void {
    space(cursor, false);
    if (cursor.code() === 13) cursor.position += 1;
    if (!cursor.done() && !cursor.take(10)) cursor.fail("Expected the end of the line");
}

function literal(cursor: mut<Cursor>): string {
    const start = cursor.position;
    while (cursor.code() !== 39) {
        if (cursor.done() || cursor.code() === 10) cursor.fail("The string has no closing quote");
        cursor.position += 1;
    }
    cursor.position += 1;
    return slice(cursor.text, start, cursor.position - 1);
}

function readKey(cursor: mut<Cursor>): string {
    cursor.blanks();
    if (cursor.take(34)) return cursor.quoted();
    if (cursor.take(39)) return literal(cursor);
    const start = cursor.position;
    while (isName(cursor.code())) cursor.position += 1;
    if (cursor.position === start) cursor.fail("Expected a key");
    return slice(cursor.text, start, cursor.position);
}

// The table that a dotted key goes through. An array stands for its last table.
function step(cursor: Cursor, data: mut<Data>, table: uint32, key: string, dotted: boolean): uint32 {
    const found = data.find(table, key);
    if (found === 0) {
        const made = data.add(table, key, dataMap, "", 0.0);
        if (dotted) data.mark(made, stateDotted);
        return made;
    }
    const list = data.at(found).kind === dataList && data.at(found).state !== stateInline;
    const inner = list && !dotted ? data.at(found).last : found;
    if (inner === 0 || data.at(inner).kind !== dataMap) cursor.fail("This key already has a value which is not a table");
    const state = data.at(inner).state;
    if (state === stateInline || (dotted && state === stateHeader)) cursor.fail("This table is already complete");
    return inner;
}

// Removes the underscores between digits. Any other underscore stays, and
// makes the text something else than a number.
function withoutSeparators(text: string): string {
    let output = builder();
    for (let i: uint32 = 0; i < length(text); i += 1) {
        const between = i !== 0 && isHex(codeAt(text, i - 1)) && isHex(codeAt(text, i + 1));
        if (codeAt(text, i) !== 95 || !between) put(output, slice(text, i, i + 1));
    }
    return finish(output);
}

function readPlain(cursor: mut<Cursor>, data: mut<Data>, parent: uint32, key: string): void {
    const start = cursor.position;
    while (true) {
        const code = cursor.code();
        const time = code === 32 && cursor.position - start === 10 && codeAt(cursor.text, start + 4) === 45 && isDigit(codeAt(cursor.text, cursor.position + 1));
        if (!isName(code) && code !== 43 && code !== 46 && code !== 58 && !time) break;
        cursor.position += 1;
    }
    const text = slice(cursor.text, start, cursor.position);
    if (text === "true" || text === "false") {
        data.addBoolean(parent, key, text === "true");
        return;
    }
    if (text === "inf" || text === "+inf" || text === "-inf" || text === "nan" || text === "+nan" || text === "-nan") {
        const infinite = codeAt(text, length(text) - 1) === 102;
        data.add(parent, key, dataFloat, text, infinite ? (codeAt(text, 0) === 45 ? -1.0 / 0.0 : 1.0 / 0.0) : 0.0 / 0.0);
        return;
    }
    const date = isDigit(codeAt(text, 0)) && isDigit(codeAt(text, 1)) && (codeAt(text, 2) === 58 || (codeAt(text, 4) === 45 && codeAt(text, 7) === 45));
    if (date) data.add(parent, key, dataDate, text, 0.0);
    else if (!addNumber(data, parent, key, withoutSeparators(text))) {
        cursor.position = start;
        cursor.fail("Expected a value");
    }
}

function readValue(cursor: mut<Cursor>, data: mut<Data>, parent: uint32, key: string, depth: uint32): void {
    if (depth > 500) cursor.fail("Too many nested values");
    cursor.blanks();
    if (cursor.sees("\"\"\"") || cursor.sees("'''")) {
        const quote = cursor.code();
        cursor.position += 3;
        const text = cursor.block(quote);
        data.addText(parent, key, text);
    } else if (cursor.take(34)) {
        const text = cursor.quoted();
        data.addText(parent, key, text);
    } else if (cursor.take(39)) {
        const text = literal(cursor);
        data.addText(parent, key, text);
    } else if (cursor.take(91)) {
        const list = data.add(parent, key, dataList, "", 0.0);
        data.mark(list, stateInline);
        space(cursor, true);
        while (!cursor.take(93)) {
            readValue(cursor, data, list, "", depth + 1);
            space(cursor, true);
            if (cursor.take(93)) return;
            cursor.expect(44, "Expected a comma or a closing bracket");
            space(cursor, true);
        }
    } else if (cursor.take(123)) {
        const map = data.add(parent, key, dataMap, "", 0.0);
        cursor.blanks();
        if (!cursor.take(125)) while (true) {
            readPair(cursor, data, map, depth + 1);
            cursor.blanks();
            if (cursor.take(125)) break;
            cursor.expect(44, "Expected a comma or a closing brace");
        }
        data.mark(map, stateInline);
    } else readPlain(cursor, data, parent, key);
}

function readPair(cursor: mut<Cursor>, data: mut<Data>, table: uint32, depth: uint32): void {
    let owner = table;
    let key = readKey(cursor);
    cursor.blanks();
    while (cursor.take(46)) {
        owner = step(cursor, data, owner, key, true);
        key = readKey(cursor);
        cursor.blanks();
    }
    if (data.find(owner, key) !== 0) cursor.fail("This key is already defined");
    cursor.expect(61, "Expected an equals sign");
    readValue(cursor, data, owner, key, depth);
}

function readHeader(cursor: mut<Cursor>, data: mut<Data>, root: uint32): uint32 {
    const array = cursor.take(91);
    let owner = root;
    let key = readKey(cursor);
    cursor.blanks();
    while (cursor.take(46)) {
        owner = step(cursor, data, owner, key, false);
        key = readKey(cursor);
        cursor.blanks();
    }
    cursor.expect(93, "Expected a closing bracket");
    if (array) cursor.expect(93, "Expected two closing brackets");
    const found = data.find(owner, key);
    if (array) {
        let list = found;
        if (found === 0) list = data.add(owner, key, dataList, "", 0.0);
        else if (data.at(found).kind !== dataList || data.at(found).state === stateInline) cursor.fail("This key is already defined");
        const item = data.add(list, "", dataMap, "", 0.0);
        data.mark(item, stateHeader);
        return item;
    }
    if (found === 0) {
        const table = data.add(owner, key, dataMap, "", 0.0);
        data.mark(table, stateHeader);
        return table;
    }
    if (data.at(found).kind !== dataMap || data.at(found).state !== stateImplied) cursor.fail("This table is already defined");
    data.mark(found, stateHeader);
    return found;
}

export function parseToml(text: string, name: string): Data {
    let cursor = new Cursor(text, name, 1);
    let data = new Data();
    const root = data.add(0, "", dataMap, "", 0.0);
    let table = root;
    while (true) {
        space(cursor, true);
        if (cursor.done()) break;
        if (cursor.take(91)) table = readHeader(cursor, data, root);
        else readPair(cursor, data, table, 0);
        endLine(cursor);
    }
    return move(data);
}
