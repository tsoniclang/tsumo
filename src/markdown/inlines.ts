// Inline nodes and the parser that reads them.
import {
    isDigit,
    isLetter,
    isMark,
    isWhite,
    isPunctuation,
    isSpace,
    runLength,
    skipWhite
} from "../text/characters";
import { encodeUrl } from "../text/encoding";
import { bareLink } from "./addresses";
import {
    Text, Character, SoftBreak, HardBreak, CodeSpan, Element, Emphasis, Strong, Strike, Link, Image, NoteMark, InlineContent, Inline, textOf, Inlines
} from "./inline";
import { Notes } from "./notes";
import { References } from "./references";
import {
    destination,
    entityText,
    scanDestination,
    scanEntity,
    scanLabel,
    scanTag,
    scanTitle,
    unescape
} from "./html/scan";
import { isTypographic, Quotes } from "./typography";

class Delimiter {
    code: uint32;
    left: uint32;
    original: uint32;
    node: uint32;
    previous: uint32;
    next: uint32;
    opens: boolean;
    closes: boolean;

    constructor(code: uint32, amount: uint32, node: uint32, previous: uint32, opens: boolean, closes: boolean) {
        this.code = code;
        this.left = amount;
        this.original = amount;
        this.node = node;
        this.previous = previous;
        this.next = 0;
        this.opens = opens;
        this.closes = closes;
    }
}

class Bracket implements ImplicitlyCopyable {
    node: uint32;
    delimiter: uint32;
    position: Position;
    image: boolean;
    nested: boolean;

    constructor(node: uint32, delimiter: uint32, position: Position, image: boolean) {
        this.node = node;
        this.delimiter = delimiter;
        this.position = position;
        this.image = image;
        this.nested = false;
    }
}

function advance(from: Position, count: uint32): Position {
    let at = from;
    for (let i: uint32 = 0; i < count; i += 1) {
        const next = at.next();
        if (next === null) return at;
        at = next;
    }
    return at;
}

function isSpecial(code: uint32): boolean {
    return code === '\n'.code || code === '!'.code || code === '&'.code || code === '*'.code
        || code === '<'.code || code === '['.code || code === '\\'.code || code === ']'.code
        || code === '_'.code || code === '`'.code || code === '~'.code;
}

function codeText(text: string): string {
    let parts: string[] = [];
    let solid = false;
    for (const code of text) {
        if (code !== '\n'.code && code !== ' '.code) solid = true;
        if (code === '\n'.code) parts.add(' ');
        else parts.add(string.fromCode(code) ?? '');
    }
    const result = parts.join('');
    if (!solid || result.characterCount <= 2 || !result.startsWith(' ') || !result.endsWith(' ')) {
        return result;
    }
    const from = result.start.next();
    const to = result.end.previous();
    if (from === null || to === null) return result;
    return result.slice(from, to);
}

function markOf(code: uint32, amount: uint32): InlineContent {
    if (code === '~'.code) return new Strike();
    if (amount === 2) return new Strong();
    return new Emphasis();
}
function linkTo(address: string, title: string): InlineContent { return new Link(address, title); }
function imageTo(address: string, title: string): InlineContent { return new Image(address, title); }
function hardBreak(): InlineContent { return new HardBreak(); }
function softBreak(): InlineContent { return new SoftBreak(); }

export class InlineParser {
    tree: Inlines;
    private delimiters: Delimiter[];
    private brackets: Bracket[];
    private top: uint32;
    private inactive: uint32;       // link brackets below this position cannot open a link
    private missing: boolean[4];
    private position: Position;
    private readonly text: string;
    private readonly references: borrow<References, references>;
    private readonly notes: borrow<Notes, notes>;
    private readonly bare: boolean;         // addresses without marks become links
    private quotes: Quotes | null;

