// YAML in brackets and in quotes, and the values of plain texts.
import { isWhite, skipBlank } from "../text/characters";
import { Source } from "../text/source";
import { itemsOf, Table, tableOf, type Value } from "../values/value";
import { parseTime } from "../text/time";
import { Cursor, parseNumber, Yaml } from "./cursor";

export function hasCode(at: Position, code: uint32): boolean {
    const current = at.code;
    return current !== null && current === code;
}

function advance(cursor: mut<Cursor>): void {
    const next = cursor.position.next();
    if (next !== null) cursor.position = next;
}

export function trimBefore(start: Position, end: Position): Position {
    let at = end;
    while (start < at) {
        const before = at.previous();
        if (before === null) break;
        const code = before.code;
        if (code === null || !isWhite(code)) break;
        at = before;
    }
    return at;
}

export function isQuote(at: Position): boolean {
    return hasCode(at, '"'.code) || hasCode(at, "'".code);
}

export function quotedEnd(line: string, start: Position): Position | null {
    const quote = start.code;
    if (quote === null) return null;
    let at = start.next();
    if (at === null) return null;
    while (at < line.end) {
        const code = at.code;
        if (code === null) return null;
        if (code === "\\".code && quote === '"'.code) {
            const first = at.next();
            if (first === null) return null;
            const second = first.next();
            if (second === null) return null;
            at = second;
            continue;
        }
        if (code === quote && quote === "'".code) {
            const next = at.next();
            if (next !== null && hasCode(next, "'".code)) {
                const after = next.next();
                if (after === null) return null;
                at = after;
                continue;
            }
        }
        if (code === quote) {
            return at.next();
        }
        const next = at.next();
        if (next === null) return null;
        at = next;
    }
    return null;
}

// Reads the end of a line inside of quotes and the space around the next lines. One line end is a space, or nothing after
// a backslash. Of several line ends, all but the first stay.
function fold(cursor: mut<Cursor>, single: string, output: mut<string[]>): void {
    let ends: uint32 = 0;
    while (cursor.take("\n".code)) {
        ends += 1;
        cursor.position = skipBlank(cursor.position);
    }
    if (ends === 1) output.add(single);
    for (let i: uint32 = 1; i < ends; i += 1) output.add("\n");
}

// Reads a text in quotes from its first quote on.
export function quotedText(cursor: mut<Cursor>): string {
    const quote = cursor.code() ?? 0;
    const double = quote === '"'.code;
    advance(cursor);
    let output: string[] = [];
    let start = cursor.position;
    while (true) {
        const at = cursor.position;
        const code = at.code;
        if (code === null) cursor.fail("The string has no closing quote");
        if (code === "\n".code) {
            output.add(cursor.text.slice(start, trimBefore(start, at)));
            fold(cursor, " ", output);
        } else if (code === "\\".code && double) {
            output.add(cursor.text.slice(start, at));
            advance(cursor);
            if (hasCode(cursor.position, "\n".code)) fold(cursor, "", output);
            else cursor.escape(output);
        } else {
            advance(cursor);
            if (code !== quote) continue;
            output.add(cursor.text.slice(start, at));
            // Two single quotes are one.
            if (double || !cursor.take(quote)) return output.join("");
            output.add("'");
        }
        start = cursor.position;
    }
}

export function scalarOf(text: string): Value {
    if (text === "" || text === "~" || text === "null" || text === "Null" || text === "NULL") return null;
    if (text === "true" || text === "True" || text === "TRUE") return true;
    if (text === "false" || text === "False" || text === "FALSE") return false;
    if (text === ".inf" || text === "+.inf") return 1.0 / 0.0;
    if (text === "-.inf") return -1.0 / 0.0;
    if (text === ".nan") return 0.0 / 0.0;
    return parseNumber(text) ?? parseTime(text) ?? text;
}

