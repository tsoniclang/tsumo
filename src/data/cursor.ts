import { Error } from "tsonic/resources";
import { isDigit, isLetter } from "../characters.js";
import { type Builder, builder, codeAt, finish, length, numberText, put, scalar, slice, startsAt, toNumber } from "../native/text.js";
import { putNumber } from "../numbers.js";
import { type Data, dataFloat, dataInteger } from "./data.js";

export class Cursor {
    readonly text: string;
    readonly name: string;
    readonly line: uint32;
    position: uint32;
    strict: boolean;     // only the escapes of JSON

    constructor(text: string, name: string, line: uint32) {
        this.text = text;
        this.name = name;
        this.line = line;
        this.position = 0;
        this.strict = false;
    }

    code(): uint32 { return codeAt(this.text, this.position); }
    done(): boolean { return this.position >= length(this.text); }
    sees(part: string): boolean { return startsAt(this.text, part, this.position); }

    fail(message: string): never {
        let line = this.line;
        let column: uint32 = 1;
        for (let i: uint32 = 0; i < this.position && i < length(this.text); i += 1) {
            column += 1;
            if (codeAt(this.text, i) === 10) {
                line += 1;
                column = 1;
            }
        }
        let output = builder();
        put(output, this.name);
        put(output, ":");
        putNumber(output, line);
        put(output, ":");
        putNumber(output, column);
        put(output, ": ");
        put(output, message);
        throw new Error(finish(output));
    }

    take(this: mut<Cursor>, code: uint32): boolean {
        if (this.code() !== code || this.done()) return false;
        this.position += 1;
        return true;
    }

    expect(this: mut<Cursor>, code: uint32, message: string): void {
        if (!this.take(code)) this.fail(message);
    }

    blanks(this: mut<Cursor>): void {
        while (this.code() === 32 || this.code() === 9) this.position += 1;
    }

    private hex(this: mut<Cursor>, digits: uint32): uint32 {
        let value: uint32 = 0;
        for (let i: uint32 = 0; i < digits; i += 1) {
            const code = this.code();
            if (isDigit(code)) value = value * 16 + code - 48;
            else if (code >= 65 && code <= 70) value = value * 16 + code - 55;
            else if (code >= 97 && code <= 102) value = value * 16 + code - 87;
            else this.fail("Expected a hexadecimal digit");
            this.position += 1;
        }
        return value;
    }

    private escape(this: mut<Cursor>, output: mut<Builder>): void {
        const code = this.code();
        this.position += 1;
        if (code === 110) put(output, "\n");
        else if (code === 116) put(output, "\t");
        else if (code === 114) put(output, "\r");
        else if (code === 98) put(output, scalar(8));
        else if (code === 102) put(output, scalar(12));
        else if (code === 101 && !this.strict) put(output, scalar(27));
        else if (code === 34 || code === 47 || code === 92) put(output, slice(this.text, this.position - 1, this.position));
        else if (code === 120 && !this.strict) {
            const value = this.hex(2);
            put(output, scalar(value));
        } else if (code === 85 && !this.strict) {
            const value = this.hex(8);
            put(output, scalar(value));
        } else if (code === 117) {
            const first = this.hex(4);
            if (first >= 0xd800 && first < 0xdc00 && this.sees("\\u")) {
                const back = this.position;
                this.position += 2;
                const second = this.hex(4);
                if (second >= 0xdc00 && second < 0xe000) {
                    put(output, scalar(0x10000 + (first - 0xd800) * 1024 + second - 0xdc00));
                    return;
                }
                this.position = back;
            }
            put(output, scalar(first));
        } else {
            this.position -= 1;
            this.fail("Unknown escape");
        }
    }

    // Reads a double quoted string on one line, after its opening quote.
    quoted(this: mut<Cursor>): string {
        let output = builder();
        let start = this.position;
        while (true) {
            const code = this.code();
            if (this.done() || code < 32 && code !== 9) this.fail("The string has no closing quote");
            if (code === 34) break;
            this.position += 1;
            if (code !== 92) continue;
            put(output, slice(this.text, start, this.position - 1));
            this.escape(output);
            start = this.position;
        }
        put(output, slice(this.text, start, this.position));
        this.position += 1;
        return finish(output);
    }

    // The content of a TOML string in three quotes. A backslash at the end of
    // a line removes the line break and the space after it.
    block(this: mut<Cursor>, quote: uint32): string {
        const mark = quote === 34 ? "\"\"\"" : "'''";
        let output = builder();
        if (this.code() === 13) this.position += 1;
        if (this.code() === 10) this.position += 1;
        let start = this.position;
        while (true) {
            if (this.done()) this.fail("The string has no closing quotes");
            if (this.sees(mark) && codeAt(this.text, this.position + 3) !== quote) break;
            const code = this.code();
            this.position += 1;
            if (code !== 92 || quote !== 34) continue;
            put(output, slice(this.text, start, this.position - 1));
            const back = this.position;
            this.blanks();
            if (this.code() === 13) this.position += 1;
            if (this.code() === 10) {
                while (this.code() === 32 || this.code() === 9 || this.code() === 10 || this.code() === 13) this.position += 1;
            } else {
                this.position = back;
                this.escape(output);
            }
            start = this.position;
        }
        put(output, slice(this.text, start, this.position));
        this.position += 3;
        return finish(output);
    }
}

function digits(text: string, start: uint32): uint32 {
    let i = start;
    while (isDigit(codeAt(text, i))) i += 1;
    return i;
}

function radixNumber(text: string): boolean {
    const kind = codeAt(text, 1);
    if (codeAt(text, 0) !== 48 || (kind !== 120 && kind !== 111 && kind !== 98) || length(text) < 3) return false;
    for (let i: uint32 = 2; i < length(text); i += 1) {
        const code = codeAt(text, i);
        if (kind === 98 ? code !== 48 && code !== 49 : kind === 111 ? code < 48 || code > 55
            : !isDigit(code) && !(code >= 65 && code <= 70) && !(code >= 97 && code <= 102)) return false;
    }
    return true;
}

// Adds text as a number if all of it is one. JSON and TOML forbid leading zeros.
export function addNumber(data: mut<Data>, parent: uint32, key: string, text: string): boolean {
    if (radixNumber(text)) {
        const value = toNumber(text);
        data.add(parent, key, dataInteger, numberText(value), value);
        return true;
    }
    const sign = codeAt(text, 0) === 45 || codeAt(text, 0) === 43 ? uint32(1) : uint32(0);
    let i = digits(text, sign);
    if (i === sign || (codeAt(text, sign) === 48 && i > sign + 1)) return false;
    let whole = true;
    if (codeAt(text, i) === 46) {
        const start = i + 1;
        i = digits(text, start);
        if (i === start) return false;
        whole = false;
    }
    if (codeAt(text, i) === 101 || codeAt(text, i) === 69) {
        const next = codeAt(text, i + 1);
        const start = next === 43 || next === 45 ? i + 2 : i + 1;
        i = digits(text, start);
        if (i === start) return false;
        whole = false;
    }
    if (i !== length(text)) return false;
    const value = toNumber(text);
    if (whole) data.add(parent, key, dataInteger, codeAt(text, 0) === 43 ? slice(text, 1, length(text)) : text, value);
    else data.add(parent, key, dataFloat, numberText(value), value);
    return true;
}

export function isName(code: uint32): boolean { return isLetter(code) || isDigit(code) || code === 95 || code === 45; }