    constructor(text: string, references: References, notes: Notes, bare: boolean, typography: boolean) {
        this.tree = new Inlines();
        this.delimiters = [new Delimiter(0, 0, 0, 0, false, false)];
        this.brackets = [];
        this.top = 0;
        this.inactive = 0;
        this.missing = [false, false, false, false];
        this.position = text.start;
        this.text = text;
        this.references = references;
        this.notes = notes;
        this.bare = bare;
        this.quotes = typography ? new Quotes() : null;
    }

    private readCode(this: mut<InlineParser>): void {
        const run = runLength(this.position);
        const start = advance(this.position, run);
        let at = start;
        while (true) {
            const found = this.text.find('`', at);
            if (found === null) break;
            const other = runLength(found);
            at = advance(found, other);
            if (other === run) {
                const content = codeText(this.text.slice(start, found));
                this.tree.write(new CodeSpan(content));
                this.position = at;
                return;
            }
        }
        const ticks = this.text.slice(this.position, start);
        this.tree.write(new Text(ticks));
        this.position = start;
    }

    private readDelimiter(this: mut<InlineParser>, code: uint32): void {
        const start = this.position;
        const run = runLength(start);
        const end = advance(start, run);
        const codeAfter = end.code ?? '\n'.code;
        const before = start.previous();
        const codeBefore = before === null ? '\n'.code : (before.code ?? '\n'.code);
        const spaceBefore = isSpace(codeBefore);
        const spaceAfter = isSpace(codeAfter);
        const markBefore = isPunctuation(codeBefore);
        const markAfter = isPunctuation(codeAfter);
        const left = !spaceAfter && (!markAfter || spaceBefore || markBefore);
        const right = !spaceBefore && (!markBefore || spaceAfter || markAfter);
        const marks = this.text.slice(start, end);
        const id = this.tree.write(new Text(marks));
        this.position = end;
        if (code === '~'.code && run > 2) return;
        const opens = left && (code !== '_'.code || !right || markBefore);
        const closes = right && (code !== '_'.code || !left || markAfter);
        const entry = this.delimiters.count;
        const previous = this.top;
        this.delimiters.add(new Delimiter(code, run, id, previous, opens, closes));
        if (previous !== 0) this.delimiters[previous].next = entry;
        this.top = entry;
    }

    private drop(this: mut<InlineParser>, id: uint32): void {
        const previous = this.delimiters[id].previous;
        const next = this.delimiters[id].next;
        if (previous !== 0) this.delimiters[previous].next = next;
        if (next === 0) {
            this.top = previous;
        } else {
            this.delimiters[next].previous = previous;
        }
    }

    private use(this: mut<InlineParser>, id: uint32, amount: uint32): boolean {
        const node = this.delimiters[id].node;
        const left = this.delimiters[id].left - amount;
        this.delimiters[id].left = left;
        const source = textOf(this.tree.nodes[node].content);
        const text = source === null ? '' : source.slice(source.start, advance(source.start, left));
        this.tree.nodes[node].content = new Text(text);
        if (left !== 0) return false;
        this.tree.detach(node);
        this.drop(id);
        return true;
    }

    private findOpener(closer: uint32, bottom: uint32, limit: uint32): uint32 {
        const end: borrow<Delimiter> = this.delimiters[closer];
        let id = end.previous;
        while (id !== 0 && id !== bottom && id !== limit) {
            const entry: borrow<Delimiter> = this.delimiters[id];
            const odd = (end.opens || entry.closes) && end.original % 3 !== 0
                && (entry.original + end.original) % 3 === 0;
            if (entry.code === end.code && entry.opens
                && (end.code === '~'.code ? entry.left === end.left : !odd)) return id;
            id = entry.previous;
        }
        return 0;
    }

