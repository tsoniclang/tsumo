import { Error } from "tsonic/resources";
import { isBlank, isWhite, skipBlank, trimEnd } from "../characters.js";
import { splitLines } from "../lines.js";
import { at, count, edit, type List } from "../native/list.js";
import { type Builder, builder, codeAt, finish, length, put, slice, startsAt } from "../native/text.js";
import { addNumber, Cursor } from "./cursor.js";
import { Data, dataFloat, dataList, dataMap } from "./data.js";

// The part of YAML used by site configuration and front matter: block and
// flow collections, all scalar styles and comments. Anchors, aliases, tags,
// complex keys and several documents in one file are errors.

function indentOf(line: string): uint32 {
    let i: uint32 = 0;
    while (codeAt(line, i) === 32) i += 1;
    return i;
}

function isEmpty(line: string): boolean {
    const start = skipBlank(line, 0);
    return start === length(line) || codeAt(line, start) === 35;
}

function isDash(line: string, start: uint32): boolean {
    return codeAt(line, start) === 45 && (start + 1 === length(line) || isBlank(codeAt(line, start + 1)));
}

function quotedEnd(line: string, start: uint32): uint32 | null {
    const quote = codeAt(line, start);
    let i = start + 1;
    while (i < length(line)) {
        const code = codeAt(line, i);
        if (code === 92 && quote === 34) i += 2;
        else if (code === quote && quote === 39 && codeAt(line, i + 1) === 39) i += 2;
        else if (code === quote) return i + 1;
        else i += 1;
    }
    return null;
}

// The position of the colon after a key that starts here, or null.
function keyEnd(line: string, start: uint32): uint32 | null {
    const first = codeAt(line, start);
    let i = start;
    if (first === 34 || first === 39) {
        const end = quotedEnd(line, start);
        if (end === null) return null;
        i = skipBlank(line, end);
        if (codeAt(line, i) !== 58) return null;
    } else if (first === 91 || first === 123) return null;
    while (i < length(line)) {
        const code = codeAt(line, i);
        if (code === 58 && (i + 1 === length(line) || isBlank(codeAt(line, i + 1)))) return i;
        if (code === 35 && i > start && isBlank(codeAt(line, i - 1))) return null;
        i += 1;
    }
    return null;
}

function withoutComment(text: string): string {
    for (let i: uint32 = 1; i < length(text); i += 1) {
        if (codeAt(text, i) === 35 && isBlank(codeAt(text, i - 1))) return slice(text, 0, trimEnd(slice(text, 0, i), 0));
    }
    return slice(text, 0, trimEnd(text, 0));
}

function single(cursor: mut<Cursor>): string {
    let output = builder();
    let start = cursor.position;
    while (true) {
        if (cursor.done()) cursor.fail("The string has no closing quote");
        const code = cursor.code();
        cursor.position += 1;
        if (code !== 39) continue;
        put(output, slice(cursor.text, start, cursor.position - 1));
        if (cursor.code() !== 39) return finish(output);
        start = cursor.position;
        cursor.position += 1;
    }
}

function addScalar(data: mut<Data>, parent: uint32, key: string, text: string): void {
    if (text === "" || text === "~" || text === "null" || text === "Null" || text === "NULL") data.addNull(parent, key);
    else if (text === "true" || text === "True" || text === "TRUE") data.addBoolean(parent, key, true);
    else if (text === "false" || text === "False" || text === "FALSE") data.addBoolean(parent, key, false);
    else if (text === ".inf" || text === "+.inf") data.add(parent, key, dataFloat, "+Inf", 1.0 / 0.0);
    else if (text === "-.inf") data.add(parent, key, dataFloat, "-Inf", -1.0 / 0.0);
    else if (text === ".nan") data.add(parent, key, dataFloat, "NaN", 0.0 / 0.0);
    else if (!addNumber(data, parent, key, text)) data.addText(parent, key, text);
}

function flowSpace(cursor: mut<Cursor>): void {
    while (true) {
        while (isWhite(cursor.code())) cursor.position += 1;
        if (cursor.code() !== 35) return;
        while (!cursor.done() && cursor.code() !== 10) cursor.position += 1;
    }
}

