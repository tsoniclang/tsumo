// Reads a data file's text by position and parses its numbers.
import { isDigit, isLetter } from "../characters";
import { readFloat, readInteger } from "../numbers";
import type { Source } from "../source";

function scalarText(code: uint32): string {
    if (code === "\0".code) return "\uFFFD";
    return string.fromCode(code) ?? "\uFFFD";
}

export class Cursor {
    readonly source: Source;
    readonly text: string;
    position: Position;
    strict: boolean;     // only the escapes of JSON, and no control characters in strings

    constructor(source: Source) {
        this.source = source;
        this.text = source.text;
        this.position = source.text.start;
        this.strict = false;
    }

    code(): uint32 | null {
        return this.position.code;
    }

    done(): boolean {
        return this.position === this.text.end;
    }

    sees(part: string): boolean {
        return this.position.after(part) !== null;
    }

    fail(message: string): never {
        this.source.fail(this.position, message);
    }

    take(this: mut<Cursor>, code: uint32): boolean {
        const current = this.position.code;
        if (current === null || current !== code) return false;
        this.step();
        return true;
    }

    expect(this: mut<Cursor>, code: uint32, message: string): void {
        if (!this.take(code)) this.fail(message);
    }

    blanks(this: mut<Cursor>): void {
        while (true) {
            if (!this.take(" ".code) && !this.take("\t".code)) return;
        }
    }

    private step(this: mut<Cursor>): void {
        const next = this.position.next();
        if (next === null) return;
        this.position = next;
    }

    hex(this: mut<Cursor>, digits: uint32): uint32 {
        let value: uint32 = 0;
        for (let i: uint32 = 0; i < digits; i += 1) {
            const code = this.position.code;
            if (code === null) this.fail("Expected a hexadecimal digit");
            if (isDigit(code)) value = value * 16 + code - "0".code;
            else if (code >= "A".code && code <= "F".code) value = value * 16 + code - "A".code + 10;
            else if (code >= "a".code && code <= "f".code) value = value * 16 + code - "a".code + 10;
            else this.fail("Expected a hexadecimal digit");
            this.step();
        }
        return value;
    }

    private escape(this: mut<Cursor>, output: mut<string[]>): void {
        const code = this.position.code;
        if (code === null) this.fail("Unknown escape");
        const at = this.position;
        this.step();
        if (code === "n".code) output.add("\n");
        else if (code === "t".code) output.add("\t");
        else if (code === "r".code) output.add("\r");
        else if (code === "b".code) output.add("\b");
        else if (code === "f".code) output.add("\f");
        else if (code === "e".code && !this.strict) output.add("\x1b");
        else if (code === "\"".code || code === "/".code || code === "\\".code) {
            output.add(this.text.slice(at, this.position));
        } else if (code === "x".code && !this.strict) {
            output.add(scalarText(this.hex(2)));
        } else if (code === "U".code && !this.strict) {
            output.add(scalarText(this.hex(8)));
        } else if (code === "u".code) {
            this.unicode(output);
        } else {
            this.position = at;
            this.fail("Unknown escape");
        }
    }

    private unicode(this: mut<Cursor>, output: mut<string[]>): void {
        const first = this.hex(4);
        if (first >= 0xd800 && first < 0xdc00) {
            const after = this.position.after("\\u");
            if (after !== null) {
                const back = this.position;
                this.position = after;
                const second = this.hex(4);
                if (second >= 0xdc00 && second < 0xe000) {
                    const code: uint32 = 0x10000 + (first - 0xd800) * 1024 + second - 0xdc00;
                    output.add(scalarText(code));
                    return;
                }
                this.position = back;
            }
        }
        output.add(scalarText(first));
    }

    // Reads a double quoted string on one line, after its opening quote.
    quoted(this: mut<Cursor>): string {
        let output: string[] = [];
        let start = this.position;
        while (true) {
            const code = this.position.code;
            if (code === null) this.fail("The string has no closing quote");
            if (code === "\n".code || code === "\r".code) this.fail("The string has no closing quote");
            if (this.strict && code < " ".code) this.fail("A string of JSON cannot have this control character");
            if (code === "\"".code) break;
            const at = this.position;
            this.step();
            if (code !== "\\".code) continue;
            output.add(this.text.slice(start, at));
            this.escape(output);
            start = this.position;
        }
        output.add(this.text.slice(start, this.position));
        this.step();
        return output.join("");
    }

