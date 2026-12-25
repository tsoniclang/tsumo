// TOML documents: tables, keys and values.
import { isDigit } from "../text/characters";
import type { Source } from "../text/source";
import { itemsOf, Table, tableOf } from "../values/value";
import type { Value } from "../values/value";
import { parseClock, parseTime } from "../text/time";
import { Cursor, isName, parseNumber, Toml } from "./cursor";

class OpenTable implements ImplicitlyCopyable {
    readonly id: uint32;
    constructor(id: uint32) { this.id = id; }
}

class OpenList {
    ids: uint32[];
    constructor() { this.ids = []; }
}

type Member = Value | OpenTable | OpenList;

class Group {
    members: Map<string, Member>;
    header: boolean;
    dotted: boolean;

    constructor(header: boolean, dotted: boolean) {
        this.members = new Map<string, Member>();
        this.header = header;
        this.dotted = dotted;
    }
}

class TomlDocument {
    private groups: Group[];

    constructor() {
        this.groups = [new Group(true, false)];
    }

    has(table: uint32, key: string): boolean {
        return this.groups[table].members.has(key);
    }

    put(this: mut<TomlDocument>, table: uint32, key: string, member: owned<Member>): void {
        this.groups[table].members.set(key, move(member));
    }

    private open(this: mut<TomlDocument>, header: boolean, dotted: boolean): uint32 {
        const id = this.groups.count;
        this.groups.add(new Group(header, dotted));
        return id;
    }

    through(this: mut<TomlDocument>, cursor: Cursor, table: uint32, key: string, dotted: boolean): uint32 {
        if (!this.has(table, key)) {
            const id = this.open(false, dotted);
            this.put(table, key, new OpenTable(id));
            return id;
        }
        const member: borrow<Member> = this.groups[table].members[key];
        if (is<OpenTable>(member)) {
            if (dotted && this.groups[member.id].header) cursor.fail('This table is already complete');
            return member.id;
        }
        if (is<OpenList>(member) && !dotted) return member.ids[member.ids.count - 1];
        cursor.fail('This key already has a value which is not an open table');
    }

    header(this: mut<TomlDocument>, cursor: Cursor, table: uint32, key: string): uint32 {
        if (!this.has(table, key)) {
            const id = this.open(true, false);
            this.put(table, key, new OpenTable(id));
            return id;
        }
        const member: borrow<Member> = this.groups[table].members[key];
        if (!is<OpenTable>(member)) cursor.fail('This table is already defined');
        const id = member.id;
        let group: mut<Group> = this.groups[id];
        if (group.header || group.dotted) cursor.fail('This table is already defined');
        group.header = true;
        return id;
    }

    element(this: mut<TomlDocument>, cursor: Cursor, table: uint32, key: string): uint32 {
        if (!this.has(table, key)) this.put(table, key, new OpenList());
        const id = this.open(true, false);
        let member: mut<Member> = this.groups[table].members[key];
        if (!is<OpenList>(member)) cursor.fail('This key is already defined');
        member.ids.add(id);
        return id;
    }

    value(id: uint32): Value {
        const group: borrow<Group> = this.groups[id];
        let table = new Table(false);
        for (const entry of group.members) {
            const member: borrow<Member> = entry.value;
            if (is<OpenTable>(member)) {
                table.set(entry.key, this.value(member.id));
            } else if (is<OpenList>(member)) {
                let values: Value[] = [];
                for (const item of member.ids) values.add(this.value(item));
                table.set(entry.key, itemsOf(move(values)));
            } else {
                table.set(entry.key, copy(member));
            }
        }
        return tableOf(move(table));
    }
}

function step(cursor: mut<Cursor>): void {
    const next = cursor.position.next();
    if (next !== null) cursor.position = next;
}

function afterCount(at: Position, count: uint32): Position | null {
    let pos = at;
    for (let i: uint32 = 0; i < count; i += 1) {
        const next = pos.next();
        if (next === null) return null;
        pos = next;
    }
    return pos;
}

