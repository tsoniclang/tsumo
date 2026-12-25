// Blocks of raw HTML have one of seven forms, numbered as in CommonMark.
import { isDigit, isLetter, isWhite, skipBlank } from "../text/characters";
import { scanElement } from "./html/scan";

const htmlNames: string =
    " address article aside base basefont blockquote body caption center col colgroup dd details dialog " +
    "dir div dl dt fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 head header hr " +
    "html iframe legend li link main menu menuitem nav noframes ol optgroup option p param search section " +
    "summary table tbody td tfoot th thead title tr track ul ";

function nameEnd(start: Position): Position {
    let at = start;
    while (true) {
        const code = at.code;
        if (code === null) return at;
        if (!isLetter(code) && !isDigit(code)) return at;
        const next = at.next();
        if (next === null) return at;
        at = next;
    }
}

function named(names: string, name: string): boolean {
    return name !== "" && names.contains(" " + name + " ");
}

export function htmlKind(line: string, start: Position, interrupts: boolean): uint32 {
    const first = start.code;
    if (first === null) return 0;
    if (first !== "<".code) return 0;
    if (start.after("<!--") !== null) return 2;
    if (start.after("<?") !== null) return 3;
    if (start.after("<![CDATA[") !== null) return 5;
    const bang = start.after("<!");
    if (bang !== null) {
        const code = bang.code;
        if (code !== null && isLetter(code)) return 4;
    }
    const after = start.next();
    if (after === null) return 0;
    const afterCode = after.code;
    const closing = afterCode !== null && afterCode === "/".code;
    const nameStart = closing ? after.next() : after;
    if (nameStart === null) return 0;
    const nameStop = nameEnd(nameStart);
    const name = line.slice(nameStart, nameStop).lower();
    const code = nameStop.code;
    const ends = nameStop === line.end || (code !== null && (isWhite(code) || code === ">".code));
    if (!closing && ends && named(" script pre style textarea ", name)) return 1;
    if ((ends || nameStop.after("/>") !== null) && named(htmlNames, name)) return 6;
    if (interrupts) return 0;
    const end = scanElement(line, start);
    if (end === null) return 0;
    return skipBlank(end) === line.end ? 7 : 0;
}

export function htmlEnds(kind: uint32, line: string): boolean {
    if (kind === 1) {
        const text = line.lower();
        return text.contains("</script>") || text.contains("</pre>")
            || text.contains("</style>") || text.contains("</textarea>");
    }
    if (kind === 2) return line.contains("-->");
    if (kind === 3) return line.contains("?>");
    if (kind === 4) return line.contains(">");
    return kind === 5 && line.contains("]]>");
}
