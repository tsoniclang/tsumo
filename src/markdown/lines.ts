import { append, createList, type List } from "../native/list.js";
import { codeAt, find, length, slice } from "../native/text.js";

export function splitLines(text: string): List<string> {
    let lines = createList<string>();
    const end = length(text);
    let start: uint32 = 0;
    while (start < end) {
        const next = find(text, "\n", start) ?? end;
        const stop = next > start && codeAt(text, next - 1) === 13 ? next - 1 : next;
        append(lines, slice(text, start, stop));
        start = next + 1;
    }
    return move(lines);
}