export function flowSpace(cursor: mut<Cursor>): void {
    while (true) {
        while (true) {
            const code = cursor.code();
            if (code === null || !isWhite(code)) break;
            advance(cursor);
        }
        if (!hasCode(cursor.position, "#".code)) return;
        while (!cursor.done() && !hasCode(cursor.position, "\n".code)) advance(cursor);
    }
}

function flowPlain(cursor: mut<Cursor>): string {
    const start = cursor.position;
    while (!cursor.done()) {
        const at = cursor.position;
        const code = at.code;
        if (code === null) break;
        const after = at.next();
        const next = after === null ? null : after.code;
        if (code === ",".code || code === "[".code || code === "]".code
            || code === "{".code || code === "}".code || code === "\n".code) break;
        if (code === ":".code) {
            if (next === null || isWhite(next)) break;
            if (next === ",".code || next === "]".code || next === "}".code) break;
        }
        if (code === "#".code && at > start) {
            const before = at.previous();
            const prior = before === null ? null : before.code;
            if (prior !== null && isWhite(prior)) break;
        }
        advance(cursor);
    }
    const end = trimBefore(start, cursor.position);
    return cursor.text.slice(start, end);
}

// Whether the bracket at the start of a text is closed in it.
export function closed(text: string): boolean {
    let cursor = new Cursor(new Source("", text, 1), new Yaml());
    let depth: uint32 = 0;
    while (true) {
        flowSpace(cursor);
        const at = cursor.position;
        const code = at.code;
        if (code === null) return false;
        if (isQuote(at)) {
            const end = quotedEnd(text, at);
            if (end === null) return false;
            cursor.position = end;
            continue;
        }
        if (code === "[".code || code === "{".code) depth += 1;
        if (code === "]".code || code === "}".code) {
            if (depth <= 1) return true;
            depth -= 1;
        }
        flowPlain(cursor);
        if (cursor.position === at) advance(cursor);
    }
}

function readFlowList(cursor: mut<Cursor>, depth: uint32): Value {
    let values: Value[] = [];
    flowSpace(cursor);
    while (!cursor.take("]".code)) {
        if (hasCode(cursor.position, ",".code)) cursor.fail("Expected a value");
        values.add(readFlow(cursor, depth + 1));
        flowSpace(cursor);
        if (cursor.take("]".code)) break;
        cursor.expect(",".code, "Expected a comma or a closing bracket");
        flowSpace(cursor);
    }
    return itemsOf(move(values));
}

function flowKey(cursor: mut<Cursor>): string {
    if (isQuote(cursor.position)) return quotedText(cursor);
    return flowPlain(cursor);
}

function readFlowMap(cursor: mut<Cursor>, depth: uint32): Value {
    let table = new Table(false);
    flowSpace(cursor);
    while (!cursor.take("}".code)) {
        const name = flowKey(cursor);
        if (table.has(name)) cursor.fail("This key is already defined");
        flowSpace(cursor);
        if (cursor.take(":".code)) {
            table.set(name, readFlow(cursor, depth + 1));
        } else {
            table.set(name, null);
        }
        flowSpace(cursor);
        if (cursor.take("}".code)) break;
        cursor.expect(",".code, "Expected a comma or a closing brace");
        flowSpace(cursor);
    }
    return tableOf(move(table));
}

export function readFlow(cursor: mut<Cursor>, depth: uint32): Value {
    if (depth > 500) cursor.fail("Too many nested values");
    flowSpace(cursor);
    const code = cursor.code();
    if (code !== null && (code === "&".code || code === "*".code || code === "!".code)) {
        cursor.fail("Anchors, aliases and tags are not supported");
    }
    if (cursor.take("[".code)) return readFlowList(cursor, depth);
    if (cursor.take("{".code)) return readFlowMap(cursor, depth);
    if (isQuote(cursor.position)) return quotedText(cursor);
    return scalarOf(flowPlain(cursor));
}