function flowPlain(cursor: mut<Cursor>): string {
    const start = cursor.position;
    while (!cursor.done()) {
        const code = cursor.code();
        const next = codeAt(cursor.text, cursor.position + 1);
        if (code === 44 || code === 91 || code === 93 || code === 123 || code === 125 || code === 10) break;
        if (code === 58 && (isWhite(next) || next === 44 || next === 93 || next === 125 || next === 0)) break;
        if (code === 35 && cursor.position > start && isWhite(codeAt(cursor.text, cursor.position - 1))) break;
        cursor.position += 1;
    }
    const end = trimEnd(slice(cursor.text, 0, cursor.position), start);
    return slice(cursor.text, start, end);
}

function readFlow(cursor: mut<Cursor>, data: mut<Data>, parent: uint32, key: string, depth: uint32): void {
    if (depth > 500) cursor.fail("Too many nested values");
    flowSpace(cursor);
    const code = cursor.code();
    if (code === 38 || code === 42 || code === 33) cursor.fail("Anchors, aliases and tags are not supported");
    if (cursor.take(91)) {
        const list = data.add(parent, key, dataList, "", 0.0);
        flowSpace(cursor);
        while (!cursor.take(93)) {
            readFlow(cursor, data, list, "", depth + 1);
            flowSpace(cursor);
            if (cursor.take(93)) return;
            cursor.expect(44, "Expected a comma or a closing bracket");
            flowSpace(cursor);
        }
    } else if (cursor.take(123)) {
        const map = data.add(parent, key, dataMap, "", 0.0);
        flowSpace(cursor);
        while (!cursor.take(125)) {
            let name = "";
            if (cursor.take(34)) name = cursor.quoted();
            else if (cursor.take(39)) name = single(cursor);
            else name = flowPlain(cursor);
            if (data.find(map, name) !== 0) cursor.fail("This key is already defined");
            flowSpace(cursor);
            if (cursor.take(58)) readFlow(cursor, data, map, name, depth + 1);
            else data.addNull(map, name);
            flowSpace(cursor);
            if (cursor.take(125)) return;
            cursor.expect(44, "Expected a comma or a closing brace");
            flowSpace(cursor);
        }
    } else if (cursor.take(34)) {
        const text = cursor.quoted();
        data.addText(parent, key, text);
    } else if (cursor.take(39)) {
        const text = single(cursor);
        data.addText(parent, key, text);
    } else {
        const text = flowPlain(cursor);
        if (text === "" && depth !== 0 && data.at(parent).kind === dataList) cursor.fail("Expected a value");
        addScalar(data, parent, key, text);
    }
}

class YamlReader {
    private lines: List<string>;
    private row: uint32;
    private readonly name: string;
    private readonly first: uint32;

    constructor(text: string, name: string, first: uint32) {
        this.lines = splitLines(text);
        this.row = 0;
        this.name = name;
        this.first = first;
    }

    private line(): string { return at(this.lines, this.row); }
    private more(): boolean { return this.row < count(this.lines); }

    fail(column: uint32, message: string): never {
        let cursor = new Cursor(this.more() ? this.line() : "", this.name, this.first + this.row);
        cursor.position = column;
        cursor.fail(message);
    }

    // Moves to the next line with content and returns its indentation.
    next(this: mut<YamlReader>): uint32 | null {
        while (this.more()) {
            const line = this.line();
            if (!isEmpty(line)) {
                const indent = indentOf(line);
                if (codeAt(line, indent) === 9) this.fail(indent, "Use spaces for indentation");
                if (indent === 0 && startsAt(line, "---", 0)) this.fail(0, "Only one document is supported");
                return indent;
            }
            this.row += 1;
        }
        return null;
    }

