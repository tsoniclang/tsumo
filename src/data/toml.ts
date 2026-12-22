import { isDigit } from "../characters.js";
import { createIndex, type Index, insert, lookup } from "../native/index.js";
import { append, at, count, createList, edit, type List } from "../native/list.js";
import { builder, codeAt, finish, length, put, slice } from "../native/text.js";
import type { Source } from "../source.js";
import { itemsOf, Table, tableOf, type Value } from "../template/value.js";
import { parseTime } from "../time.js";
import { Cursor, isName, parseNumber } from "./cursor.js";

// A finished value cannot be extended. An open table can, and so can the
// list of tables that repeated [[headers]] make. Both name open tables by
// their position in the document.
class OpenTable implements ImplicitlyCopyable {
    readonly id: uint32;
    constructor(id: uint32) { this.id = id; }
}

class OpenList {
    ids: List<uint32>;
    constructor() { this.ids = createList<uint32>(); }
}

type Member = Value | OpenTable | OpenList;

class Group {
    index: Index;
    names: List<string>;
    members: List<Member>;
    header: boolean;     // has had a [header] of its own
    dotted: boolean;     // was made by a dotted key

    constructor(header: boolean, dotted: boolean) {
        this.index = createIndex();
        this.names = createList<string>();
        this.members = createList<Member>();
        this.header = header;
        this.dotted = dotted;
    }
}

class TomlDocument {
    private groups: List<Group>;

    constructor() {
        this.groups = createList<Group>();
        append<Group>(this.groups, new Group(true, false));
    }

    has(table: uint32, key: string): boolean { return lookup(at(this.groups, table).index, key) !== null; }

    put(this: mut<TomlDocument>, table: uint32, key: string, member: owned<Member>): void {
        let group: mut<Group> = edit(this.groups, table);
        insert(group.index, key, count(group.names));
        append<string>(group.names, key);
        append<Member>(group.members, move(member));
    }

    private open(this: mut<TomlDocument>, header: boolean, dotted: boolean): uint32 {
        const id = count(this.groups);
        append<Group>(this.groups, new Group(header, dotted));
        return id;
    }

    // The table that a longer key goes through, made if it does not exist.
    through(this: mut<TomlDocument>, cursor: Cursor, table: uint32, key: string, dotted: boolean): uint32 {
        const position = lookup(at(this.groups, table).index, key);
        if (position === null) {
            const id = this.open(false, dotted);
            this.put(table, key, new OpenTable(id));
            return id;
        }
        const member = at(at(this.groups, table).members, position);
        if (is<OpenTable>(member)) {
            if (dotted && at(this.groups, member.id).header) cursor.fail("This table is already complete");
            return member.id;
        }
        if (is<OpenList>(member) && !dotted) return at(member.ids, count(member.ids) - 1);
        cursor.fail("This key already has a value which is not an open table");
    }

    header(this: mut<TomlDocument>, cursor: Cursor, table: uint32, key: string): uint32 {
        const position = lookup(at(this.groups, table).index, key);
        if (position === null) {
            const id = this.open(true, false);
            this.put(table, key, new OpenTable(id));
            return id;
        }
        const member = at(at(this.groups, table).members, position);
        if (!is<OpenTable>(member)) cursor.fail("This table is already defined");
        const id = member.id;
        let group: mut<Group> = edit(this.groups, id);
        if (group.header || group.dotted) cursor.fail("This table is already defined");
        group.header = true;
        return id;
    }

    element(this: mut<TomlDocument>, cursor: Cursor, table: uint32, key: string): uint32 {
        if (!this.has(table, key)) this.put(table, key, new OpenList());
        const id = this.open(true, false);
        const position = lookup(at(this.groups, table).index, key) ?? 0;
        let group: mut<Group> = edit(this.groups, table);
        let member: mut<Member> = edit(group.members, position);
        if (!is<OpenList>(member)) cursor.fail("This key is already defined");
        append<uint32>(member.ids, id);
        return id;
    }

    value(id: uint32): Value {
        const group = at(this.groups, id);
        let table = new Table(false);
        for (let i: uint32 = 0; i < count(group.names); i += 1) {
            const member = at(group.members, i);
            if (is<OpenTable>(member)) table.set(at(group.names, i), this.value(member.id));
            else if (is<OpenList>(member)) {
                let values = createList<Value>();
                for (let j: uint32 = 0; j < count(member.ids); j += 1) append<Value>(values, this.value(at(member.ids, j)));
                table.set(at(group.names, i), itemsOf(move(values)));
            } else table.set(at(group.names, i), copy(member));
        }
        return tableOf(move(table));
    }
}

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