function space(cursor: mut<Cursor>, lines: boolean): void {
    while (true) {
        const code = cursor.code();
        if (code === null) return;
        if (code === " ".code || code === 9 || (lines && (code === 10 || code === 13))) {
            step(cursor);
        } else if (code === "#".code) {
            while (!cursor.done()) {
                const comment = cursor.code();
                if (comment === null || comment === 10) break;
                step(cursor);
            }
            if (!lines) return;
        } else {
            return;
        }
    }
}

function isHex(code: uint32): boolean {
    return isDigit(code) || (code >= "A".code && code <= "F".code) || (code >= "a".code && code <= "f".code);
}

function endLine(cursor: mut<Cursor>): void {
    space(cursor, false);
    cursor.take(13);
    if (!cursor.done() && !cursor.take(10)) cursor.fail('Expected the end of the line');
}

function literal(cursor: mut<Cursor>): string {
    const start = cursor.position;
    while (true) {
        const code = cursor.code();
        if (code === null || code === 10) cursor.fail("The string has no closing quote");
        if (code === "'".code) break;
        step(cursor);
    }
    const end = cursor.position;
    cursor.take("'".code);
    return cursor.text.slice(start, end);
}

function readKey(cursor: mut<Cursor>): string {
    cursor.blanks();
    if (cursor.take('"'.code)) return cursor.quoted();
    if (cursor.take("'".code)) return literal(cursor);
    const start = cursor.position;
    while (true) {
        const code = cursor.code();
        if (code === null) break;
        if (!isName(code)) break;
        step(cursor);
    }
    if (cursor.position === start) cursor.fail('Expected a key');
    return cursor.text.slice(start, cursor.position);
}

function digitAt(at: Position | null, hex: boolean): boolean {
    const code = at === null ? null : at.code;
    return code !== null && (hex ? isHex(code) : isDigit(code));
}

// A number without its underscores, or null if one of them does not stand between two digits.
function withoutSeparators(text: string): string | null {
    const hex = text.startsWith('0x');
    let parts: string[] = [];
    let at = text.start;
    while (at < text.end) {
        const next = at.next();
        if (next === null) break;
        const code = at.code;
        if (code !== null && code === "_".code) {
            if (!digitAt(at.previous(), hex) || !digitAt(next, hex)) return null;
            at = next;
            continue;
        }
        parts.add(text.slice(at, next));
        at = next;
    }
    return parts.join('');
}

function isDateTimeSpace(cursor: Cursor, start: Position, code: uint32): boolean {
    if (code !== " ".code) return false;
    const at = afterCount(start, 10);
    if (at === null || at !== cursor.position) return false;
    const dash = afterCount(start, 4);
    if (dash === null) return false;
    const dashCode = dash.code;
    if (dashCode === null || dashCode !== "-".code) return false;
    const next = cursor.position.next();
    if (next === null) return false;
    const nextCode = next.code;
    return nextCode !== null && isDigit(nextCode);
}

function readPlain(cursor: mut<Cursor>): Value {
    const start = cursor.position;
    while (true) {
        const code = cursor.code();
        if (code === null) break;
        const allowSpace = isDateTimeSpace(cursor, start, code);
        if (!isName(code) && code !== "+".code && code !== ".".code && code !== ":".code && !allowSpace) break;
        step(cursor);
    }
    const text = cursor.text.slice(start, cursor.position);
    if (text === 'true') return true;
    if (text === 'false') return false;
    if (text === 'inf' || text === '+inf') return 1.0 / 0.0;
    if (text === '-inf') return -1.0 / 0.0;
    if (text === 'nan' || text === '+nan' || text === '-nan') return 0.0 / 0.0;
    const clock = parseClock(text);
    if (clock !== null) return clock;
    const moment = parseTime(text);
    if (moment !== null) return moment;
    const plain = withoutSeparators(text);
    const number = plain === null ? null : parseNumber(plain);
    if (number === null) {
        cursor.position = start;
        cursor.fail('Expected a value');
    }
    return number;
}

