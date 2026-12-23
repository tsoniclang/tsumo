// Splits a text into its lines without the line ends.

export function splitLines(text: string): string[] {
    let lines: string[] = [];
    const end = text.end;
    let start = text.start;
    while (start < end) {
        const next = text.find("\n", start) ?? end;
        let stop = next;
        if (next > start) {
            const before = next.previous();
            if (before !== null) {
                const code = before.code;
                if (code !== null && code === "\r".code) stop = before;
            }
        }
        lines.add(text.slice(start, stop));
        const after = next.next();
        if (after === null) break;
        start = after;
    }
    return move(lines);
}