    private pair(this: mut<InlineParser>, bottom: uint32): void {
        let limits: uint32[] = [];
        limits.resize(18, bottom);
        let closer = this.top;
        while (closer !== 0 && this.delimiters[closer].previous !== bottom) {
            closer = this.delimiters[closer].previous;
        }
        while (closer !== 0) {
            const next = this.delimiters[closer].next;
            if (!this.delimiters[closer].closes) {
                closer = next;
                continue;
            }
            const code = this.delimiters[closer].code;
            let group: uint32 = 12;
            if (code === '*'.code) group = 0;
            else if (code === '_'.code) group = 6;
            const opened = this.delimiters[closer].opens;
            const extra: uint32 = opened ? 3 : 0;
            const slot = group + extra + this.delimiters[closer].original % 3;
            const opener = this.findOpener(closer, bottom, limits[slot]);
            if (opener === 0) {
                limits[slot] = this.delimiters[closer].previous;
                if (!opened) this.drop(closer);
                closer = next;
                continue;
            }
            if (this.joinPair(opener, closer, code)) closer = next;
        }
        while (this.top !== bottom && this.top !== 0) {
            const last = this.top;
            this.drop(last);
        }
    }

    private joinPair(this: mut<InlineParser>, opener: uint32, closer: uint32, code: uint32): boolean {
        const first = this.delimiters[opener].left;
        const second = this.delimiters[closer].left;
        let amount: uint32 = 1;
        if (code === '~'.code) amount = first;
        else if (first >= 2 && second >= 2) amount = 2;
        const wrapper = this.tree.create(markOf(code, amount));
        const from = this.delimiters[opener].node;
        const to = this.delimiters[closer].node;
        this.tree.wrap(from, to, wrapper);
        let between = this.delimiters[closer].previous;
        while (between !== opener) {
            const previous = this.delimiters[between].previous;
            this.drop(between);
            between = previous;
        }
        this.use(opener, amount);
        return this.use(closer, amount);
    }

    private open(this: mut<InlineParser>, image: boolean): void {
        const width: uint32 = image ? 2 : 1;
        const start = this.position;
        const id = this.tree.write(new Text(image ? '![' : '['));
        const total = this.brackets.count;
        if (total !== 0) this.brackets[total - 1].nested = true;
        if (this.inactive > total) this.inactive = total;
        this.position = advance(start, width);
        this.brackets.add(new Bracket(id, this.top, this.position, image));
    }

    private link(this: mut<InlineParser>, bracket: Bracket, url: string, title: string, end: Position): void {
        const address = encodeUrl(url);
        const wrapper = this.tree.create(bracket.image ? imageTo(address, title) : linkTo(address, title));
        this.tree.wrap(bracket.node, 0, wrapper);
        this.pair(bracket.delimiter);
        this.tree.detach(bracket.node);
        this.brackets.pop();
        this.position = end;
        if (!bracket.image) this.inactive = this.brackets.count;
    }

    private linkInline(this: mut<InlineParser>, bracket: Bracket): boolean {
        const text = this.text;
        const open = advance(this.position, 1);
        if ((open.code ?? 0) !== '('.code) return false;
        const from = skipWhite(advance(this.position, 2));
        const to = scanDestination(from);
        if (to === null) return false;
        const url = destination(text, from, to);
        let title = '';
        let end = skipWhite(to);
        if (to < end) {
            const close = scanTitle(end);
            if (close !== null) {
                const contentEnd = close.previous();
                const contentStart = advance(end, 1);
                if (contentEnd !== null) {
                    title = contentEnd < contentStart ? '' : unescape(text.slice(contentStart, contentEnd));
                }
                end = skipWhite(close);
            }
        }
        if ((end.code ?? 0) !== ')'.code) return false;
        this.link(bracket, url, title, advance(end, 1));
        return true;
    }

    private linkReference(this: mut<InlineParser>, bracket: Bracket): boolean {
        const text = this.text;
        const after = advance(this.position, 1);
        const full = scanLabel(after);
        let label = text.slice(bracket.position, this.position);
        let end = after;
        if (full !== null) {
            const labelEnd = full.previous();
            if (labelEnd === null) return false;
            label = text.slice(advance(after, 1), labelEnd);
            end = full;
        } else {
            if (bracket.nested) return false;
            const close = after.next();
            if ((after.code ?? 0) === '['.code && close !== null && (close.code ?? 0) === ']'.code) {
                end = advance(after, 2);
            }
        }
        const target = this.references.find(label);
        if (target === null) return false;
        this.link(bracket, target.url, target.title, end);
        return true;
    }

