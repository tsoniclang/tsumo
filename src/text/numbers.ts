// Reading and writing numbers in the forms Tsumo uses.
import { decimalOf, rounded } from "./decimal";

function digitValue(code: uint32, base: uint32): int32 {
    if (code >= '0'.code && code <= '9'.code) {
        const value: uint32 = code - '0'.code;
        if (value < base) return int32(value);
        return -1;
    }
    if (base === 16) {
        if (code >= 'a'.code && code <= 'f'.code) return int32(code - 'a'.code + 10);
        if (code >= 'A'.code && code <= 'F'.code) return int32(code - 'A'.code + 10);
    }
    return -1;
}

function parseIntegerDigits(from: Position, base: uint32, limit: uint64): uint64 | null {
    let at = from;
    let value: uint64 = 0;
    let seen = false;
    const width: uint64 = uint64(base);
    while (true) {
        const code = at.code;
        if (code === null) break;
        if (code !== '_'.code) {
            const digit = digitValue(code, base);
            if (digit < 0) return null;
            const amount: uint64 = uint64(digit);
            if (value > (limit - amount) / width) return null;
            value = value * width + amount;
            seen = true;
        }
        const next = at.next();
        if (next === null) break;
        at = next;
    }
    if (seen) return value;
    return null;
}

// Whether all that follows is digits of base 8 and underscores.
export function isOctalTail(from: Position): boolean {
    let at = from;
    while (true) {
        const code = at.code;
        if (code === null) return true;
        if (code !== '_'.code && (code < '0'.code || code > '7'.code)) return false;
        const next = at.next();
        if (next === null) return true;
        at = next;
    }
}

function integerValue(magnitude: uint64 | null, negative: boolean): int64 | null {
    if (magnitude === null) return null;
    if (!negative) return int64(magnitude);
    if (magnitude === 9223372036854775808) return int64(magnitude);
    return -int64(magnitude);
}

export function readInteger(text: string): int64 | null {
    let at = text.start;
    const first = at.code;
    if (first === null) return null;
    let negative = false;
    if (first === '+'.code || first === '-'.code) {
        negative = first === '-'.code;
        const next = at.next();
        if (next === null) return null;
        at = next;
    }
    const start = at.code;
    if (start === null) return null;
    const limit: uint64 = negative ? 9223372036854775808 : 9223372036854775807;
    if (start === '0'.code) {
        const second = at.next();
        if (second !== null) {
            const marker = second.code;
            let base: uint32 = 0;
            if (marker !== null) {
                if (marker === 'x'.code || marker === 'X'.code) base = 16;
                else if (marker === 'b'.code || marker === 'B'.code) base = 2;
                else if (marker === 'o'.code || marker === 'O'.code) base = 8;
            }
            if (base !== 0) {
                const rest = second.next();
                if (rest === null) return null;
                return integerValue(parseIntegerDigits(rest, base, limit), negative);
            }
        }
    }
    if (start < '0'.code || start > '9'.code) return null;
    const base: uint32 = start === '0'.code && isOctalTail(at) ? 8 : 10;
    return integerValue(parseIntegerDigits(at, base, limit), negative);
}

function scanDigits(from: Position, underscores: boolean): Position {
    let at = from;
    while (true) {
        const code = at.code;
        if (code === null) return at;
        if (code === '_'.code) {
            if (!underscores) return at;
        } else if (code < '0'.code || code > '9'.code) {
            return at;
        }
        const next = at.next();
        if (next === null) return at;
        at = next;
    }
}

function scanExponent(at: Position): Position | null {
    const start = at.next();
    if (start === null) return null;
    let point = start;
    const sign = point.code;
    if (sign !== null && (sign === '+'.code || sign === '-'.code)) {
        const next = point.next();
        if (next === null) return null;
        point = next;
    }
    const end = scanDigits(point, false);
    if (end === point) return null;
    return end;
}

function validFloatText(text: string): boolean {
    let at = text.start;
    const sign = at.code;
    if (sign === null) return false;
    if (sign === '+'.code || sign === '-'.code) {
        const next = at.next();
        if (next === null) return false;
        at = next;
    }
    const first = at.code;
    if (first === null) return false;
    if (first === '.'.code) {
        const start = at.next();
        if (start === null) return false;
        const after = scanDigits(start, false);
        if (after === start) return false;
        at = after;
    } else if (first >= '0'.code && first <= '9'.code) {
        at = scanDigits(at, true);
        const dot = at.code;
        if (dot !== null && dot === '.'.code) {
            const start = at.next();
            if (start === null) return false;
            at = scanDigits(start, true);
        }
    } else return false;
    const eCode = at.code;
    if (eCode !== null && (eCode === 'e'.code || eCode === 'E'.code)) {
        const end = scanExponent(at);
        if (end === null) return false;
        at = end;
    }
    return at.code === null;
}