    private blockScalar(this: mut<YamlReader>, header: string, outer: uint32, nested: boolean): string {
        const folded = codeAt(header, 0) === 62;
        let keep: uint32 = 0;
        let fixed: uint32 = 0;
        for (let i: uint32 = 1; i < length(header); i += 1) {
            const code = codeAt(header, i);
            if (code === 45 || code === 43) keep = code;
            else if (code >= 49 && code <= 57) fixed = code - 48;
            else this.fail(0, "Unknown block text option");
        }
        const smallest: uint32 = nested ? outer + 1 : 0;
        let indent: uint32 = fixed === 0 ? 0 : fixed + (nested ? outer : uint32(0));
        let output = builder();
        let breaks: uint32 = 0;
        let any = false;
        let wasMore = false;
        while (this.more()) {
            const line = this.line();
            const blank = skipBlank(line, 0) === length(line);
            const width = indentOf(line);
            if (!blank && indent === 0) {
                if (width < smallest) break;
                indent = width;
            }
            if (!blank && width < indent) break;
            this.row += 1;
            if (blank && (width <= indent || indent === 0)) {
                breaks += 1;
                continue;
            }
            const text = slice(line, indent, length(line));
            const deeper = isBlank(codeAt(text, 0));
            const joins = folded && any && !deeper && !wasMore;
            if (joins && breaks === 1) put(output, " ");
            else for (let i: uint32 = joins ? 1 : 0; i < breaks; i += 1) put(output, "\n");
            put(output, text);
            breaks = 1;
            any = true;
            wasMore = deeper;
        }
        if (keep === 45) return finish(output);
        if (keep !== 43 && any) breaks = 1;
        if (any || keep === 43) for (let i: uint32 = 0; i < breaks; i += 1) put(output, "\n");
        return finish(output);
    }

    // Joins the lines of a value that goes on after its first line.
    private gather(this: mut<YamlReader>, first: string, outer: uint32, nested: boolean): string {
        const code = codeAt(first, 0);
        const quoted = code === 34 || code === 39;
        const flow = code === 91 || code === 123;
        let output = builder();
        put(output, quoted || flow ? first : withoutComment(first));
        this.row += 1;
        let blank: uint32 = 0;
        while (this.more()) {
            if (quoted && quotedEnd(finish(output), 0) !== null) break;
            if (flow && closed(finish(output))) break;
            const line = this.line();
            const start = skipBlank(line, 0);
            if (start === length(line)) {
                blank += 1;
                this.row += 1;
                continue;
            }
            if (nested ? indentOf(line) <= outer : !quoted && !flow && blank !== 0) break;
            if (!quoted && !flow && codeAt(line, start) === 35) break;
            if (!quoted && !flow && keyEnd(line, start) !== null) this.fail(start, "This key is indented too far");
            if (flow) put(output, "\n");
            else if (blank === 0) put(output, " ");
            else for (let i: uint32 = 0; i < blank; i += 1) put(output, quoted ? "\\n" : "\n");
            blank = 0;
            put(output, quoted || flow ? slice(line, start, trimEnd(line, start)) : withoutComment(slice(line, start, length(line))));
            this.row += 1;
        }
        return finish(output);
    }

    private readInline(this: mut<YamlReader>, data: mut<Data>, parent: uint32, key: string, start: uint32, outer: uint32, nested: boolean): void {
        const line = this.line();
        const row = this.first + this.row;
        const text = slice(line, start, trimEnd(line, start));
        const code = codeAt(text, 0);
        if (code === 38 || code === 42 || code === 33) this.fail(start, "Anchors, aliases and tags are not supported");
        if (code === 37 || code === 64 || code === 96) this.fail(start, "This character cannot start a value");
        if (code === 124 || code === 62) {
            this.row += 1;
            const content = this.blockScalar(withoutComment(text), outer, nested);
            data.addText(parent, key, content);
            return;
        }
        if (keyEnd(text, 0) !== null || isDash(text, 0)) this.fail(start, "Quote this value or put it on its own line");
        const value = this.gather(text, outer, nested);
        if (code !== 34 && code !== 39 && code !== 91 && code !== 123) {
            addScalar(data, parent, key, value);
            return;
        }
        let cursor = new Cursor(value, this.name, row);
        readFlow(cursor, data, parent, key, 0);
        flowSpace(cursor);
        if (!cursor.done()) cursor.fail("Unexpected text after the value");
    }

