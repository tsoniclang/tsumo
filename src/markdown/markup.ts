import { isDigit, isLetter, isWhite, skipBlank } from "../characters.js";
import { builder, codeAt, find, finish, length, lower, put, slice, startsAt } from "../native/text.js";
import { scanElement } from "./scan.js";

// Blocks of raw HTML have one of seven forms, numbered as in CommonMark.
const htmlNames: string = " address article aside base basefont blockquote body caption center col colgroup dd details dialog dir div dl dt fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 head header hr html iframe legend li link main menu menuitem nav noframes ol optgroup option p param search section summary table tbody td tfoot th thead title tr track ul ";

function htmlName(line: string, start: uint32): string {
    let end = start;
    while (isLetter(codeAt(line, end)) || isDigit(codeAt(line, end))) end += 1;
    return lower(slice(line, start, end));
}

function named(names: string, name: string): boolean {
    let part = builder();
    put(part, " ");
    put(part, name);
    put(part, " ");
    return name !== "" && find(names, finish(part), 0) !== null;
}

export function htmlKind(line: string, start: uint32, interrupts: boolean): uint32 {
    if (codeAt(line, start) !== 60) return 0;
    if (startsAt(line, "<!--", start)) return 2;
    if (startsAt(line, "<?", start)) return 3;
    if (startsAt(line, "<![CDATA[", start)) return 5;
    if (startsAt(line, "<!", start) && isLetter(codeAt(line, start + 2))) return 4;
    const closing = codeAt(line, start + 1) === 47;
    const nameStart = closing ? start + 2 : start + 1;
    const name = htmlName(line, nameStart);
    const next = nameStart + length(name);
    const code = codeAt(line, next);
    const ends = next === length(line) || isWhite(code) || code === 62;
    if (!closing && ends && named(" script pre style textarea ", name)) return 1;
    if ((ends || startsAt(line, "/>", next)) && named(htmlNames, name)) return 6;
    if (interrupts) return 0;
    const end = scanElement(line, start);
    if (end === null) return 0;
    return skipBlank(line, end) === length(line) ? 7 : 0;
}

export function htmlEnds(kind: uint32, line: string): boolean {
    if (kind === 1) {
        const text = lower(line);
        return find(text, "</script>", 0) !== null || find(text, "</pre>", 0) !== null
            || find(text, "</style>", 0) !== null || find(text, "</textarea>", 0) !== null;
    }
    if (kind === 2) return find(line, "-->", 0) !== null;
    if (kind === 3) return find(line, "?>", 0) !== null;
    if (kind === 4) return find(line, ">", 0) !== null;
    return kind === 5 && find(line, "]]>", 0) !== null;
}
