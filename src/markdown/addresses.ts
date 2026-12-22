import { isDigit, isLetter, isWhite } from "../characters.js";
import { codeAt, concat, encodeUrl, find, length, slice, startsAt } from "../native/text.js";

// Where a named character such as `&amp;` in front of a position starts.
function entityStart(text: string, host: uint32, end: uint32): uint32 {
    let i = end - 1;
    while (i > host && (isLetter(codeAt(text, i - 1)) || isDigit(codeAt(text, i - 1)))) i -= 1;
    return i > host && i < end - 1 && codeAt(text, i - 1) === 38 ? i - 1 : end - 1;
}

// The end of an address in running text, or null if none starts here.
function bareEnd(text: string, start: uint32): uint32 | null {
    const host = startsAt(text, "https://", start) ? start + 8 : startsAt(text, "http://", start) ? start + 7
        : startsAt(text, "ftp://", start) ? start + 6 : startsAt(text, "www.", start) ? start + 4 : uint32(0);
    if (host === 0) return null;
    let end = host;
    let dot = false;
    let path = false;
    while (end < length(text) && !isWhite(codeAt(text, end)) && codeAt(text, end) !== 60) {
        const code = codeAt(text, end);
        if (code === 47 || code === 63 || code === 35) path = true;
        if (!path && code === 46 && isLetter(codeAt(text, end + 1))) dot = true;
        end += 1;
    }
    if (!dot) return null;
    while (end > host) {
        const code = codeAt(text, end - 1);
        if (code === 41) {
            let open: uint32 = 0;
            let close: uint32 = 0;
            for (let i = start; i < end; i += 1) {
                if (codeAt(text, i) === 40) open += 1;
                if (codeAt(text, i) === 41) close += 1;
            }
            if (close <= open) return end;
        } else if (find("?!.,:;*_~'\"", slice(text, end - 1, end), 0) === null) return end;
        end = code === 59 ? entityStart(text, host, end) : end - 1;
    }
    return null;
}

// An address in running text that becomes a link without any marks.
export class BareLink {
    readonly address: string;
    readonly end: uint32;
    constructor(address: string, end: uint32) { this.address = address; this.end = end; }
}

function isMailCode(code: uint32): boolean {
    return isLetter(code) || isDigit(code) || code === 45 || code === 46 || code === 43 || code === 95;
}

function mailEnd(text: string, start: uint32): uint32 | null {
    let i = start;
    while (isMailCode(codeAt(text, i))) i += 1;
    if (i === start || codeAt(text, i) !== 64) return null;
    const host = i + 1;
    let end = host;
    while (isLetter(codeAt(text, end)) || isDigit(codeAt(text, end)) || codeAt(text, end) === 45 || codeAt(text, end) === 46) end += 1;
    while (end > host && !isLetter(codeAt(text, end - 1)) && !isDigit(codeAt(text, end - 1))) end -= 1;
    const dot = find(text, ".", host);
    return end === host || dot === null || dot >= end ? null : end;
}

// An address can start after space and after some marks.
function canStart(text: string, start: uint32): boolean {
    return start === 0 || isWhite(codeAt(text, start - 1)) || find("*_~(", slice(text, start - 1, start), 0) !== null;
}

export function bareLink(text: string, start: uint32): BareLink | null {
    const code = codeAt(text, start);
    if (!isLetter(code) && !isDigit(code) || !canStart(text, start)) return null;
    if (code === 104 || code === 119 || code === 102) {
        const end = bareEnd(text, start);
        if (end !== null) {
            const shown = slice(text, start, end);
            return new BareLink(encodeUrl(code === 119 ? concat("https://", shown) : shown), end);
        }
    }
    const end = mailEnd(text, start);
    return end === null ? null : new BareLink(concat("mailto:", slice(text, start, end)), end);
}