    private readKey(line: string, start: uint32, end: uint32): string {
        const code = codeAt(line, start);
        if (code !== 34 && code !== 39) return slice(line, start, trimEnd(slice(line, 0, end), start));
        let cursor = new Cursor(line, this.name, this.first + this.row);
        cursor.position = start + 1;
        return code === 34 ? cursor.quoted() : single(cursor);
    }

    private readList(this: mut<YamlReader>, data: mut<Data>, list: uint32, indent: uint32, depth: uint32): void {
        while (true) {
            const next = this.next();
            if (next === null || next < indent) return;
            const line = this.line();
            if (next > indent) this.fail(next, "This line is indented too far");
            if (!isDash(line, indent)) return;
            const start = skipBlank(line, indent + 1);
            if (start === length(line) || codeAt(line, start) === 35) {
                this.row += 1;
                const inner = this.next();
                if (inner === null || inner <= indent) data.addNull(list, "");
                else this.readBlock(data, list, "", inner, indent, true, depth + 1);
            } else if (isDash(line, start) || keyEnd(line, start) !== null) {
                // Read the rest of this line as the first line of an inner block.
                let output = builder();
                for (let i: uint32 = 0; i < start; i += 1) put(output, " ");
                put(output, slice(line, start, length(line)));
                const row = this.row;
                let slot: mut<string> = edit(this.lines, row);
                slot = finish(output);
                this.readBlock(data, list, "", start, indent, true, depth + 1);
            } else this.readInline(data, list, "", start, indent, true);
        }
    }

    private readMap(this: mut<YamlReader>, data: mut<Data>, map: uint32, indent: uint32, depth: uint32): void {
        while (true) {
            const next = this.next();
            if (next === null || next < indent) return;
            const line = this.line();
            if (next > indent) this.fail(next, "This line is indented too far");
            const end = keyEnd(line, indent);
            if (end === null || isDash(line, indent)) this.fail(indent, "Expected a key and a colon");
            const key = this.readKey(line, indent, end);
            if (data.find(map, key) !== 0) this.fail(indent, "This key is already defined");
            const start = skipBlank(line, end + 1);
            if (start !== length(line) && codeAt(line, start) !== 35) {
                this.readInline(data, map, key, start, indent, true);
                continue;
            }
            this.row += 1;
            const inner = this.next();
            if (inner !== null && (inner > indent || (inner === indent && isDash(this.line(), indent)))) {
                this.readBlock(data, map, key, inner, indent, true, depth + 1);
            } else data.addNull(map, key);
        }
    }

    readBlock(this: mut<YamlReader>, data: mut<Data>, parent: uint32, key: string, indent: uint32, outer: uint32, nested: boolean, depth: uint32): void {
        if (depth > 500) this.fail(indent, "Too many nested values");
        const line = this.line();
        if (isDash(line, indent)) {
            const list = data.add(parent, key, dataList, "", 0.0);
            this.readList(data, list, indent, depth);
        } else if (keyEnd(line, indent) !== null) {
            const map = data.add(parent, key, dataMap, "", 0.0);
            this.readMap(data, map, indent, depth);
        } else this.readInline(data, parent, key, indent, outer, nested);
    }

    start(this: mut<YamlReader>): void {
        while (this.more() && isEmpty(this.line())) this.row += 1;
        if (this.more() && this.line() === "---") this.row += 1;
    }
}

// Whether every bracket outside quotes is closed.
function closed(text: string): boolean {
    let depth: uint32 = 0;
    let i: uint32 = 0;
    while (i < length(text)) {
        const code = codeAt(text, i);
        if (code === 34 || code === 39) {
            const end = quotedEnd(text, i);
            if (end === null) return false;
            i = end;
            continue;
        }
        if (code === 91 || code === 123) depth += 1;
        if (code === 93 || code === 125) {
            if (depth <= 1) return true;
            depth -= 1;
        }
        i += 1;
    }
    return false;
}

export function parseYaml(text: string, name: string, firstLine: uint32): Data {
    let reader = new YamlReader(text, name, firstLine);
    let data = new Data();
    reader.start();
    const indent = reader.next();
    if (indent === null) data.addNull(0, "");
    else reader.readBlock(data, 0, "", indent, 0, false, 0);
    if (reader.next() !== null) reader.fail(0, "Unexpected text after the value");
    return move(data);
}
