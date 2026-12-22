import { isBlank, isDigit, runLength, skipBlank, trimEnd } from "../characters.js";
import { codeAt, find, length, slice } from "../native/text.js";

// The sign before an item of a list.
export class Marker implements ImplicitlyCopyable {
    readonly code: uint32;
    readonly length: uint32;
    readonly start: uint32;
    readonly ordered: boolean;
    constructor(code: uint32, length: uint32, start: uint32, ordered: boolean) {
        this.code = code;
        this.length = length;
        this.start = start;
        this.ordered = ordered;
    }
}

export function isRule(line: string, start: uint32): boolean {
    const code = codeAt(line, start);
    if (code !== 42 && code !== 45 && code !== 95) return false;
    let marks: uint32 = 0;
    for (let i = start; i < length(line); i += 1) {
        if (codeAt(line, i) === code) marks += 1;
        else if (!isBlank(codeAt(line, i))) return false;
    }
    return marks >= 3;
}

export function setextLevel(line: string, start: uint32): uint32 {
    const code = codeAt(line, start);
    if (code !== 61 && code !== 45) return 0;
    if (skipBlank(line, start + runLength(line, start)) !== length(line)) return 0;
    return code === 61 ? 1 : 2;
}

export function fenceLength(line: string, start: uint32): uint32 {
    const code = codeAt(line, start);
    if (code !== 96 && code !== 126) return 0;
    const run = runLength(line, start);
    if (run < 3 || (code === 96 && find(line, "`", start + run) !== null)) return 0;
    return run;
}

export function listMarker(line: string, start: uint32): Marker | null {
    const code = codeAt(line, start);
    if (code === 42 || code === 43 || code === 45) return new Marker(code, 1, 0, false);
    let i = start;
    let number: uint32 = 0;
    while (isDigit(codeAt(line, i)) && i - start < 9) {
        number = number * 10 + codeAt(line, i) - 48;
        i += 1;
    }
    const end = codeAt(line, i);
    if (i === start || (end !== 46 && end !== 41)) return null;
    return new Marker(end, i + 1 - start, number, true);
}

export function headingText(line: string, start: uint32): string {
    const from = skipBlank(line, start);
    const end = trimEnd(line, from);
    let stop = end;
    while (stop > from && codeAt(line, stop - 1) === 35) stop -= 1;
    if (stop === from) return "";
    if (stop === end || !isBlank(codeAt(line, stop - 1))) return slice(line, from, end);
    return slice(line, from, trimEnd(slice(line, 0, stop), from));
}

export function lastLine(text: string): uint32 {
    let i = length(text) - 1;
    while (i > 0 && codeAt(text, i - 1) !== 10) i -= 1;
    return i;
}
