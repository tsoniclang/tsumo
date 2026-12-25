// Positions where bare addresses and entities start and end in Markdown text.
import { isDigit, isLetter, isWhite } from "../text/characters";
import { encodeUrl } from "../text/encoding";

const trailingMarks = "?!.,:;*_~'\"";

function entityStart(host: Position, end: Position): Position {
    const last = end.previous();
    if (last === null) return end;
    let i = last;
    while (host < i) {
        const before = i.previous();
        if (before === null) break;
        const code = before.code;
        if (code === null || (!isLetter(code) && !isDigit(code))) break;
        i = before;
    }
    if (host < i && i < last) {
        const ampersand = i.previous();
        if (ampersand !== null) {
            const code = ampersand.code;
            if (code !== null && code === "&".code) return ampersand;
        }
    }
    return last;
}

function hasOpenParenthesis(start: Position, end: Position): boolean {
    let open: uint32 = 0;
    let close: uint32 = 0;
    let at = start;
    while (at < end) {
        const code = at.code;
        if (code !== null) {
            if (code === "(".code) open += 1;
            else if (code === ")".code) close += 1;
        }
        const next = at.next();
        if (next === null) break;
        at = next;
    }
    return close <= open;
}

function trimmedEnd(host: Position, end: Position, start: Position): Position | null {
    let at = end;
    while (host < at) {
        const last = at.previous();
        if (last === null) break;
        const code = last.code;
        if (code === null) return null;
        if (code === ")".code) {
            if (hasOpenParenthesis(start, at)) return at;
        } else {
            const ch = string.fromCode(code);
            if (ch === null || !trailingMarks.contains(ch)) return at;
        }
        at = code === ";".code ? entityStart(host, at) : last;
    }
    return null;
}

function nextIsLetter(at: Position): boolean {
    const next = at.next();
    if (next === null) return false;
    const code = next.code;
    return code !== null && isLetter(code);
}

// The end of an address in running text, or null if none starts here.
function bareEnd(start: Position): Position | null {
    const host = start.after("https://") ?? start.after("http://")
        ?? start.after("ftp://") ?? start.after("www.");
    if (host === null) return null;
    let end = host;
    let dot = false;
    let path = false;
    while (true) {
        const code = end.code;
        if (code === null || isWhite(code) || code === "<".code) break;
        if (code === "/".code || code === "?".code || code === "#".code) path = true;
        if (!path && code === ".".code && nextIsLetter(end)) dot = true;
        const next = end.next();
        if (next === null) break;
        end = next;
    }
    if (!dot) return null;
    return trimmedEnd(host, end, start);
}

// An address in running text that becomes a link without any marks.
export class BareLink {
    readonly address: string;
    readonly end: Position;
    constructor(address: string, end: Position) { this.address = address; this.end = end; }
}

function isMailCode(code: uint32): boolean {
    return isLetter(code) || isDigit(code) || code === "-".code || code === ".".code
        || code === "+".code || code === "_".code;
}

function mailEnd(text: string, start: Position): Position | null {
    let i = start;
    while (true) {
        const code = i.code;
        if (code === null || !isMailCode(code)) break;
        const next = i.next();
        if (next === null) break;
        i = next;
    }
    const atCode = i.code;
    if (i === start || atCode === null || atCode !== "@".code) return null;
    const host = i.next();
    if (host === null) return null;
    let end = host;
    while (true) {
        const code = end.code;
        if (code === null || (!isLetter(code) && !isDigit(code)
            && code !== "-".code && code !== ".".code)) break;
        const next = end.next();
        if (next === null) break;
        end = next;
    }
    while (host < end) {
        const prev = end.previous();
        if (prev === null) break;
        const code = prev.code;
        if (code === null || isLetter(code) || isDigit(code)) break;
        end = prev;
    }
    const dot = text.find(".", host);
    if (end === host || dot === null || !(dot < end)) return null;
    return end;
}

// An address can start after space and after some marks.
function canStart(text: string, start: Position): boolean {
    if (start === text.start) return true;
    const before = start.previous();
    if (before === null) return false;
    const code = before.code;
    if (code === null) return false;
    if (isWhite(code)) return true;
    const ch = string.fromCode(code);
    return ch !== null && "*_~(".contains(ch);
}

export function bareLink(text: string, start: Position): BareLink | null {
    const code = start.code;
    if (code === null) return null;
    if ((!isLetter(code) && !isDigit(code)) || !canStart(text, start)) return null;
    if (code === "h".code || code === "w".code || code === "f".code) {
        const end = bareEnd(start);
        if (end !== null) {
            const shown = text.slice(start, end);
            const address = code === "w".code ? "https://" + shown : shown;
            return new BareLink(encodeUrl(address), end);
        }
    }
    const end = mailEnd(text, start);
    return end === null ? null : new BareLink("mailto:" + text.slice(start, end), end);
}
