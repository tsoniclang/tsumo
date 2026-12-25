// HTML as plain text, without links, word counts and first paragraphs.
import { isWhite, skipWhite, trimEnd } from "./characters";

export function plainText(text: string): string {
    if (text.find("<") === null && text.find(">") === null) return text;
    let parts: string[] = [];
    let space = false;
    let at = text.start;
    while (at < text.end) {
        const code = at.code;
        if (code === null) break;
        const current = at;
        const open = code === "<".code;
        let line = false;
        if (open) {
            line = at.after("</p>") !== null || at.after("<br>") !== null
                || at.after("<br />") !== null;
            const close = text.find(">", at);
            if (close === null) break;
            at = close.next() ?? text.end;
        } else {
            at = at.next() ?? text.end;
        }
        const white = line || isWhite(code);
        if (white && !space) parts.add(line ? "\n" : " ");
        if (!white && !open && code !== ">".code) parts.add(text.slice(current, at));
        if (white || !open) space = white;
    }
    return parts.join("");
}

export function withoutLinks(html: string): string {
    if (html.find("<a ") === null) return html;
    let parts: string[] = [];
    let start = html.start;
    while (true) {
        const open = html.find("<a ", start);
        const close = html.find("</a>", start);
        let next: Position | null = open;
        if (next === null) next = close;
        else if (close !== null && close < next) next = close;
        if (next === null) break;
        parts.add(html.slice(start, next));
        const gt = html.find(">", next);
        start = gt === null ? html.end : gt.next() ?? html.end;
    }
    parts.add(html.slice(start));
    return parts.join("");
}

export function countWords(text: string): uint32 {
    let words: uint32 = 0;
    let at = skipWhite(text.start);
    while (at < text.end) {
        words += 1;
        while (at < text.end) {
            const code = at.code;
            if (code === null || isWhite(code)) break;
            at = at.next() ?? text.end;
        }
        at = skipWhite(at);
    }
    return words;
}

export function trimmed(text: string): string {
    const start = skipWhite(text.start);
    return start === text.end ? "" : text.slice(start, trimEnd(text, start));
}

export function firstParagraphs(html: string, enough: uint32): string {
    let words: uint32 = 0;
    let position = html.start;
    let end: Position | null = null;
    while (words < enough) {
        const open = html.find("<p", position);
        if (open === null) break;
        const close = html.find("</p>", open);
        if (close === null) break;
        words += countWords(plainText(html.slice(open, close)));
        const after = close.after("</p>") ?? html.end;
        end = after;
        position = after;
    }
    if (end === null || words < enough) return trimmed(html);
    return trimmed(html.slice(html.start, end));
}
