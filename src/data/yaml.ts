// The lines and blocks of the part of YAML used by site configuration, front matter and data files: block and flow
// collections, all scalar styles and comments. Anchors, aliases, tags, complex keys and several documents in one file are
// errors.
import { isBlank, skipBlank, trimEnd } from "../text/characters";
import { Source } from "../text/source";
import { itemsOf, Table, tableOf, type Value } from "../values/value";
import { Cursor, Yaml } from "./cursor";
import { closed, flowSpace, hasCode, isQuote, quotedEnd, quotedText, readFlow, scalarOf, trimBefore } from "./flow";

// The lines without their ends. A line ends with LF, CR LF or a CR alone.
function linesOf(text: string): string[] {
    let lines: string[] = [];
    let start = text.start;
    let at = start;
    while (at < text.end) {
        const code = at.code;
        const next = at.next();
        if (code === null || next === null) break;
        const end = at;
        at = next;
        if (code !== "\n".code && code !== "\r".code) continue;
        lines.add(text.slice(start, end));
        if (code === "\r".code) at = at.after("\n") ?? at;
        start = at;
    }
    if (start < text.end) lines.add(text.slice(start));
    return move(lines);
}

function indentOf(line: string): uint32 {
    let count: uint32 = 0;
    let at = line.start;
    while (hasCode(at, " ".code)) {
        count += 1;
        const next = at.next();
        if (next === null) break;
        at = next;
    }
    return count;
}

function isEmpty(line: string): boolean {
    const start = skipBlank(line.start);
    return start === line.end || hasCode(start, "#".code);
}

function isDash(line: string, start: Position): boolean {
    if (!hasCode(start, "-".code)) return false;
    const after = start.next();
    if (after === null) return true;
    const code = after.code;
    return code === null || isBlank(code);
}

// The position of the colon after a key that starts here, or null.
function keyEnd(line: string, start: Position): Position | null {
    const first = start.code;
    if (first === null) return null;
    let at = start;
    if (first === '"'.code || first === "'".code) {
        const end = quotedEnd(line, start);
        if (end === null) return null;
        at = skipBlank(end);
        if (!hasCode(at, ":".code)) return null;
    } else if (first === "[".code || first === "{".code) return null;
    while (at < line.end) {
        const code = at.code;
        if (code === null) break;
        if (code === ":".code) {
            const after = at.next();
            const next = after === null ? null : after.code;
            if (next === null || isBlank(next)) return at;
        }
        if (code === "#".code && at > start) {
            const before = at.previous();
            const prior = before === null ? null : before.code;
            if (prior !== null && isBlank(prior)) return null;
        }
        const next = at.next();
        if (next === null) break;
        at = next;
    }
    return null;
}

// Where the comment of a plain text starts, or the end of the text.
function commentStart(text: string): Position {
    const start = text.start;
    let at = start.next();
    while (at !== null && at < text.end) {
        const code = at.code;
        if (code === null) break;
        if (code === "#".code) {
            const before = at.previous();
            const prior = before === null ? null : before.code;
            if (prior !== null && isBlank(prior)) {
                return at;
            }
        }
        const next = at.next();
        if (next === null) break;
        at = next;
    }
    return text.end;
}

class YamlReader {
    private lines: string[];
    private row: uint32;
    private readonly ended: boolean;     // whether the last line has a line end
    private readonly name: string;
    private readonly first: uint32;

    constructor(source: Source) {
        this.lines = linesOf(source.text);
        this.row = 0;
        this.ended = source.text.endsWith("\n") || source.text.endsWith("\r");
        this.name = source.name;
        this.first = source.line;
    }

    private line(): string { return this.lines[this.row]; }
    private more(): boolean { return this.row < this.lines.count; }

    fail(column: uint32, message: string): never {
        let cursor = new Cursor(new Source(this.name, this.more() ? this.line() : "", this.first + this.row), new Yaml());
        cursor.position = positionAt(cursor.text, column);
        cursor.fail(message);
    }

    // Moves to the next line with content and returns its indentation.
    next(this: mut<YamlReader>): uint32 | null {
        while (this.more()) {
            const line = this.line();
            if (!isEmpty(line)) {
                const indent = indentOf(line);
                const indentAt = positionAt(line, indent);
                if (hasCode(indentAt, "\t".code)) this.fail(indent, "Use spaces for indentation");
                if (indent === 0 && line.start.after("---") !== null) {
                    this.fail(0, "Only one document is supported");
                }
                return indent;
            }
            this.row += 1;
        }
        return null;
    }