    // Handles a backslash at the end of a line in a three quote string.
    private continueLine(this: mut<Cursor>, output: mut<string[]>): void {
        const back = this.position;
        this.blanks();
        this.take("\r".code);
        if (this.take("\n".code)) {
            while (true) {
                const code = this.position.code;
                if (code === null) return;
                if (code !== " ".code && code !== "\t".code && code !== "\n".code && code !== "\r".code) return;
                this.step();
            }
        } else {
            this.position = back;
            this.escape(output);
        }
    }

    // The content of a TOML string in three quotes. A backslash at the end of
    // a line removes the line break and the space after it.
    block(this: mut<Cursor>, quote: uint32): string {
        const mark = quote === "\"".code ? "\"\"\"" : "'''";
        let output: string[] = [];
        this.take("\r".code);
        this.take("\n".code);
        let start = this.position;
        while (true) {
            const code = this.position.code;
            if (code === null) this.fail("The string has no closing quotes");
            const after = this.position.after(mark);
            if (after !== null) {
                const nextCode = after.code;
                if (nextCode === null || nextCode !== quote) break;
            }
            const at = this.position;
            this.step();
            if (code !== "\\".code || quote !== "\"".code) continue;
            output.add(this.text.slice(start, at));
            this.continueLine(output);
            start = this.position;
        }
        output.add(this.text.slice(start, this.position));
        const closing = this.position.after(mark);
        if (closing === null) this.fail("The string has no closing quotes");
        this.position = closing;
        return output.join("");
    }
}

// The control characters that a whole document of TOML or YAML cannot have, also in its comments. Both allow tabs and line
// ends, and TOML allows a carriage return only before the end of a line.
export function checkCharacters(source: Source, yaml: boolean): void {
    let at = source.text.start;
    while (true) {
        const code = at.code;
        if (code === null) return;
        const next = at.next() ?? at;
        let wrong = code === 127 || (code < " ".code && code !== "\t".code && code !== "\n".code);
        if (code === "\r".code) wrong = !yaml && (next.code ?? 0) !== "\n".code;
        if (yaml && code > 127) wrong = (code < 160 && code !== 133) || code === 0xfffe || code === 0xffff;
        if (wrong) source.fail(at, "This control character is not allowed");
        at = next;
    }
}

function digits(start: Position): Position {
    let at = start;
    while (true) {
        const code = at.code;
        if (code === null || !isDigit(code)) return at;
        const next = at.next();
        if (next === null) return at;
        at = next;
    }
}

function fraction(at: Position): Position | null {
    const start = at.next();
    if (start === null) return null;
    const end = digits(start);
    return end === start ? null : end;
}

function exponent(at: Position): Position | null {
    const afterExp = at.next();
    if (afterExp === null) return null;
    const sign = afterExp.code;
    let start = afterExp;
    if (sign !== null && (sign === "+".code || sign === "-".code)) {
        const next = afterExp.next();
        if (next === null) return null;
        start = next;
    }
    const end = digits(start);
    return end === start ? null : end;
}

// The number that all of a text spells, or null. JSON, TOML and YAML forbid
// leading zeros.
export function parseNumber(text: string): int64 | float64 | null {
    const first = text.start.code;
    if (first === null) return null;
    const markAt = text.start.next();
    const mark = markAt === null ? null : markAt.code;
    if (first === "0".code && mark !== null && (mark === "x".code || mark === "o".code || mark === "b".code)) {
        return readInteger(text);
    }
    let at = text.start;
    if (first === "-".code || first === "+".code) {
        const next = at.next();
        if (next === null) return null;
        at = next;
    }
    const firstDigit = at.code;
    if (firstDigit === null) return null;
    let i = digits(at);
    if (i === at) return null;
    const afterOne = at.next();
    if (afterOne === null) return null;
    if (firstDigit === "0".code && afterOne < i) return null;
    if (i === text.end) return readInteger(text) ?? readFloat(text);
    const dot = i.code;
    if (dot !== null && dot === ".".code) {
        const next = fraction(i);
        if (next === null) return null;
        i = next;
    }
    const exp = i.code;
    if (exp !== null && (exp === "e".code || exp === "E".code)) {
        const next = exponent(i);
        if (next === null) return null;
        i = next;
    }
    return i === text.end ? readFloat(text) : null;
}

export function isName(code: uint32): boolean {
    return isLetter(code) || isDigit(code) || code === "_".code || code === "-".code;
}
