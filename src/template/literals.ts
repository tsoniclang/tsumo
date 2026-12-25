// Reads the numbers and the characters in single quotes of a template, in the forms of Go.
import { isDigit, isWhite } from "../text/characters";
import type { Cursor } from "../data/cursor";
import { isOctalTail, readFloat, readInteger } from "../text/numbers";

function refuse(cursor: mut<Cursor>, start: Position): never {
    cursor.position = start;
    cursor.fail("This is not a number");
}

function digitOf(code: uint32): uint32 {
    if (isDigit(code)) return code - "0".code;
    if (code >= "a".code && code <= "f".code) return code - "a".code + 10;
    if (code >= "A".code && code <= "F".code) return code - "A".code + 10;
    return 16;
}

// The base that the letter after a first zero selects. The zero itself is a digit of a number without such a letter.
function takeBase(cursor: mut<Cursor>): uint32 {
    if (cursor.take("x".code) || cursor.take("X".code)) return 16;
    if (cursor.take("o".code) || cursor.take("O".code)) return 8;
    if (cursor.take("b".code) || cursor.take("B".code)) return 2;
    return 10;
}

// Reads digits and tells whether there were any. An underscore stands between two digits, or after the letter of a base.
function digits(cursor: mut<Cursor>, start: Position, base: uint32, first: boolean): boolean {
    let any = false;
    let separated = false;
    let allowed = first;
    while (true) {
        const code = cursor.code();
        if (code === null) break;
        if (code === "_".code) {
            if (!allowed) refuse(cursor, start);
            allowed = false;
            separated = true;
        } else if (digitOf(code) < base) {
            any = true;
            allowed = true;
            separated = false;
        } else break;
        cursor.take(code);
    }
    if (separated) refuse(cursor, start);
    return any;
}

// A number and a character end at a space or at a mark that ends the value.
function endValue(cursor: mut<Cursor>, start: Position): void {
    const code = cursor.code();
    if (code === null || isWhite(code) || code === ")".code || code === "|".code || code === "}".code) return;
    refuse(cursor, start);
}

// The value of a hexadecimal float that is written correctly, or null if it is too large. It is rounded once, to the nearest
// float64, and to the even one of two that are equally near.
function hexadecimal(text: string): float64 | null {
    let mantissa: uint64 = 0;
    let exponent: int64 = 0;
    let written: int64 = 0;
    let negative = false;
    let down = false;
    let fraction = false;
    let power = false;
    let lost = false;
    let at: Position | null = text.start;
    while (at !== null) {
        const code = at.code;
        if (code === null) break;
        if (code === "-".code) {
            if (power) down = true;
            else negative = true;
        } else if (code === ".".code) fraction = true;
        else if (code === "p".code || code === "P".code) power = true;
        else if (power) {
            if (isDigit(code) && written < 1_000_000_000_000) written = written * 10 + int64(code - "0".code);
        } else {
            const digit = digitOf(code);
            if (digit < 16) {
                const kept = mantissa < 1_152_921_504_606_846_976;
                if (kept) mantissa = mantissa * 16 + uint64(digit);
                else if (digit !== 0) lost = true;
                if (kept && fraction) exponent -= 4;
                if (!kept && !fraction) exponent += 4;
            }
        }
        at = at.next();
    }
    if (mantissa === 0) return negative ? -0.0 : 0.0;
    exponent += down ? -written : written;
    while (mantissa < 9_223_372_036_854_775_808) {
        mantissa *= 2;
        exponent -= 1;
    }
    if (exponent > 1024) return null;
    // 53 bits are kept, and fewer if the last of them would be less than the smallest float64.
    const least: int64 = -1074 - exponent;
    const drop: int64 = least > 65 ? 65 : least > 11 ? least : 11;
    let half = false;
    for (let i: int64 = 0; i < drop; i += 1) {
        if (half) lost = true;
        half = mantissa % 2 === 1;
        mantissa /= 2;
    }
    if (half && (lost || mantissa % 2 === 1)) mantissa += 1;
    if (mantissa === 0) return negative ? -0.0 : 0.0;
    exponent += drop;
    let value = float64(mantissa);
    for (; exponent > 0; exponent -= 1) value *= 2.0;
    for (; exponent < 0; exponent += 1) value /= 2.0;
    if (value > 1.7976931348623157e308) return null;
    return negative ? -value : value;
}

export function readNumber(cursor: mut<Cursor>): int64 | float64 {
    const start = cursor.position;
    if (!cursor.take("+".code)) cursor.take("-".code);
    const whole = cursor.position;
    const zero = cursor.take("0".code);
    const base: uint32 = zero ? takeBase(cursor) : 10;
    const decimal = base === 10;
    let any = digits(cursor, start, base, zero);
    if (zero && decimal) any = true;
    let float = false;
    if ((decimal || base === 16) && cursor.take(".".code)) {
        float = true;
        if (digits(cursor, start, base, false)) any = true;
    }
    if (!any) refuse(cursor, start);
    const power = decimal ? cursor.take("e".code) || cursor.take("E".code)
        : base === 16 && (cursor.take("p".code) || cursor.take("P".code));
    if (power) {
        float = true;
        if (!cursor.take("+".code)) cursor.take("-".code);
        if (!digits(cursor, start, 10, false)) refuse(cursor, start);
    }
    if (cursor.sees("i")) {
        cursor.position = start;
        cursor.fail("Complex numbers are not supported");
    }
    endValue(cursor, start);
    const text = cursor.text.slice(start, cursor.position);
    let value: int64 | float64 | null;
    if (!float) value = zero && decimal && !isOctalTail(cursor.text.slice(whole, cursor.position).start) ? null : readInteger(text);
    else if (decimal) value = readFloat(text.split("_").join(""));
    else value = power ? hexadecimal(text) : null;
    if (value === null) refuse(cursor, start);
    return value;
}

function escaped(cursor: mut<Cursor>, start: Position): uint32 {
    const code = cursor.code() ?? 0;
    cursor.take(code);
    if (code === "a".code) return 7;
    if (code === "b".code) return 8;
    if (code === "t".code) return 9;
    if (code === "n".code) return 10;
    if (code === "v".code) return 11;
    if (code === "f".code) return 12;
    if (code === "r".code) return 13;
    if (code === "\\".code || code === "'".code) return code;
    if (code === "x".code) return cursor.hex(2);
    if (code === "u".code) return cursor.hex(4);
    if (code === "U".code) return cursor.hex(8);
    let value: uint32 = digitOf(code);
    for (let i: uint32 = 0; i < 2 && value < 256; i += 1) {
        const next = cursor.code() ?? 0;
        const digit = digitOf(next);
        value = digit < 8 ? value * 8 + digit : 256;
        cursor.take(next);
    }
    if (digitOf(code) > 7 || value > 255) refuse(cursor, start);
    return value;
}

// The number of the one character between single quotes.
export function readCharacter(cursor: mut<Cursor>): int64 {
    const start = cursor.position;
    cursor.take("'".code);
    const code = cursor.code();
    if (code === null || code === "'".code || code === "\n".code) refuse(cursor, start);
    cursor.take(code);
    const value = code === "\\".code ? escaped(cursor, start) : code;
    if (string.fromCode(value) === null || !cursor.take("'".code)) refuse(cursor, start);
    endValue(cursor, start);
    return int64(value);
}