function canonicalFloatText(text: string): string {
    let cleaned = text.split('_').join('').lower();
    if (cleaned.startsWith('+')) {
        const after = cleaned.start.next();
        if (after !== null) cleaned = cleaned.slice(after);
    }
    cleaned = cleaned.split('-.').join('-0.');
    if (cleaned.startsWith('.')) cleaned = '0' + cleaned;
    if (cleaned.endsWith('.')) cleaned = cleaned + '0';
    return cleaned.split('.e').join('.0e');
}

export function readFloat(text: string): float64 | null {
    if (!validFloatText(text)) return null;
    return float64.parse(canonicalFloatText(text));
}

function firstSignificant(digits: string): Position {
    let at = digits.start;
    while (true) {
        const code = at.code;
        if (code === null || code !== '0'.code) return at;
        const next = at.next();
        if (next === null) return at;
        at = next;
    }
}

function withoutLastZeros(digits: string): string {
    let end = digits.end;
    while (true) {
        const before = end.previous();
        if (before === null || (before.code ?? 0) !== '0'.code) return digits.slice(digits.start, end);
        end = before;
    }
}

function coefficientOf(digits: string): string {
    const second = digits.start.next();
    if (digits.characterCount === 1 || second === null) return digits;
    return digits.slice(digits.start, second) + '.' + digits.slice(second);
}

function exponentSuffix(exponent: int32): string {
    let sign = '+';
    let value: int32 = exponent;
    if (exponent < 0) {
        sign = '-';
        value = -exponent;
    }
    const magnitude = uint32(value);
    const digits = `${magnitude}`;
    const padded = magnitude < 10 ? '0' + digits : digits;
    return 'e' + sign + padded;
}

function exponentialText(text: string): string {
    let body = text;
    let negative = false;
    if (body.startsWith('-')) {
        negative = true;
        const after = body.start.next();
        body = after === null ? '' : body.slice(after);
    }
    let explicit: int32 = 0;
    let mantissa = body;
    const eAt = body.find('e');
    if (eAt !== null) {
        const after = eAt.next();
        let exponentText = after === null ? '' : body.slice(after);
        if (exponentText.startsWith('+')) {
            const plus = exponentText.start.next();
            if (plus !== null) exponentText = exponentText.slice(plus);
        }
        const parsed = int32.parse(exponentText);
        if (parsed === null) return text;
        explicit = parsed;
        mantissa = body.slice(body.start, eAt);
    }
    const pieces = mantissa.split('.');
    const before = pieces[0];
    const afterDot = pieces.count > 1 ? pieces[1] : '';
    const all = before + afterDot;
    const first = firstSignificant(all);
    if (first === all.end) return '0';
    const digits = withoutLastZeros(all.slice(first));
    const leading = all.slice(all.start, first).characterCount;
    const point = int32(before.characterCount) - 1 - int32(leading);
    const coefficient = coefficientOf(digits);
    return (negative ? '-' : '') + coefficient + exponentSuffix(point + explicit);
}

function infiniteSign(value: float64): int32 {
    if (value > 1.7976931348623157e308) return 1;
    if (value < -1.7976931348623157e308) return -1;
    return 0;
}

// A number as Go prints it: from a million on with an exponent.
export function writeFloat(value: float64): string {
    if (value !== value) return 'NaN';
    const infinite = infiniteSign(value);
    if (infinite > 0) return '+Inf';
    if (infinite < 0) return '-Inf';
    if (value === 0.0) return 1.0 / value < 0.0 ? '-0' : '0';
    const text = `${value}`;
    const size = value < 0.0 ? -value : value;
    if (size < 0.0001 || size >= 1e6) return exponentialText(text);
    return text;
}

export function writeFixed(value: float64, digits: uint32): string {
    if (value !== value) return 'NaN';
    const infinite = infiniteSign(value);
    if (infinite > 0) return 'Infinity';
    if (infinite < 0) return '-Infinity';
    const count: uint32 = digits > 100 ? 100 : digits;
    const decimal = decimalOf(value);
    if (decimal === null) return 'NaN';
    return rounded(decimal, count);
}