function readList(cursor: mut<Cursor>, depth: uint32): Value {
    let values: Value[] = [];
    space(cursor, true);
    while (!cursor.take("]".code)) {
        values.add(readValue(cursor, depth + 1));
        space(cursor, true);
        if (cursor.take("]".code)) break;
        cursor.expect(",".code, 'Expected a comma or a closing bracket');
        space(cursor, true);
    }
    return itemsOf(move(values));
}

function readInline(cursor: mut<Cursor>, depth: uint32): Value {
    let inner = new TomlDocument();
    cursor.blanks();
    if (cursor.take("}".code)) return inner.value(0);
    while (true) {
        readPair(cursor, inner, 0, depth + 1);
        cursor.blanks();
        if (cursor.take("}".code)) return inner.value(0);
        cursor.expect(",".code, 'Expected a comma or a closing brace');
    }
}

function readValue(cursor: mut<Cursor>, depth: uint32): Value {
    if (depth > 500) cursor.fail('Too many nested values');
    cursor.blanks();
    if (cursor.sees('"""') || cursor.sees("'''")) {
        const quote = cursor.code() ?? cursor.fail('Expected a value');
        const opened = afterCount(cursor.position, 3) ?? cursor.fail('Expected a value');
        cursor.position = opened;
        return cursor.block(quote);
    }
    if (cursor.take('"'.code)) return cursor.quoted();
    if (cursor.take("'".code)) return literal(cursor);
    if (cursor.take("[".code)) return readList(cursor, depth);
    if (cursor.take("{".code)) return readInline(cursor, depth);
    return readPlain(cursor);
}

function readPair(cursor: mut<Cursor>, document: mut<TomlDocument>, table: uint32, depth: uint32): void {
    let owner = table;
    let key = readKey(cursor);
    cursor.blanks();
    while (cursor.take(".".code)) {
        owner = document.through(cursor, owner, key, true);
        key = readKey(cursor);
        cursor.blanks();
    }
    if (document.has(owner, key)) cursor.fail('This key is already defined');
    cursor.expect("=".code, 'Expected an equals sign');
    const value = readValue(cursor, depth);
    document.put(owner, key, move(value));
}

function readHeader(cursor: mut<Cursor>, document: mut<TomlDocument>): uint32 {
    const array = cursor.take("[".code);
    let owner: uint32 = 0;
    let key = readKey(cursor);
    cursor.blanks();
    while (cursor.take(".".code)) {
        owner = document.through(cursor, owner, key, false);
        key = readKey(cursor);
        cursor.blanks();
    }
    cursor.expect("]".code, 'Expected a closing bracket');
    if (array) cursor.expect("]".code, 'Expected two closing brackets');
    return array ? document.element(cursor, owner, key) : document.header(cursor, owner, key);
}

// TOML allows tabs and line ends, and no other control character, also not in a comment.
function checkCharacters(source: Source): void {
    let at = source.text.start;
    while (true) {
        const code = at.code;
        if (code === null) return;
        const next = at.next() ?? at;
        const lineEnd = code === 10 || (code === 13 && (next.code ?? 0) === 10);
        if (code === 127 || (code < " ".code && code !== 9 && !lineEnd)) source.fail(at, 'This control character is not allowed');
        at = next;
    }
}

export function parseToml(source: Source): Value {
    checkCharacters(source);
    let cursor = new Cursor(source, new Toml());
    let document = new TomlDocument();
    let table: uint32 = 0;
    while (true) {
        space(cursor, true);
        if (cursor.done()) break;
        if (cursor.take("[".code)) table = readHeader(cursor, document);
        else readPair(cursor, document, table, 0);
        endLine(cursor);
    }
    return document.value(0);
}
