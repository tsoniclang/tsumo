import { type Builder, codeAt, lastCode, length, put, slice } from "../native/text.js";

function entity(code: uint32): string | null {
    if (code === 38) return "&amp;";
    if (code === 60) return "&lt;";
    if (code === 62) return "&gt;";
    if (code === 34) return "&quot;";
    return null;
}

export function putEscaped(output: mut<Builder>, text: string): void {
    let start: uint32 = 0;
    for (let i: uint32 = 0; i < length(text); i += 1) {
        const escaped = entity(codeAt(text, i));
        if (escaped === null) continue;
        put(output, slice(text, start, i));
        put(output, escaped);
        start = i + 1;
    }
    put(output, slice(text, start, length(text)));
}

export function putAttribute(output: mut<Builder>, name: string, value: string): void {
    put(output, " ");
    put(output, name);
    put(output, "=\"");
    putEscaped(output, value);
    put(output, "\"");
}

// Starts a new line unless one has just started.
export function putLine(output: mut<Builder>): void {
    const last = lastCode(output);
    if (last !== 0 && last !== 10) put(output, "\n");
}
