import { isWhite, skipWhite } from "../characters.js";
import { builder, codeAt, find, finish, lastCode, length, put, slice, startsAt } from "../native/text.js";

function quotedEnd(text: string, start: uint32): uint32 {
    let i = start + 1;
    while (i < length(text) && codeAt(text, i) !== codeAt(text, start)) {
        const step: uint32 = codeAt(text, i) === 92 ? 2 : 1;
        i += step;
    }
    return i + 1 > length(text) ? length(text) : i + 1;
}

function opens(code: uint32): boolean { return code === 0 || code === 10 || code === 123 || code === 125 || code === 59 || code === 44 || code === 58 || code === 62; }
function closes(code: uint32): boolean { return code === 0 || code === 62 || code === 123 || code === 125 || code === 59 || code === 44; }

// Removes comments and the space that a style sheet does not need.
export function smallCss(text: string): string {
    let output = builder();
    let i: uint32 = 0;
    let space = false;
    while (i < length(text)) {
        const code = codeAt(text, i);
        if (startsAt(text, "/*", i)) {
            i = (find(text, "*/", i + 2) ?? length(text) - 2) + 2;
            continue;
        }
        if (isWhite(code)) {
            space = true;
            i += 1;
            continue;
        }
        if (space && !opens(lastCode(output)) && !closes(code)) put(output, " ");
        space = false;
        if (code === 59 && codeAt(text, skipWhite(text, i + 1)) === 125) {
            i += 1;
            continue;
        }
        const end = code === 34 || code === 39 ? quotedEnd(text, i) : i + 1;
        put(output, slice(text, i, end));
        i = end;
    }
    return finish(output);
}

export function smallJson(text: string): string {
    let output = builder();
    let i: uint32 = 0;
    while (i < length(text)) {
        const end = codeAt(text, i) === 34 ? quotedEnd(text, i) : i + 1;
        if (!isWhite(codeAt(text, i))) put(output, slice(text, i, end));
        i = end;
    }
    return finish(output);
}
