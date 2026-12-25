// Escaping text for HTML and starting lines in an output.
import { Output } from "../../text/output";

function entity(code: uint32): string | null {
    if (code === "&".code) return "&amp;";
    if (code === "<".code) return "&lt;";
    if (code === ">".code) return "&gt;";
    if (code === "\"".code) return "&quot;";
    return null;
}

export function putEscaped(output: mut<Output>, text: string): void {
    let start = text.start;
    let at = text.start;
    while (at < text.end) {
        const code = at.code;
        const next = at.next();
        if (code === null || next === null) break;
        const escaped = entity(code);
        if (escaped === null) {
            at = next;
            continue;
        }
        output.put(text.slice(start, at));
        output.put(escaped);
        start = next;
        at = next;
    }
    output.put(text.slice(start));
}

export function putAttribute(output: mut<Output>, name: string, value: string): void {
    output.put(" ");
    output.put(name);
    output.put("=\"");
    putEscaped(output, value);
    output.put("\"");
}

// Starts a new line unless one has just started.
export function putLine(output: mut<Output>): void {
    const last = output.lastCode();
    if (last !== null && last !== "\n".code) output.put("\n");
}
