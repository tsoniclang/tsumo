import { append, at, count, createList, edit, type List } from "./native/list.js";
import { builder, codeAt, finish, length, put, slice } from "./native/text.js";

export class Heading {
    level: uint32;
    text: string;
    constructor(level: uint32, text: string) { this.level = level; this.text = text; }
}

export class Paragraph {
    text: string;
    constructor(text: string) { this.text = text; }
}

export type Block = Heading | Paragraph;

function headingLevel(line: string): uint32 {
    let level: uint32 = 0;
    while (codeAt(line, level) === 35) level += 1;
    if (level > 6 || codeAt(line, level) !== 32) return 0;
    return level;
}

function join(first: string, second: string): string {
    let text = builder();
    put(text, first);
    put(text, "\n");
    put(text, second);
    return finish(text);
}

export function parseBlocks(lines: List<string>): List<Block> {
    let blocks = createList<Block>();
    let open = false;
    for (let i: uint32 = 0; i < count(lines); i += 1) {
        const line = at(lines, i);
        const level = headingLevel(line);
        if (length(line) === 0) {
            open = false;
        } else if (level !== 0) {
            append<Block>(blocks, new Heading(level, slice(line, level + 1, length(line))));
            open = false;
        } else if (open) {
            const position = count(blocks) - 1;
            let last: mut<Block> = edit(blocks, position);
            if (is<Paragraph>(last)) last.text = join(last.text, line);
        } else {
            append<Block>(blocks, new Paragraph(line));
            open = true;
        }
    }
    return move(blocks);
}
