// Each scan function returns the end of the construct at start, or null.
import { isBlank, isDigit, isLetter, isMark, isWhite, skipWhite } from "../../text/characters";
import { namedEntity } from "./entities";

function forward(at: Position, count: uint32): Position | null {
    let pos = at;
    for (let i: uint32 = 0; i < count; i += 1) {
        const next = pos.next();
        if (next === null) return null;
        pos = next;
    }
    return pos;
}

function isEscape(at: Position): boolean {
    const code = at.code;
    if (code === null || code !== "\\".code) return false;
    const next = at.next();
    if (next === null) return false;
    const nextCode = next.code;
    return nextCode !== null && isMark(nextCode);
}

function after(text: string, part: string, start: Position): Position | null {
    const found = text.find(part, start);
    if (found === null) return null;
    return found.after(part);
}

function scalar(code: uint32): string {
    if (code === 0) return "\uFFFD";
    return string.fromCode(code) ?? "\uFFFD";
}

export function scanLabel(start: Position): Position | null {
    const first = start.code;
    if (first === null || first !== "[".code) return null;
    let content = false;
    let at = start.next();
    if (at === null) return null;
    let offset: uint32 = 1;
    while (offset <= 1000) {
        const code = at.code;
        if (code === null) break;
        if (code === "[".code) return null;
        if (code === "]".code) {
            if (content) return at.next();
            return null;
        }
        if (!isWhite(code)) content = true;
        if (isEscape(at)) {
            const moved = forward(at, 2);
            if (moved === null) break;
            at = moved;
            offset += 2;
            continue;
        }
        const moved = at.next();
        if (moved === null) break;
        at = moved;
        offset += 1;
    }
    return null;
}

function scanAngleDestination(start: Position): Position | null {
    let at = start.next();
    if (at === null) return null;
    while (true) {
        const code = at.code;
        if (code === null) return null;
        if (code === ">".code) return at.next();
        if (code === "<".code || code === 10) return null;
        if (isEscape(at)) {
            const moved = forward(at, 2);
            if (moved === null) return null;
            at = moved;
        } else {
            const moved = at.next();
            if (moved === null) return null;
            at = moved;
        }
    }
}

export function scanDestination(start: Position): Position | null {
    const first = start.code;
    if (first !== null && first === "<".code) return scanAngleDestination(start);
    let depth: uint32 = 0;
    let at = start;
    while (true) {
        const code = at.code;
        if (code === null) break;
        if (code <= " ".code || code === 127) break;
        if (isEscape(at)) {
            const moved = forward(at, 2);
            if (moved === null) return null;
            at = moved;
            continue;
        }
        if (code === "(".code) depth += 1;
        if (depth > 32) return null;
        if (code === ")".code) {
            if (depth === 0) break;
            depth -= 1;
        }
        const moved = at.next();
        if (moved === null) break;
        at = moved;
    }
    if (depth !== 0) return null;
    return at;
}

export function destination(text: string, start: Position, end: Position): string {
    const first = start.code;
    if (first !== null && first === "<".code) {
        const from = start.next();
        if (from === null) return "";
        const to = end.previous();
        if (to === null) return "";
        return unescape(text.slice(from, to));
    }
    return unescape(text.slice(start, end));
}

export function scanTitle(start: Position): Position | null {
    const open = start.code;
    if (open === null || (open !== '"'.code && open !== "'".code && open !== "(".code)) return null;
    const close: uint32 = open === "(".code ? ")".code : open;
    let at = start.next();
    if (at === null) return null;
    while (true) {
        const code = at.code;
        if (code === null) return null;
        if (code === close) return at.next();
        if (code === "(".code && open === "(".code) return null;
        if (isEscape(at)) {
            const moved = forward(at, 2);
            if (moved === null) return null;
            at = moved;
        } else {
            const moved = at.next();
            if (moved === null) return null;
            at = moved;
        }
    }
}

function digitValue(code: uint32, hex: boolean): uint32 | null {
    if (isDigit(code)) return code - "0".code;
    if (!hex) return null;
    if (code >= "A".code && code <= "F".code) return code - 55;
    if (code >= "a".code && code <= "f".code) return code - 87;
    return null;
}

function numericEnd(start: Position): Position | null {
    const markPos = forward(start, 2);
    if (markPos === null) return null;
    const mark = markPos.code;
    const hex = mark !== null && (mark === "x".code || mark === "X".code);
    let first = markPos;
    if (hex) {
        const afterMark = forward(start, 3);
        if (afterMark === null) return null;
        first = afterMark;
    }
    const limit: uint32 = hex ? 6 : 7;
    let at = first;
    let count: uint32 = 0;
    while (true) {
        const code = at.code;
        if (code === null) break;
        if (digitValue(code, hex) === null) break;
        const moved = at.next();
        if (moved === null) break;
        at = moved;
        count += 1;
    }
    if (count === 0 || count > limit) return null;
    const code = at.code;
    if (code === null || code !== ";".code) return null;
    return at.next();
}

export function scanEntity(text: string, start: Position): Position | null {
    const first = start.code;
    if (first === null || first !== "&".code) return null;
    const next = start.next();
    if (next === null) return null;
    const nextCode = next.code;
    if (nextCode !== null && nextCode === "#".code) return numericEnd(start);
    let at = next;
    while (true) {
        const code = at.code;
        if (code === null) break;
        if (!isLetter(code) && !isDigit(code)) break;
        const moved = at.next();
        if (moved === null) break;
        at = moved;
    }
    if (at === next) return null;
    const code = at.code;
    if (code === null || code !== ";".code) return null;
    if (namedEntity(text.slice(next, at)) === null) return null;
    return at.next();
}