    private blockScalar(this: mut<YamlReader>, header: string, outer: uint32, nested: boolean): string {
        const folded = hasCode(header.start, ">".code);
        let keep: uint32 = 0;
        let fixed: uint32 = 0;
        let at = header.start.next();
        while (at !== null && at < header.end) {
            const code = at.code;
            if (code === null) break;
            if (code === "-".code || code === "+".code) keep = code;
            else if (code >= "1".code && code <= "9".code) fixed = code - "0".code;
            else this.fail(0, "Unknown block text option");
            const next = at.next();
            if (next === null) break;
            at = next;
        }
        const smallest: uint32 = nested ? outer + 1 : 0;
        let indent: uint32 = fixed === 0 ? uint32(0) : fixed + (nested ? outer : uint32(0));
        let output: string[] = [];
        let breaks: uint32 = 0;
        let any = false;
        let wasMore = false;
        while (this.more()) {
            const line = this.line();
            const width = indentOf(line);
            // A tab is text, also in a line that has nothing else.
            const blank = positionAt(line, width) === line.end;
            const ends = this.ended || this.row + 1 < this.lines.count;
            if (!blank && indent === 0) {
                if (width < smallest) break;
                indent = width;
            }
            if (!blank && width < indent) break;
            this.row += 1;
            if (blank && (width <= indent || indent === 0)) {
                if (ends) breaks += 1;
                continue;
            }
            const text = line.slice(positionAt(line, indent), line.end);
            const firstCode = text.start.code;
            const deeper = firstCode !== null && isBlank(firstCode);
            const joins = folded && any && !deeper && !wasMore;
            if (joins && breaks === 1) output.add(" ");
            else for (let i: uint32 = joins ? 1 : 0; i < breaks; i += 1) output.add("\n");
            output.add(text);
            breaks = ends ? 1 : 0;
            any = true;
            wasMore = deeper;
        }
        if (keep === "-".code) return output.join("");
        if (keep !== "+".code && breaks > 1) breaks = 1;
        if (any || keep === "+".code) for (let i: uint32 = 0; i < breaks; i += 1) output.add("\n");
        return output.join("");
    }

    // Whether the next line cannot belong to a value that began in a block at this indentation.
    private leaves(outer: uint32, nested: boolean): boolean {
        return nested && indentOf(this.line()) <= outer;
    }

    // Joins the lines of a plain text. A comment ends it.
    private plain(this: mut<YamlReader>, first: string, outer: uint32, nested: boolean): string {
        let output: string[] = [];
        let text = first;
        while (true) {
            const comment = commentStart(text);
            output.add(text.slice(text.start, trimBefore(text.start, comment)));
            this.row += 1;
            if (comment !== text.end) break;
            let blank: uint32 = 0;
            while (this.more() && skipBlank(this.line().start) === this.line().end) {
                blank += 1;
                this.row += 1;
            }
            if (!this.more() || this.leaves(outer, nested) || (!nested && blank !== 0)) break;
            const line = this.line();
            const start = skipBlank(line.start);
            if (hasCode(start, "#".code)) break;
            if (keyEnd(line, start) !== null) this.fail(columnOf(line.start, start), "This key is indented too far");
            if (blank === 0) output.add(" ");
            for (let i: uint32 = 0; i < blank; i += 1) output.add("\n");
            text = line.slice(start);
        }
        return output.join("");
    }

    // Takes the lines up to the one where the quote or the bracket at the start of the first line is closed.
    private enclosed(this: mut<YamlReader>, first: string, outer: uint32, nested: boolean): string {
        const quoted = isQuote(first.start);
        let text = first;
        this.row += 1;
        while (this.more()) {
            const ended = quoted ? quotedEnd(text, text.start) !== null : closed(text);
            if (ended) break;
            const line = this.line();
            if (skipBlank(line.start) !== line.end && this.leaves(outer, nested)) break;
            text = text + "\n" + line;
            this.row += 1;
        }
        return text;
    }

    private readInline(this: mut<YamlReader>, start: Position, outer: uint32, nested: boolean): Value {
        const line = this.line();
        const row = this.first + this.row;
        const column = columnOf(line.start, start);
        const text = line.slice(start, trimEnd(line, start));
        if (hasCode(text.start, "&".code) || hasCode(text.start, "*".code)
            || hasCode(text.start, "!".code)) {
            this.fail(column, "Anchors, aliases and tags are not supported");
        }
        if (hasCode(text.start, "%".code) || hasCode(text.start, "@".code)
            || hasCode(text.start, "`".code)) {
            this.fail(column, "This character cannot start a value");
        }
        if (hasCode(text.start, "|".code) || hasCode(text.start, ">".code)) {
            this.row += 1;
            const header = text.slice(text.start, trimBefore(text.start, commentStart(text)));
            return this.blockScalar(header, outer, nested);
        }
        if (keyEnd(text, text.start) !== null || isDash(text, text.start)) {
            this.fail(column, "Quote this value or put it on its own line");
        }
        if (!isQuote(text.start) && !hasCode(text.start, "[".code) && !hasCode(text.start, "{".code)) {
            return scalarOf(this.plain(text, outer, nested));
        }
        const value = this.enclosed(line.slice(start), outer, nested);
        let cursor = new Cursor(new Source(this.name, value, row), new Yaml());
        const result = readFlow(cursor, 0);
        flowSpace(cursor);
        if (!cursor.done()) cursor.fail("Unexpected text after the value");
        return move(result);
    }

