// Character kinds and walking over white space and runs.

const spacePattern = /\s/;
const punctuationPattern = /[\p{P}\p{S}]/;

export function isBlank(code: uint32): boolean {
    return code === 32 || code === 9;
}

export function isWhite(code: uint32): boolean {
    return code === 32 || (code >= 9 && code <= 13);
}

export function isDigit(code: uint32): boolean {
    return code >= 48 && code <= 57;
}

export function isLetter(code: uint32): boolean {
    return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

export function isMark(code: uint32): boolean {
    return (code >= 33 && code <= 47) || (code >= 58 && code <= 64)
        || (code >= 91 && code <= 96) || (code >= 123 && code <= 126);
}

export function isSpace(code: uint32): boolean {
    const text = string.fromCode(code);
    return text !== null && spacePattern.test(text);
}

export function isPunctuation(code: uint32): boolean {
    if (isMark(code)) return true;
    const text = string.fromCode(code);
    return text !== null && punctuationPattern.test(text);
}

function skip(from: Position, white: boolean): Position {
    let at = from;
    while (true) {
        const code = at.code;
        if (code === null) return at;
        const stop = white ? isWhite(code) : isBlank(code);
        if (!stop) return at;
        const next = at.next();
        if (next === null) return at;
        at = next;
    }
}

export function skipBlank(from: Position): Position {
    return skip(from, false);
}

export function skipWhite(from: Position): Position {
    return skip(from, true);
}

export function trimEnd(text: string, start: Position): Position {
    let end = text.end;
    while (start < end) {
        const before = end.previous();
        if (before === null) break;
        const code = before.code;
        if (code === null || !isWhite(code)) break;
        end = before;
    }
    return end;
}

export function behindRun(from: Position): Position {
    const code = from.code;
    if (code === null) return from;
    let at = from;
    while (true) {
        const next = at.next();
        if (next === null) return at;
        const nextCode = next.code;
        if (nextCode === null) return next;
        if (nextCode !== code) return next;
        at = next;
    }
}

export function runLength(from: Position): uint32 {
    const stop = behindRun(from);
    let at = from;
    let count: uint32 = 0;
    while (at < stop) {
        const next = at.next();
        if (next === null) return count;
        at = next;
        count += 1;
    }
    return count;
}

export function characters(text: string): uint32 {
    return text.characterCount;
}

// The position of a character counted from the start.
export function offsetOf(text: string, character: uint32): Position {
    let at = text.start;
    for (let i: uint32 = 0; i < character && at < text.end; i += 1) {
        const next = at.next();
        if (next === null) return at;
        at = next;
    }
    return at;
}
