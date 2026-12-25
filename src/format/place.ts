// The places a template writes in, and the walk that follows HTML text to know each place.
import { isLetter, isWhite, skipWhite } from "../text/characters";
import { Output } from "../text/output";

export class Content implements ImplicitlyCopyable {}
export class Tag implements ImplicitlyCopyable {
    readonly element: string;
    constructor(element: string) { this.element = element; }
}
export class Plain implements ImplicitlyCopyable {}
export class Link implements ImplicitlyCopyable {
    readonly started: boolean;
    readonly query: boolean;
    constructor(started: boolean, query: boolean) { this.started = started; this.query = query; }
}
export class Code implements ImplicitlyCopyable {}
export class Rules implements ImplicitlyCopyable {}
export type Purpose = Plain | Link | Code | Rules;

export class Quoted implements ImplicitlyCopyable {
    readonly element: string;
    readonly purpose: Purpose;
    readonly quote: uint32;      // zero for a value without quotes
    constructor(element: string, purpose: Purpose, quote: uint32) {
        this.element = element;
        this.purpose = purpose;
        this.quote = quote;
    }
}
export class PlainText implements ImplicitlyCopyable {     // the content of a title or textarea
    readonly element: string;
    constructor(element: string) { this.element = element; }
}
export class Program implements ImplicitlyCopyable {
    readonly quote: uint32;      // zero outside a string
    constructor(quote: uint32) { this.quote = quote; }
}
export class Note implements ImplicitlyCopyable {          // a comment in a script
    readonly long: boolean;
    constructor(long: boolean) { this.long = long; }
}
export class Sheet implements ImplicitlyCopyable {}
export class Comment implements ImplicitlyCopyable {}

export class Outside implements ImplicitlyCopyable {}      // a text that is not HTML

export type Place = Outside | Content | Tag | Quoted | PlainText | Program | Note | Sheet | Comment;

function purposeOf(name: string): Purpose {
    if (name.startsWith("on")) return new Code();
    if (name === "style") return new Rules();
    if (name === "href" || name === "src" || name === "action" || name === "formaction" || name === "cite"
        || name === "poster" || name === "data" || name === "background" || name === "longdesc"
        || name === "manifest" || name === "usemap" || name === "xlink:href" || name === "srcset") {
        return new Link(false, false);
    }
    return new Plain();
}

function advance(at: Position, count: uint32): Position {
    let pos = at;
    for (let i: uint32 = 0; i < count; i += 1) {
        const next = pos.next();
        if (next === null) return pos;
        pos = next;
    }
    return pos;
}

class Walk {
    readonly text: string;
    at: Position;

    constructor(text: string) {
        this.text = text;
        this.at = text.start;
    }

    rest(this: mut<Walk>, output: mut<Output>): void {
        const end = this.text.end;
        this.keep(end, output);
    }

    // Copies the text up to a position.
    keep(this: mut<Walk>, end: Position, output: mut<Output>): void {
        output.put(this.text.slice(this.at, end));
        this.at = end;
    }

    content(this: mut<Walk>, output: mut<Output>): Place {
        const open = this.text.find("<", this.at);
        if (open === null) {
            this.rest(output);
            return new Content();
        }
        this.keep(open, output);
        const commentStart = open.after("<!--");
        if (commentStart !== null) {
            this.at = commentStart;
            return new Comment();
        }
        const doctypeEnd = advance(open, 9);
        if (this.text.slice(open, doctypeEnd).lower() === "<!doctype") {
            this.keep(doctypeEnd, output);
            return new Content();
        }
        const afterOpen = advance(open, 1);
        const afterSlash = afterOpen.after("/");
        const closing = afterSlash !== null;
        let end = afterSlash ?? afterOpen;
        const start = end;
        while (end < this.text.end) {
            const code = end.code;
            if (code === null) break;
            const letter = isLetter(code);
            const inside = start < end && !isWhite(code) && code !== ">".code && code !== "/".code;
            if (!letter && !inside) break;
            end = advance(end, 1);
        }
        if (end === start) {
            output.put("&lt;");
            this.at = afterOpen;
            return new Content();
        }
        const name = this.text.slice(start, end).lower();
        this.keep(end, output);
        return new Tag(closing ? "" : name);
    }

    comment(this: mut<Walk>): Place {
        const end = this.text.find("-->", this.at);
        if (end === null) {
            this.at = this.text.end;
            return new Comment();
        }
        this.at = advance(end, 3);
        return new Content();
    }