    private readKey(line: string, start: Position, end: Position): string {
        if (!isQuote(start)) {
            return line.slice(start, trimBefore(start, end));
        }
        let cursor = new Cursor(new Source(this.name, line, this.first + this.row), new Yaml());
        cursor.position = start;
        return quotedText(cursor);
    }

    private readList(this: mut<YamlReader>, indent: uint32, depth: uint32): Value {
        let values: Value[] = [];
        while (true) {
            const next = this.next();
            if (next === null || next < indent) break;
            const line = this.line();
            if (next > indent) this.fail(next, "This line is indented too far");
            const indentAt = positionAt(line, indent);
            if (!isDash(line, indentAt)) break;
            const afterDash = indentAt.next();
            const start = afterDash === null ? line.end : skipBlank(afterDash);
            if (start === line.end || hasCode(start, "#".code)) {
                this.row += 1;
                const inner = this.next();
                if (inner === null || inner <= indent) values.add(null);
                else values.add(this.readBlock(inner, indent, true, depth + 1));
            } else if (isDash(line, start) || keyEnd(line, start) !== null) {
                // Read the rest of this line as the first line of an inner block.
                const column = columnOf(line.start, start);
                let parts: string[] = [];
                for (let i: uint32 = 0; i < column; i += 1) parts.add(" ");
                parts.add(line.slice(start));
                const row = this.row;
                this.lines[row] = parts.join("");
                values.add(this.readBlock(column, indent, true, depth + 1));
            } else values.add(this.readInline(start, indent, true));
        }
        return itemsOf(move(values));
    }

    private readMap(this: mut<YamlReader>, indent: uint32, depth: uint32): Value {
        let table = new Table(false);
        while (true) {
            const next = this.next();
            if (next === null || next < indent) break;
            const line = this.line();
            if (next > indent) this.fail(next, "This line is indented too far");
            const at = positionAt(line, indent);
            const end = keyEnd(line, at);
            if (end === null || isDash(line, at)) this.fail(indent, "Expected a key and a colon");
            const key = this.readKey(line, at, end);
            if (table.has(key)) this.fail(indent, "This key is already defined");
            const afterColon = end.next();
            const start = afterColon === null ? line.end : skipBlank(afterColon);
            if (start !== line.end && !hasCode(start, "#".code)) {
                table.set(key, this.readInline(start, indent, true));
                continue;
            }
            this.row += 1;
            const inner = this.next();
            if (inner === null) {
                table.set(key, null);
            } else {
                const innerLine = this.line();
                const innerAt = positionAt(innerLine, indent);
                if (inner > indent || (inner === indent && isDash(innerLine, innerAt))) {
                    table.set(key, this.readBlock(inner, indent, true, depth + 1));
                } else {
                    table.set(key, null);
                }
            }
        }
        return tableOf(move(table));
    }

    readBlock(this: mut<YamlReader>, indent: uint32, outer: uint32, nested: boolean, depth: uint32): Value {
        if (depth > 500) this.fail(indent, "Too many nested values");
        const line = this.line();
        const at = positionAt(line, indent);
        if (isDash(line, at)) return this.readList(indent, depth);
        if (keyEnd(line, at) !== null) return this.readMap(indent, depth);
        return this.readInline(at, outer, nested);
    }

    start(this: mut<YamlReader>): void {
        while (this.more() && isEmpty(this.line())) this.row += 1;
        if (this.more() && this.line() === "---") this.row += 1;
    }
}

export function parseYaml(source: Source): Value {
    let reader = new YamlReader(source);
    reader.start();
    const indent = reader.next();
    const value = indent === null ? null : reader.readBlock(indent, 0, false, 0);
    if (reader.next() !== null) reader.fail(0, "Unexpected text after the value");
    return move(value);
}

function columnOf(start: Position, end: Position): uint32 {
    let count: uint32 = 0;
    let at = start;
    while (at < end) {
        const next = at.next();
        if (next === null) break;
        at = next;
        count += 1;
    }
    return count;
}

function positionAt(text: string, column: uint32): Position {
    let at = text.start;
    for (let i: uint32 = 0; i < column; i += 1) {
        const next = at.next();
        if (next === null) break;
        at = next;
    }
    return at;
}