    private close(this: mut<InlineParser>): void {
        const total = this.brackets.count;
        if (total !== 0) {
            const copied: Bracket = this.brackets[total - 1];
            const active = copied.image || total > this.inactive;
            if (active && (this.linkInline(copied) || this.linkReference(copied))) return;
            this.brackets.pop();
        }
        this.tree.write(new Text(']'));
        this.position = advance(this.position, 1);
    }

    private autolink(this: mut<InlineParser>): boolean {
        const text = this.text;
        const start = advance(this.position, 1);
        const end = text.find('>', start);
        const first = start.code ?? 0;
        if (end === null || (!isLetter(first) && !isDigit(first))) return false;
        const content = text.slice(start, end);
        let at = content.start;
        let used: uint32 = 0;
        while (at < content.end) {
            const code = at.code ?? 0;
            if (!isLetter(code) && !isDigit(code) && code !== '+'.code
                && code !== '.'.code && code !== '-'.code) break;
            at = advance(at, 1);
            used += 1;
        }
        const uri = (at.code ?? 0) === ':'.code && used >= 2 && used <= 32
            && isLetter(content.start.code ?? 0);
        if (!uri && !isMail(content)) return false;
        for (const code of content) {
            if (code <= ' '.code || code === '<'.code) return false;
        }
        const address = uri ? content : 'mailto:' + content;
        const id = this.tree.create(new Link(encodeUrl(address), ''));
        this.tree.attach(0, id);
        const label = this.tree.create(new Text(content));
        this.tree.attach(id, label);
        this.position = advance(end, 1);
        return true;
    }

    // Once a closing mark is missing it is missing for the rest of the text.
    private tag(this: mut<InlineParser>): Position | null {
        const text = this.text;
        const start = this.position;
        const next = advance(start, 1).code ?? 0;
        if (next !== '!'.code && next !== '?'.code) return scanTag(text, start);
        const third = advance(start, 2).code ?? 0;
        let kind: uint32 = 3;
        if (next === '?'.code) kind = 0;
        else if (third === '-'.code) kind = 1;
        else if (third === '['.code) kind = 2;
        if (this.missing[kind]) return null;
        const end = scanTag(text, start);
        const opens = kind !== 1 || (advance(start, 3).code ?? 0) === '-'.code;
        if (end === null && opens && (kind !== 2 || start.after('<![CDATA[') !== null)
            && (kind !== 3 || isLetter(third))) {
            this.missing[kind] = true;
        }
        return end;
    }

    // `[^name]` refers to a note if the document has one with this name.
    private noteMark(this: mut<InlineParser>): boolean {
        const end = this.text.find(']', this.position);
        if (end === null) return false;
        const note = this.notes.find(this.text.slice(advance(this.position, 2), end));
        if (note === null) return false;
        this.tree.write(new NoteMark(note));
        this.position = advance(end, 1);
        return true;
    }

    // Where the plain text ends that is being read.
    private stops(at: Position): boolean {
        const code = at.code ?? 0;
        if (isSpecial(code) || (this.quotes !== null && isTypographic(code))) return true;
        const beforePosition = at.previous();
        const before = beforePosition === null ? uint32(0) : (beforePosition.code ?? 0);
        return this.bare && (isWhite(before) || before === '('.code) && this.brackets.count === 0
            && bareLink(this.text, at) !== null;
    }

    private bareLink(this: mut<InlineParser>): boolean {
        if (!this.bare || this.brackets.count !== 0) return false;
        const found = bareLink(this.text, this.position);
        if (found === null) return false;
        const shown = this.text.slice(this.position, found.end);
        const id = this.tree.write(new Link(found.address, ''));
        const label = this.tree.create(new Text(shown));
        this.tree.attach(id, label);
        this.position = found.end;
        return true;
    }

    private typeset(this: mut<InlineParser>, code: uint32): boolean {
        if (this.quotes === null || !isTypographic(code)) return false;
        const found = this.quotes.read(this.position);
        if (found === null) return false;
        this.tree.write(new Character(found.html));
        this.position = advance(this.position, found.length);
        return true;
    }

