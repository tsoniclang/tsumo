import { isBlank, skipBlank, trimEnd } from "../characters.js";
import { append, count, createList, type List } from "../native/list.js";
import { builder, codeAt, finish, length, put, slice } from "../native/text.js";

// Splits one row at the pipes which are not escaped. An escaped pipe loses
// its backslash here, also inside a code span.
export function cells(row: string): List<string> {
    let result = createList<string>();
    let i = skipBlank(row, 0);
    const end = trimEnd(row, i);
    if (codeAt(row, i) === 124) i += 1;
    let start = i;
    let cell = builder();
    while (i < end) {
        const code = codeAt(row, i);
        if (code === 92 && codeAt(row, i + 1) === 124) {
            put(cell, slice(row, start, i));
            start = i + 1;
            i += 2;
        } else if (code === 124) {
            put(cell, slice(row, start, i));
            append(result, trimmed(finish(cell)));
            cell = builder();
            i += 1;
            start = i;
        } else i += 1;
    }
    if (start < end) {
        put(cell, slice(row, start, end));
        append(result, trimmed(finish(cell)));
    }
    return move(result);
}

function trimmed(text: string): string {
    const start = skipBlank(text, 0);
    return slice(text, start, trimEnd(text, start));
}

export function cellCount(row: string): uint32 { return count(cells(row)); }

export function isDelimiterRow(line: string, start: uint32): boolean {
    let dashes = false;
    let pipes = false;
    let i = start;
    while (i < length(line)) {
        const code = codeAt(line, i);
        if (code === 124 || code === 58) pipes = true;
        if (code === 45) dashes = true;
        else if (code === 58) {
            const edge = codeAt(line, i + 1);
            if (edge !== 45 && (i === start || codeAt(line, i - 1) !== 45)) return false;
        } else if (code !== 124 && !isBlank(code)) return false;
        i += 1;
    }
    return dashes && pipes;
}

// The side that a cell of the second row names, or nothing.
export function alignment(cell: string): string {
    const left = codeAt(cell, 0) === 58;
    const right = codeAt(cell, length(cell) - 1) === 58;
    return left && right ? "center" : left ? "left" : right ? "right" : "";
}
