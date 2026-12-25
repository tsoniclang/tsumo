// The starts of Markdown blocks: rules, headings, fences and list markers.
import { behindRun, isBlank, isDigit, runLength, skipBlank, trimEnd } from "../text/characters";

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

export function isRule(line: string, start: Position): boolean {
    const code = start.code;
    if (code === null || (code !== "*".code && code !== "-".code && code !== "_".code)) return false;
    let marks: uint32 = 0;
    let at = start;
    while (at < line.end) {
        const current = at.code;
        if (current === null) break;
        if (current === code) {
            marks += 1;
        } else if (!isBlank(current)) {
            return false;
        }
        const next = at.next();
        if (next === null) break;
        at = next;
    }
    return marks >= 3;
}

export function setextLevel(line: string, start: Position): uint32 {
    const code = start.code;
    if (code === null || (code !== "=".code && code !== "-".code)) return 0;
    if (skipBlank(behindRun(start)) !== line.end) return 0;
    return code === "=".code ? 1 : 2;
}

export function fenceLength(line: string, start: Position): uint32 {
    const code = start.code;
    if (code === null || (code !== "`".code && code !== "~".code)) return 0;
    const run = runLength(start);
    if (run < 3) return 0;
    if (code === "`".code && line.find("`", behindRun(start)) !== null) return 0;
    return run;
}

export function listMarker(start: Position): Marker | null {
    const first = start.code;
    if (first !== null && (first === "*".code || first === "+".code || first === "-".code)) {
        return new Marker(first, 1, 0, false);
    }
    let at = start;
    let number: uint32 = 0;
    let digits: uint32 = 0;
    while (digits < 9) {
        const code = at.code;
        if (code === null || !isDigit(code)) break;
        number = number * 10 + (code - "0".code);
        digits += 1;
        const next = at.next();
        if (next === null) break;
        at = next;
    }
    if (digits === 0) return null;
    const end = at.code;
    if (end === null || (end !== ".".code && end !== ")".code)) return null;
    return new Marker(end, digits + 1, number, true);
}

export function headingText(line: string, start: Position): string {
    const from = skipBlank(start);
    const end = trimEnd(line, from);
    let stop = end;
    while (from < stop) {
        const before = stop.previous();
        if (before === null) break;
        const code = before.code;
        if (code === null || code !== "#".code) break;
        stop = before;
    }
    if (stop === from) return "";
    if (stop === end) return line.slice(from, end);
    const before = stop.previous();
    if (before === null) return line.slice(from, end);
    const code = before.code;
    if (code === null || !isBlank(code)) return line.slice(from, end);
    const prefix = line.slice(from, stop);
    return prefix.slice(prefix.start, trimEnd(prefix, prefix.start));
}

export function lastLine(text: string): Position {
    let at = text.end.previous();
    if (at === null) return text.start;
    while (text.start < at) {
        const before = at.previous();
        if (before === null) break;
        const code = before.code;
        if (code === null || code === "\n".code) break;
        at = before;
    }
    return at;
}