    tag(this: mut<Walk>, element: string, output: mut<Output>): Place {
        const start = skipWhite(this.at);
        this.keep(start, output);
        const code = start.code;
        if (code === null) return new Tag(element);
        if (code === "/".code) {
            this.keep(advance(start, 1), output);
            return new Tag(element);
        }
        if (code === ">".code) {
            this.keep(advance(start, 1), output);
            if (element === "script") return new Program(0);
            if (element === "style") return new Sheet();
            if (element === "title" || element === "textarea") return new PlainText(element);
            return new Content();
        }
        let end = advance(start, 1);
        while (end < this.text.end) {
            const current = end.code;
            if (current === null || isWhite(current) || current === "=".code
                || current === ">".code || current === "/".code) break;
            end = advance(end, 1);
        }
        const name = this.text.slice(start, end).lower();
        const equals = skipWhite(end);
        const afterEquals = equals.after("=");
        if (afterEquals === null) {
            this.keep(end, output);
            return new Tag(element);
        }
        const value = skipWhite(afterEquals);
        const quote = value.code;
        if (quote !== null && (quote === '"'.code || quote === "'".code)) {
            this.keep(advance(value, 1), output);
            return new Quoted(element, purposeOf(name), quote);
        }
        this.keep(value, output);
        return new Quoted(element, purposeOf(name), 0);
    }

    attribute(this: mut<Walk>, place: Quoted, output: mut<Output>): Place {
        let end = this.at;
        let query = false;
        while (end < this.text.end) {
            const code = end.code;
            if (code === null) break;
            if (place.quote === 0 ? isWhite(code) || code === ">".code : code === place.quote) break;
            if (code === "?".code || code === "#".code) query = true;
            end = advance(end, 1);
        }
        const some = end !== this.at;
        this.keep(end, output);
        if (end === this.text.end) {
            const purpose = place.purpose;
            if (!is<Link>(purpose) || !some) return place;
            return new Quoted(place.element, new Link(true, purpose.query || query), place.quote);
        }
        if (place.quote !== 0) this.keep(advance(end, 1), output);
        return new Tag(place.element);
    }

    private closingEnd(element: string, position: Position): Position | null {
        const inner = position.after("</");
        if (inner === null) return null;
        const end = advance(inner, element.characterCount);
        if (this.text.slice(inner, end).lower() !== element) return null;
        return end;
    }

    raw(this: mut<Walk>, element: string, place: Place, output: mut<Output>): Place {
        let end = this.at;
        let closing = this.closingEnd(element, end);
        while (end < this.text.end && closing === null) {
            end = advance(end, 1);
            closing = this.closingEnd(element, end);
        }
        this.keep(end, output);
        if (closing === null) return place;
        this.keep(closing, output);
        return new Tag("");
    }

    // A comment in a script is left out, up to the end of its line or to */.
    note(this: mut<Walk>, long: boolean): Place {
        const end = this.text.find(long ? "*/" : "\n", this.at);
        if (end === null) {
            this.at = this.text.end;
            return new Note(long);
        }
        this.at = long ? advance(end, 2) : end;
        return new Program(0);
    }

    program(this: mut<Walk>, start: uint32, output: mut<Output>): Place {
        let quote = start;
        let end = this.at;
        while (end < this.text.end) {
            const closing = this.closingEnd("script", end);
            if (closing !== null) {
                this.keep(closing, output);
                return new Tag("");
            }
            const code = end.code;
            if (code === null) break;
            let step: uint32 = 1;
            if (quote !== 0) {
                if (code === "\\".code) step = 2;
                else if (code === quote) quote = 0;
            } else if (code === '"'.code || code === "'".code || code === "`".code) {
                quote = code;
            } else if (code === "/".code) {
                const after = end.next();
                const marker = after === null ? null : after.code;
                if (marker !== null && (marker === "/".code || marker === "*".code)) {
                    this.keep(end, output);
                    const long = marker === "*".code;
                    if (long) output.put(" ");
                    return new Note(long);
                }
            }
            end = advance(end, step);
        }
        this.rest(output);
        return new Program(quote);
    }
}

// Copies a text without the comments of HTML and returns the place after it.
export function follow(start: Place, text: string, output: mut<Output>): Place {
    let walk = new Walk(text);
    let place: Place = start;
    while (walk.at < text.end) {
        if (is<Outside>(place)) walk.rest(output);
        else if (is<Content>(place)) place = walk.content(output);
        else if (is<Tag>(place)) place = walk.tag(place.element, output);
        else if (is<Quoted>(place)) place = walk.attribute(place, output);
        else if (is<PlainText>(place)) place = walk.raw(place.element, place, output);
        else if (is<Program>(place)) place = walk.program(place.quote, output);
        else if (is<Note>(place)) place = walk.note(place.long);
        else if (is<Sheet>(place)) place = walk.raw("style", place, output);
        else place = walk.comment();
    }
    return place;
}

// The place after an action has written something.
export function afterAction(place: Place): Place {
    if (!is<Quoted>(place)) return place;
    const purpose = place.purpose;
    if (!is<Link>(purpose)) return place;
    return new Quoted(place.element, new Link(true, purpose.query), place.quote);
}
