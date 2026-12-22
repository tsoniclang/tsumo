import { isWhite, skipWhite, trimEnd } from "./characters.js";
import { type Builder, builder, codeAt, find, finish, length, put, slice, startsAt } from "./native/text.js";

// HTML without its elements. The end of a paragraph becomes a new line, and
// a run of space becomes its first character.
export function plainText(text: string): string {
    if (find(text, "<", 0) === null && find(text, ">", 0) === null) return text;
    let output = builder();
    let space = false;
    let i: uint32 = 0;
    while (i < length(text)) {
        const code = codeAt(text, i);
        const line = startsAt(text, "</p>", i) || startsAt(text, "<br>", i) || startsAt(text, "<br />", i);
        if (code === 60) {
            const close = find(text, ">", i);
            if (close === null) break;
            i = close + 1;
        } else i += 1;
        const white = line || isWhite(code);
        if (white && !space) put(output, line ? "\n" : " ");
        if (!white && code !== 60 && code !== 62) put(output, slice(text, i - 1, i));
        if (white || code !== 60) space = white;
    }
    return finish(output);
}

// HTML without its links. Their text stays.
export function withoutLinks(html: string): string {
    if (find(html, "<a ", 0) === null) return html;
    let output = builder();
    let start: uint32 = 0;
    while (true) {
        const open = find(html, "<a ", start);
        const close = find(html, "</a>", start);
        const next = open === null ? close : close === null || open < close ? open : close;
        if (next === null) break;
        put(output, slice(html, start, next));
        start = (find(html, ">", next) ?? length(html) - 1) + 1;
    }
    put(output, slice(html, start, length(html)));
    return finish(output);
}

export function countWords(text: string): uint32 {
    let words: uint32 = 0;
    let i = skipWhite(text, 0);
    while (i < length(text)) {
        words += 1;
        while (i < length(text) && !isWhite(codeAt(text, i))) i += 1;
        i = skipWhite(text, i);
    }
    return words;
}

export function trimmed(text: string): string {
    const start = skipWhite(text, 0);
    return start === length(text) ? "" : slice(text, start, trimEnd(text, start));
}

// The first paragraphs of an HTML text that together have enough words.
export function firstParagraphs(html: string, enough: uint32): string {
    let words: uint32 = 0;
    let position: uint32 = 0;
    let end: uint32 = 0;
    while (words < enough) {
        const open = find(html, "<p", position);
        if (open === null) break;
        const close = find(html, "</p>", open);
        if (close === null) break;
        words += countWords(plainText(slice(html, open, close)));
        end = close + 4;
        position = end;
    }
    return trimmed(end === 0 || words < enough ? html : slice(html, 0, end));
}