export function entityText(text: string, start: Position, end: Position): string {
    const body = start.next();
    if (body === null) return "";
    const last = end.previous();
    if (last === null) return "";
    const bodyCode = body.code;
    if (bodyCode === null || bodyCode !== "#".code) return namedEntity(text.slice(body, last)) ?? "";
    const markPos = forward(start, 2);
    if (markPos === null) return "";
    const mark = markPos.code;
    const hex = mark !== null && (mark === "x".code || mark === "X".code);
    let first = markPos;
    if (hex) {
        const afterMark = forward(start, 3);
        if (afterMark === null) return "";
        first = afterMark;
    }
    const base: uint32 = hex ? 16 : 10;
    let value: uint32 = 0;
    let at = first;
    while (at < last) {
        const code = at.code;
        if (code === null) break;
        const digit: uint32 = digitValue(code, hex) ?? 0;
        value = value * base + digit;
        const moved = at.next();
        if (moved === null) break;
        at = moved;
    }
    return scalar(value);
}

export function unescape(text: string): string {
    let parts: string[] = [];
    let start = text.start;
    let at = text.start;
    while (true) {
        const code = at.code;
        if (code === null) break;
        if (isEscape(at)) {
            parts.add(text.slice(start, at));
            const escaped = at.next();
            if (escaped === null) break;
            const moved = forward(at, 2);
            if (moved === null) break;
            start = escaped;
            at = moved;
            continue;
        }
        const entity = scanEntity(text, at);
        if (entity !== null) {
            parts.add(text.slice(start, at));
            parts.add(entityText(text, at, entity));
            start = entity;
            at = entity;
            continue;
        }
        const moved = at.next();
        if (moved === null) break;
        at = moved;
    }
    parts.add(text.slice(start, text.end));
    return parts.join("");
}

function quotedValue(text: string, quote: string, at: Position): Position | null {
    const inside = at.next();
    if (inside === null) return null;
    return after(text, quote, inside);
}

function scanAttribute(text: string, start: Position): Position | null {
    const first = start.code;
    if (first === null || (!isLetter(first) && first !== "_".code && first !== ":".code)) return null;
    let at = start.next();
    if (at === null) return null;
    while (true) {
        const code = at.code;
        if (code === null) break;
        if (!isLetter(code) && !isDigit(code) && code !== "_".code && code !== ":".code
            && code !== "-".code && code !== ".".code) break;
        const moved = at.next();
        if (moved === null) break;
        at = moved;
    }
    const equals = skipWhite(at);
    const equalsCode = equals.code;
    if (equalsCode === null || equalsCode !== "=".code) return at;
    const afterEquals = equals.next();
    if (afterEquals === null) return null;
    const valueStart = skipWhite(afterEquals);
    const quote = valueStart.code;
    if (quote !== null && quote === '"'.code) return quotedValue(text, '"', valueStart);
    if (quote !== null && quote === "'".code) return quotedValue(text, "'", valueStart);
    const value = valueStart;
    at = valueStart;
    while (true) {
        const code = at.code;
        if (code === null) break;
        if (isWhite(code) || code === '"'.code || code === "'".code || code === "=".code
            || code === "<".code || code === ">".code || code === "`".code) break;
        const moved = at.next();
        if (moved === null) break;
        at = moved;
    }
    if (at === value) return null;
    return at;
}

function slashEnd(next: Position): Position | null {
    const afterSlash = next.next();
    if (afterSlash === null) return null;
    const code = afterSlash.code;
    if (code !== null && code === ">".code) return afterSlash.next();
    return null;
}

export function scanElement(text: string, start: Position): Position | null {
    const afterStart = start.next();
    if (afterStart === null) return null;
    const afterCode = afterStart.code;
    const closing = afterCode !== null && afterCode === "/".code;
    let at = afterStart;
    if (closing) {
        const afterSlash = forward(start, 2);
        if (afterSlash === null) return null;
        at = afterSlash;
    }
    const first = at.code;
    if (first === null || !isLetter(first)) return null;
    while (true) {
        const code = at.code;
        if (code === null) break;
        if (!isLetter(code) && !isDigit(code) && code !== "-".code) break;
        const moved = at.next();
        if (moved === null) break;
        at = moved;
    }
    while (true) {
        const next = skipWhite(at);
        const code = next.code;
        if (code !== null && code === ">".code) return next.next();
        if (closing) return null;
        if (code !== null && code === "/".code) return slashEnd(next);
        if (next === at) return null;
        const attribute = scanAttribute(text, next);
        if (attribute === null) return null;
        at = attribute;
    }
}

export function scanTag(text: string, start: Position): Position | null {
    const afterStart = start.next();
    if (afterStart === null) return null;
    const next = afterStart.code;
    if (next !== null && next === "?".code) {
        const from = forward(start, 2);
        if (from === null) return null;
        return after(text, "?>", from);
    }
    if (next === null) return scanElement(text, start);
    if (next !== "!".code) return scanElement(text, start);
    const comment = start.after("<!-->");
    if (comment !== null) return comment;
    const comment2 = start.after("<!--->");
    if (comment2 !== null) return comment2;
    const openComment = start.after("<!--");
    if (openComment !== null) return after(text, "-->", openComment);
    const openCdata = start.after("<![CDATA[");
    if (openCdata !== null) return after(text, "]]>", openCdata);
    const from = forward(start, 2);
    if (from === null) return null;
    const code = from.code;
    if (code !== null && isLetter(code)) return after(text, ">", from);
    return null;
}

export function lineEnd(start: Position): Position | null {
    let at = start;
    while (true) {
        const code = at.code;
        if (code === null) break;
        if (!isBlank(code)) break;
        const moved = at.next();
        if (moved === null) break;
        at = moved;
    }
    const code = at.code;
    if (code === null) return at;
    if (code === 10) return at.next();
    return null;
}
