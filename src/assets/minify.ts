// Minified CSS and JSON texts.
import { isWhite, skipWhite } from "../text/characters";
import { Output } from "../text/output";

function opens(code: uint32): boolean {
    return code === 0 || code === 10 || code === "{".code || code === "}".code
        || code === ";".code || code === ",".code || code === ":".code || code === ">".code;
}

function closes(code: uint32): boolean {
    return code === 0 || code === ">".code || code === "{".code || code === "}".code
        || code === ";".code || code === ",".code;
}

function quotedEnd(text: string, start: Position): Position {
    const quote = start.code;
    if (quote === null) return text.end;
    let at = start.next() ?? text.end;
    while (at < text.end) {
        const code = at.code;
        if (code === null) return text.end;
        if (code === quote) break;
        at = at.next() ?? text.end;
        if (code === "\\".code) at = at.next() ?? text.end;
    }
    return at.next() ?? text.end;
}

export function smallCss(text: string): string {
    let output = new Output();
    let at = text.start;
    let space = false;
    while (at < text.end) {
        const code = at.code;
        if (code === null) break;
        const afterComment = at.after("/*");
        if (afterComment !== null) {
            const close = text.find("*/", afterComment);
            at = close === null ? text.end : (close.after("*/") ?? text.end);
            continue;
        }
        if (isWhite(code)) {
            space = true;
            at = at.next() ?? text.end;
            continue;
        }
        if (space && !opens(output.lastCode() ?? 0) && !closes(code)) output.put(" ");
        space = false;
        if (code === ";".code) {
            const next = at.next() ?? text.end;
            if (skipWhite(next).after("}") !== null) {
                at = next;
                continue;
            }
        }
        const end = code === '"'.code || code === "'".code ? quotedEnd(text, at) : (at.next() ?? text.end);
        output.put(text.slice(at, end));
        at = end;
    }
    return output.finish();
}

export function smallJson(text: string): string {
    let output = new Output();
    let at = text.start;
    while (at < text.end) {
        const code = at.code;
        if (code === null) break;
        const end = code === '"'.code ? quotedEnd(text, at) : (at.next() ?? text.end);
        if (!isWhite(code)) output.put(text.slice(at, end));
        at = end;
    }
    return output.finish();
}