    private newline(this: mut<InlineParser>, start: Position): void {
        const spaces = this.tree.trimLast();
        this.tree.write(spaces >= 2 ? hardBreak() : softBreak());
        this.position = advance(start, 1);
        while ((this.position.code ?? 0) === ' '.code) this.position = advance(this.position, 1);
    }

    private backslash(this: mut<InlineParser>, start: Position): void {
        const nextPosition = advance(start, 1);
        const next = nextPosition.code ?? 0;
        if (next === '\n'.code) {
            this.tree.write(new HardBreak());
            this.position = advance(start, 2);
            while ((this.position.code ?? 0) === ' '.code) this.position = advance(this.position, 1);
            return;
        }
        const escaped = isMark(next);
        this.tree.write(new Text(escaped ? this.text.slice(nextPosition, advance(start, 2)) : '\\'));
        this.position = escaped ? advance(start, 2) : advance(start, 1);
    }

    private readAngle(this: mut<InlineParser>, start: Position): void {
        if (this.autolink()) return;
        const end = this.tag();
        if (end === null) {
            this.tree.write(new Text('<'));
            this.position = advance(start, 1);
            return;
        }
        this.tree.write(new Element(this.text.slice(start, end)));
        this.position = end;
    }

    private readEntity(this: mut<InlineParser>, start: Position): void {
        const end = scanEntity(this.text, start);
        this.tree.write(new Text(end === null ? '&' : entityText(this.text, start, end)));
        this.position = end ?? advance(start, 1);
    }

    private readPlain(this: mut<InlineParser>, start: Position): void {
        let end = advance(start, 1);
        while (end < this.text.end && !this.stops(end)) end = advance(end, 1);
        this.tree.write(new Text(this.text.slice(start, end)));
        this.position = end;
    }

    private step(this: mut<InlineParser>): void {
        const start = this.position;
        const code = start.code ?? 0;
        const second = advance(start, 1).code ?? 0;
        if (this.bareLink() || this.typeset(code)) return;
        if (code === '\n'.code) this.newline(start);
        else if (code === '\\'.code) this.backslash(start);
        else if (code === '`'.code) this.readCode();
        else if (code === '*'.code || code === '_'.code || code === '~'.code) this.readDelimiter(code);
        else if (code === '['.code && second === '^'.code && this.noteMark()) return;
        else if (code === '['.code) this.open(false);
        else if (code === '!'.code && second === '['.code) this.open(true);
        else if (code === ']'.code) this.close();
        else if (code === '<'.code) this.readAngle(start);
        else if (code === '&'.code) this.readEntity(start);
        else this.readPlain(start);
    }

    parse(this: mut<InlineParser>): void {
        while (this.position < this.text.end) this.step();
        this.pair(0);
    }
}

function isMail(text: string): boolean {
    const at = text.find('@');
    if (at === null || at === text.start) return false;
    const symbols = ".!#$%&'*+/=?^_`{|}~-";
    let beforeAt = text.start;
    while (beforeAt < at) {
        const code = beforeAt.code ?? 0;
        if (!isLetter(code) && !isDigit(code)) {
            const piece = text.slice(beforeAt, advance(beforeAt, 1));
            if (!symbols.contains(piece)) return false;
        }
        beforeAt = advance(beforeAt, 1);
    }
    let label: uint32 = 0;
    let previous = '@'.code;
    let pos = advance(at, 1);
    while (true) {
        if (pos === text.end) return label !== 0 && label <= 63 && previous !== '-'.code;
        const code = pos.code ?? 0;
        if (isLetter(code) || isDigit(code)) {
            label += 1;
        } else if (code === '-'.code && label !== 0) {
            label += 1;
        } else if (code === '.'.code && label !== 0 && label <= 63 && previous !== '-'.code) {
            label = 0;
        } else {
            return false;
        }
        previous = code;
        pos = advance(pos, 1);
    }
}
