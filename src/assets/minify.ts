// Minified CSS and JSON texts.
import { isWhite, skipWhite } from "../text/characters";
import { Output } from "../text/output";

function opens(code: uint32): boolean {
    return code === 0 || code === 10 || code === 123 || code === 125
        || code === 59 || code === 44 || code === 58 || code === 62;
}

function closes(code: uint32): boolean {
    return code === 0 || code === 62 || code === 123 || code === 125
        || code === 59 || code === 44;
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
        if (code === 92) at = at.next() ?? text.end;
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
        if (code === 59) {
            const next = at.next() ?? text.end;
            if (skipWhite(next).after("}") !== null) {
                at = next;
                continue;
            }
        }
        const end = code === 34 || code === 39 ? quotedEnd(text, at) : (at.next() ?? text.end);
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
        const end = code === 34 ? quotedEnd(text, at) : (at.next() ?? text.end);
        if (!isWhite(code)) output.put(text.slice(at, end));
        at = end;
    }
    return output.finish();
}
