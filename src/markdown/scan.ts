import { isBlank, isDigit, isLetter, isMark, isWhite, skipWhite } from "../characters.js";
import { type Builder, builder, codeAt, find, finish, length, namedEntity, put, scalar, slice, startsAt } from "../native/text.js";

// Each scan function returns the end of the construct at start, or null.

export function scanLabel(text: string, start: uint32): uint32 | null {
    if (codeAt(text, start) !== 91) return null;
    let content = false;
    for (let i = start + 1; i < length(text) && i - start <= 1000; i += 1) {
        const code = codeAt(text, i);
        if (code === 91) return null;
        if (code === 93) {
            if (content) return i + 1;
            return null;
        }
        if (!isWhite(code)) content = true;
        if (code === 92 && isMark(codeAt(text, i + 1))) i += 1;
    }
    return null;
}

export function scanDestination(text: string, start: uint32): uint32 | null {
    const end = length(text);
    let i = start;
    if (codeAt(text, start) === 60) {
        i += 1;
        while (i < end) {
            const code = codeAt(text, i);
            if (code === 62) return i + 1;
            if (code === 60 || code === 10) return null;
            i = code === 92 && isMark(codeAt(text, i + 1)) ? i + 2 : i + 1;
        }
        return null;
    }
    let depth: uint32 = 0;
    while (i < end) {
        const code = codeAt(text, i);
        if (code <= 32 || code === 127) break;
        if (code === 92 && isMark(codeAt(text, i + 1))) {
            i += 2;
            continue;
        }
        if (code === 40) depth += 1;
        if (depth > 32) return null;
        if (code === 41) {
            if (depth === 0) break;
            depth -= 1;
        }
        i += 1;
    }
    if (depth !== 0) return null;
    return i;
}

export function destination(text: string, start: uint32, end: uint32): string {
    if (codeAt(text, start) === 60) return unescape(slice(text, start + 1, end - 1));
    return unescape(slice(text, start, end));
}

export function scanTitle(text: string, start: uint32): uint32 | null {
    const open = codeAt(text, start);
    if (open !== 34 && open !== 39 && open !== 40) return null;
    const close: uint32 = open === 40 ? 41 : open;
    let i = start + 1;
    while (i < length(text)) {
        const code = codeAt(text, i);
        if (code === close) return i + 1;
        if (code === 40 && open === 40) return null;
        i = code === 92 && isMark(codeAt(text, i + 1)) ? i + 2 : i + 1;
    }
    return null;
}

function digitValue(code: uint32, hex: boolean): uint32 | null {
    if (isDigit(code)) return code - 48;
    if (!hex) return null;
    if (code >= 65 && code <= 70) return code - 55;
    if (code >= 97 && code <= 102) return code - 87;
    return null;
}

function numericEnd(text: string, start: uint32): uint32 | null {
    const mark = codeAt(text, start + 2);
    const hex = mark === 120 || mark === 88;
    const first = hex ? start + 3 : start + 2;
    let i = first;
    while (digitValue(codeAt(text, i), hex) !== null) i += 1;
    if (i === first || i - first > (hex ? uint32(6) : uint32(7)) || codeAt(text, i) !== 59) return null;
    return i + 1;
}

export function scanEntity(text: string, start: uint32): uint32 | null {
    if (codeAt(text, start) !== 38) return null;
    if (codeAt(text, start + 1) === 35) return numericEnd(text, start);
    let i = start + 1;
    while (isLetter(codeAt(text, i)) || isDigit(codeAt(text, i))) i += 1;
    if (i === start + 1 || codeAt(text, i) !== 59) return null;
    if (namedEntity(slice(text, start + 1, i)) === null) return null;
    return i + 1;
}

export function entityText(text: string, start: uint32, end: uint32): string {
    if (codeAt(text, start + 1) !== 35) return namedEntity(slice(text, start + 1, end - 1)) ?? "";
    const mark = codeAt(text, start + 2);
    const hex = mark === 120 || mark === 88;
    let value: uint32 = 0;
    for (let i = hex ? start + 3 : start + 2; i < end - 1; i += 1) {
        value = value * (hex ? uint32(16) : uint32(10)) + (digitValue(codeAt(text, i), hex) ?? 0);
    }
    return scalar(value);
}

export function unescape(text: string): string {
    let output = builder();
    let start: uint32 = 0;
    let i: uint32 = 0;
    while (i < length(text)) {
        const code = codeAt(text, i);
        if (code === 92 && isMark(codeAt(text, i + 1))) {
            put(output, slice(text, start, i));
            start = i + 1;
            i += 2;
            continue;
        }
        const entity = scanEntity(text, i);
        if (entity !== null) {
            put(output, slice(text, start, i));
            put(output, entityText(text, i, entity));
            start = entity;
            i = entity;
            continue;
        }
        i += 1;
    }
    put(output, slice(text, start, length(text)));
    return finish(output);
}

function after(text: string, part: string, start: uint32): uint32 | null {
    const found = find(text, part, start);
    if (found === null) return null;
    return found + length(part);
}

function scanAttribute(text: string, start: uint32): uint32 | null {
    const first = codeAt(text, start);
    if (!isLetter(first) && first !== 95 && first !== 58) return null;
    let i = start + 1;
    while (isLetter(codeAt(text, i)) || isDigit(codeAt(text, i)) || codeAt(text, i) === 95 || codeAt(text, i) === 58
        || codeAt(text, i) === 45 || codeAt(text, i) === 46) i += 1;
    const equals = skipWhite(text, i);
    if (codeAt(text, equals) !== 61) return i;
    i = skipWhite(text, equals + 1);
    const quote = codeAt(text, i);
    if (quote === 34) return after(text, "\"", i + 1);
    if (quote === 39) return after(text, "'", i + 1);
    const value = i;
    while (i < length(text)) {
        const code = codeAt(text, i);
        if (isWhite(code) || code === 34 || code === 39 || code === 61 || code === 60 || code === 62 || code === 96) break;
        i += 1;
    }
    if (i === value) return null;
    return i;
}

export function scanElement(text: string, start: uint32): uint32 | null {
    const closing = codeAt(text, start + 1) === 47;
    let i = closing ? start + 2 : start + 1;
    if (!isLetter(codeAt(text, i))) return null;
    while (isLetter(codeAt(text, i)) || isDigit(codeAt(text, i)) || codeAt(text, i) === 45) i += 1;
    while (true) {
        const next = skipWhite(text, i);
        const code = codeAt(text, next);
        if (code === 62) return next + 1;
        if (closing) return null;
        if (code === 47) {
            if (codeAt(text, next + 1) === 62) return next + 2;
            return null;
        }
        if (next === i) return null;
        const attribute = scanAttribute(text, next);
        if (attribute === null) return null;
        i = attribute;
    }
}

export function scanTag(text: string, start: uint32): uint32 | null {
    const next = codeAt(text, start + 1);
    if (next === 63) return after(text, "?>", start + 2);
    if (next !== 33) return scanElement(text, start);
    if (startsAt(text, "<!-->", start)) return start + 5;
    if (startsAt(text, "<!--->", start)) return start + 6;
    if (startsAt(text, "<!--", start)) return after(text, "-->", start + 4);
    if (startsAt(text, "<![CDATA[", start)) return after(text, "]]>", start + 9);
    if (isLetter(codeAt(text, start + 2))) return after(text, ">", start + 2);
    return null;
}

export function lineEnd(text: string, start: uint32): uint32 | null {
    let i = start;
    while (isBlank(codeAt(text, i))) i += 1;
    if (i === length(text)) return i;
    if (codeAt(text, i) === 10) return i + 1;
    return null;
}
