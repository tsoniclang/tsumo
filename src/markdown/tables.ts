// Rows and delimiters of Markdown tables.
import { isBlank, skipBlank, trimEnd } from "../text/characters";

const pipeCode = "|".code;
const backslashCode = "\\".code;
const colonCode = ":".code;
const dashCode = "-".code;

function trimmed(text: string): string {
    const start = skipBlank(text.start);
    return text.slice(start, trimEnd(text, start));
}

// An escaped pipe loses its backslash here, also inside a code span.
export function cells(row: string): string[] {
    let result: string[] = [];
    let at = skipBlank(row.start);
    const end = trimEnd(row, at);
    const first = at.code;
    if (first !== null && first === pipeCode) {
        const next = at.next();
        if (next !== null) at = next;
    }
    let start = at;
    let parts: string[] = [];
    while (at < end) {
        const code = at.code;
        const next = at.next();
        if (code === null || next === null) break;
        const nextCode = next.code;
        if (code === backslashCode && nextCode !== null && nextCode === pipeCode) {
            parts.add(row.slice(start, at));
            start = next;
            const after = next.next();
            if (after === null) break;
            at = after;
        } else if (code === pipeCode) {
            parts.add(row.slice(start, at));
            result.add(trimmed(parts.join("")));
            parts.clear();
            at = next;
            start = at;
        } else {
            at = next;
        }
    }
    if (start < end) {
        parts.add(row.slice(start, end));
        result.add(trimmed(parts.join("")));
    }
    return move(result);
}

export function cellCount(row: string): uint32 {
    return cells(row).count;
}

export function isDelimiterRow(line: string, start: Position): boolean {
    let dashes = false;
    let pipes = false;
    let at = start;
    while (at < line.end) {
        const code = at.code;
        const next = at.next();
        if (code === null || next === null) break;
        if (code === pipeCode || code === colonCode) pipes = true;
        if (code === dashCode) dashes = true;
        else if (code === colonCode) {
            const edge = next.code;
            if (edge === null || edge !== dashCode) {
                const previous = at.previous();
                if (at === start || previous === null) return false;
                const before = previous.code;
                if (before === null || before !== dashCode) return false;
            }
        } else if (code !== pipeCode && !isBlank(code)) return false;
        at = next;
    }
    return dashes && pipes;
}

export function alignment(cell: string): string {
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    return left && right ? "center" : left ? "left" : right ? "right" : "";
}
