import { isLetter, isWhite, skipWhite } from "../characters.js";
import { type Builder, codeAt, find, length, lower, put, slice, startsAt } from "../native/text.js";

// Where in a page a template writes. An action is escaped for its place, so
// the parser follows the text around it. Each class is one kind of place.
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
    if (startsAt(name, "on", 0)) return new Code();
    if (name === "style") return new Rules();
    if (name === "href" || name === "src" || name === "action" || name === "formaction" || name === "cite" || name === "poster"
        || name === "data" || name === "background" || name === "longdesc" || name === "manifest" || name === "usemap"
        || name === "xlink:href" || name === "srcset") return new Link(false, false);
    return new Plain();
}

function smaller(first: uint32, second: uint32): uint32 { return first < second ? first : second; }

class Walk {
    readonly text: string;
    at: uint32;

    constructor(text: string) {
        this.text = text;
        this.at = 0;
    }

    code(): uint32 { return codeAt(this.text, this.at); }

    rest(this: mut<Walk>, output: mut<Builder>): void {
        const end = length(this.text);
        this.keep(end, output);
    }

    // Copies the text up to a position.
    keep(this: mut<Walk>, end: uint32, output: mut<Builder>): void {
        put(output, slice(this.text, this.at, end));
        this.at = end;
    }

    content(this: mut<Walk>, output: mut<Builder>): Place {
        const open = find(this.text, "<", this.at);
        if (open === null) {
            this.rest(output);
            return new Content();
        }
        this.keep(open, output);
        if (startsAt(this.text, "<!--", open)) {
            this.at = open + 4;
            return new Comment();
        }
        if (lower(slice(this.text, open, smaller(open + 9, length(this.text)))) === "<!doctype") {
            this.keep(open + 9, output);
            return new Content();
        }
        const closing = codeAt(this.text, open + 1) === 47;
        let end = closing ? open + 2 : open + 1;
        const start = end;
        while (isLetter(codeAt(this.text, end)) || (end > start && !isWhite(codeAt(this.text, end)) && codeAt(this.text, end) !== 62
            && codeAt(this.text, end) !== 47 && end < length(this.text))) end += 1;
        if (end === start) {
            put(output, "&lt;");
            this.at = open + 1;
            return new Content();
        }
        const name = lower(slice(this.text, start, end));
        this.keep(end, output);
        return new Tag(closing ? "" : name);
    }

    comment(this: mut<Walk>): Place {
        const end = find(this.text, "-->", this.at);
        this.at = end === null ? length(this.text) : end + 3;
        return end === null ? new Comment() : new Content();
    }

    tag(this: mut<Walk>, element: string, output: mut<Builder>): Place {
        const start = skipWhite(this.text, this.at);
        this.keep(start, output);
        const code = this.code();
        if (start === length(this.text)) return new Tag(element);
        if (code === 47) {
            this.keep(start + 1, output);
            return new Tag(element);
        }
        if (code === 62) {
            this.keep(start + 1, output);
            if (element === "script") return new Program(0);
            if (element === "style") return new Sheet();
            if (element === "title" || element === "textarea") return new PlainText(element);
            return new Content();
        }
        let end = start + 1;
        while (end < length(this.text) && !isWhite(codeAt(this.text, end)) && codeAt(this.text, end) !== 61
            && codeAt(this.text, end) !== 62 && codeAt(this.text, end) !== 47) end += 1;
        const name = lower(slice(this.text, start, end));
        const equals = skipWhite(this.text, end);
        if (codeAt(this.text, equals) !== 61) {
            this.keep(end, output);
            return new Tag(element);
        }
        const value = skipWhite(this.text, equals + 1);
        const quote = codeAt(this.text, value);
        const quoted = quote === 34 || quote === 39;
        this.keep(quoted ? value + 1 : value, output);
        return new Quoted(element, purposeOf(name), quoted ? quote : uint32(0));
    }

    attribute(this: mut<Walk>, place: Quoted, output: mut<Builder>): Place {
        let end = this.at;
        let query = false;
        while (end < length(this.text)) {
            const code = codeAt(this.text, end);
            if (place.quote === 0 ? isWhite(code) || code === 62 : code === place.quote) break;
            if (code === 63 || code === 35) query = true;
            end += 1;
        }
        const some = end !== this.at;
        this.keep(end, output);
        if (end === length(this.text)) {
            const purpose = place.purpose;
            if (!is<Link>(purpose) || !some) return place;
            return new Quoted(place.element, new Link(true, purpose.query || query), place.quote);
        }
        if (place.quote !== 0) this.keep(end + 1, output);
        return new Tag(place.element);
    }

    private closes(element: string, position: uint32): boolean {
        const end = position + 2 + length(element);
        return codeAt(this.text, position) === 60 && codeAt(this.text, position + 1) === 47 && end <= length(this.text)
            && lower(slice(this.text, position + 2, end)) === element;
    }

    raw(this: mut<Walk>, element: string, place: Place, output: mut<Builder>): Place {
        let end = this.at;
        while (end < length(this.text) && !this.closes(element, end)) end += 1;
        this.keep(end, output);
        if (end === length(this.text)) return place;
        this.keep(end + 2 + length(element), output);
        return new Tag("");
    }

    // A comment in a script is left out, up to the end of its line or to */.
    note(this: mut<Walk>, long: boolean): Place {
        const end = find(this.text, long ? "*/" : "\n", this.at);
        if (end === null) {
            this.at = length(this.text);
            return new Note(long);
        }
        this.at = long ? end + 2 : end;
        return new Program(0);
    }

    program(this: mut<Walk>, start: uint32, output: mut<Builder>): Place {
        let quote = start;
        let end = this.at;
        while (end < length(this.text)) {
            const code = codeAt(this.text, end);
            if (this.closes("script", end)) {
                this.keep(end + 8, output);
                return new Tag("");
            }
            if (quote !== 0) {
                if (code === 92) end += 1;
                else if (code === quote) quote = 0;
            } else if (code === 34 || code === 39 || code === 96) quote = code;
            else if (code === 47 && (codeAt(this.text, end + 1) === 47 || codeAt(this.text, end + 1) === 42)) {
                this.keep(end, output);
                const long = codeAt(this.text, end + 1) === 42;
                if (long) put(output, " ");
                return new Note(long);
            }
            end += 1;
        }
        this.rest(output);
        return new Program(quote);
    }
}

// Copies a text without the comments of HTML and returns the place after it.
export function follow(start: Place, text: string, output: mut<Builder>): Place {
    let walk = new Walk(text);
    let place: Place = start;
    while (walk.at < length(text)) {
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