function readPlain(cursor: mut<Cursor>): Value {
    const start = cursor.position;
    while (true) {
        const code = cursor.code();
        const time = code === 32 && cursor.position - start === 10 && codeAt(cursor.text, start + 4) === 45 && isDigit(codeAt(cursor.text, cursor.position + 1));
        if (!isName(code) && code !== 43 && code !== 46 && code !== 58 && !time) break;
        cursor.position += 1;
    }
    const text = slice(cursor.text, start, cursor.position);
    if (text === "true") return true;
    if (text === "false") return false;
    if (text === "inf" || text === "+inf") return 1.0 / 0.0;
    if (text === "-inf") return -1.0 / 0.0;
    if (text === "nan" || text === "+nan" || text === "-nan") return 0.0 / 0.0;
    if (codeAt(text, 2) === 58) return text;
    const time = parseTime(text);
    if (time !== null) return time;
    const number = parseNumber(withoutSeparators(text));
    if (number === null) {
        cursor.position = start;
        cursor.fail("Expected a value");
    }
    return number;
}

function readList(cursor: mut<Cursor>, depth: uint32): Value {
    let values = createList<Value>();
    space(cursor, true);
    while (!cursor.take(93)) {
        append<Value>(values, readValue(cursor, depth + 1));
        space(cursor, true);
        if (cursor.take(93)) break;
        cursor.expect(44, "Expected a comma or a closing bracket");
        space(cursor, true);
    }
    return itemsOf(move(values));
}

function readInline(cursor: mut<Cursor>, depth: uint32): Value {
    let inner = new TomlDocument();
    cursor.blanks();
    if (cursor.take(125)) return inner.value(0);
    while (true) {
        readPair(cursor, inner, 0, depth + 1);
        cursor.blanks();
        if (cursor.take(125)) return inner.value(0);
        cursor.expect(44, "Expected a comma or a closing brace");
    }
}

function readValue(cursor: mut<Cursor>, depth: uint32): Value {
    if (depth > 500) cursor.fail("Too many nested values");
    cursor.blanks();
    if (cursor.sees("\"\"\"") || cursor.sees("'''")) {
        const quote = cursor.code();
        cursor.position += 3;
        return cursor.block(quote);
    }
    if (cursor.take(34)) return cursor.quoted();
    if (cursor.take(39)) return literal(cursor);
    if (cursor.take(91)) return readList(cursor, depth);
    if (cursor.take(123)) return readInline(cursor, depth);
    return readPlain(cursor);
}

function readPair(cursor: mut<Cursor>, document: mut<TomlDocument>, table: uint32, depth: uint32): void {
    let owner = table;
    let key = readKey(cursor);
    cursor.blanks();
    while (cursor.take(46)) {
        owner = document.through(cursor, owner, key, true);
        key = readKey(cursor);
        cursor.blanks();
    }
    if (document.has(owner, key)) cursor.fail("This key is already defined");
    cursor.expect(61, "Expected an equals sign");
    const value = readValue(cursor, depth);
    document.put(owner, key, move(value));
}

function readHeader(cursor: mut<Cursor>, document: mut<TomlDocument>): uint32 {
    const array = cursor.take(91);
    let owner: uint32 = 0;
    let key = readKey(cursor);
    cursor.blanks();
    while (cursor.take(46)) {
        owner = document.through(cursor, owner, key, false);
        key = readKey(cursor);
        cursor.blanks();
    }
    cursor.expect(93, "Expected a closing bracket");
    if (array) cursor.expect(93, "Expected two closing brackets");
    return array ? document.element(cursor, owner, key) : document.header(cursor, owner, key);
}

export function parseToml(source: Source): Value {
    let cursor = new Cursor(source);
    let document = new TomlDocument();
    let table: uint32 = 0;
    while (true) {
        space(cursor, true);
        if (cursor.done()) break;
        if (cursor.take(91)) table = readHeader(cursor, document);
        else readPair(cursor, document, table, 0);
        endLine(cursor);
    }
    return document.value(0);
}
