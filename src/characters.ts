import { codeAt, length } from "./native/text.js";

export function isBlank(code: uint32): boolean { return code === 32 || code === 9; }
export function isWhite(code: uint32): boolean { return code === 32 || (code >= 9 && code <= 13); }
export function isDigit(code: uint32): boolean { return code >= 48 && code <= 57; }
export function isLetter(code: uint32): boolean { return (code >= 65 && code <= 90) || (code >= 97 && code <= 122); }
export function isMark(code: uint32): boolean {
    return (code >= 33 && code <= 47) || (code >= 58 && code <= 64) || (code >= 91 && code <= 96) || (code >= 123 && code <= 126);
}

export function skipBlank(text: string, start: uint32): uint32 {
    let i = start;
    while (isBlank(codeAt(text, i))) i += 1;
    return i;
}

export function skipWhite(text: string, start: uint32): uint32 {
    let i = start;
    while (isWhite(codeAt(text, i))) i += 1;
    return i;
}

export function trimEnd(text: string, start: uint32): uint32 {
    let end = length(text);
    while (end > start && isWhite(codeAt(text, end - 1))) end -= 1;
    return end;
}

export function runLength(text: string, start: uint32): uint32 {
    const code = codeAt(text, start);
    let end = start;
    while (end < length(text) && codeAt(text, end) === code) end += 1;
    return end - start;
}
