// Escaping values for each place in a template's output.
import { isDigit, isLetter } from "../text/characters";
import { percentEncode } from "../text/encoding";
import { scanElement } from "../markdown/html/scan";
import type {
    Code,
    Comment,
    Content,
    Link,
    Note,
    Outside,
    Place,
    PlainText,
    Program,
    Purpose,
    Quoted,
    Rules,
    Tag
} from "./place";
import { jsonOf, show } from "./show";
import type { Attribute, Html, Safe, Script, Style, Url, Value } from "../values/value";

// What an unsafe value becomes where no escape would make it safe.
const refused = "ZgotmplZ";

// The replacement for one character, or null to keep it.
type Replacement = (code: uint32) => string | null;

function rewrite(text: string, replacement: Replacement): string {
    let parts: string[] = [];
    let start = text.start;
    let at = text.start;
    while (at < text.end) {
        const code = at.code;
        if (code === null) break;
        const next = at.next();
        if (next === null) break;
        const part = replacement(code);
        if (part !== null) {
            parts.add(text.slice(start, at));
            parts.add(part);
            start = next;
        }
        at = next;
    }
    if (start === text.start) return text;
    parts.add(text.slice(start));
    return parts.join("");
}

function markup(code: uint32): string | null {
    if (code === '"'.code) return "&#34;";
    if (code === "'".code) return "&#39;";
    if (code === "+".code) return "&#43;";
    if (code === "<".code) return "&lt;";
    if (code === ">".code) return "&gt;";
    return code === "\0".code ? "\uFFFD" : null;
}

function text(code: uint32): string | null {
    return code === "&".code ? "&amp;" : markup(code);
}

// Without quotes, a space or an equals sign would also end the value.
function bare(code: uint32): string | null {
    if (code === "\t".code) return "&#9;";
    if (code === "\n".code) return "&#10;";
    if (code === "\v".code) return "&#11;";
    if (code === "\f".code) return "&#12;";
    if (code === "\r".code) return "&#13;";
    if (code === " ".code) return "&#32;";
    if (code === "=".code) return "&#61;";
    if (code === "`".code) return "&#96;";
    return text(code);
}

function program(code: uint32): string | null {
    if (code === '"'.code) return "\\u0022";
    if (code === "&".code) return "\\u0026";
    if (code === "'".code) return "\\u0027";
    if (code === "+".code) return "\\u002b";
    if (code === "/".code) return "\\/";
    if (code === "<".code) return "\\u003c";
    if (code === ">".code) return "\\u003e";
    if (code === '\\'.code) return "\\\\";
    if (code === "`".code) return "\\u0060";
    if (code === "\t".code) return "\\t";
    if (code === "\n".code) return "\\n";
    if (code === "\f".code) return "\\f";
    if (code === "\r".code) return "\\r";
    if (code === "\0".code) return "\\u0000";
    if (code === "\v".code) return "\\u000b";
    if (code === "\u2028".code) return "\\u2028";
    return code === "\u2029".code ? "\\u2029" : null;
}

export function escapeText(value: string): string {
    return rewrite(value, text);
}

function isUnreserved(code: uint32): boolean {
    return isLetter(code) || isDigit(code) || code === "-".code || code === ".".code
        || code === "_".code || code === "~".code;
}

function isReserved(code: uint32): boolean {
    return code === "!".code || code === "#".code || code === "$".code || code === "&".code
        || (code >= "*".code && code <= ",".code) || code === "/".code || code === ":".code
        || code === ";".code || code === "=".code || code === "?".code || code === "@".code
        || code === "[".code || code === "]".code;
}

function isHex(code: uint32): boolean {
    return isDigit(code) || (code >= "A".code && code <= "F".code)
        || (code >= "a".code && code <= "f".code);
}

function kept(at: Position, whole: boolean): boolean {
    const code = at.code;
    if (code === null) return false;
    if (isUnreserved(code)) return true;
    if (!whole) return false;
    if (isReserved(code)) return true;
    if (code !== "%".code) return false;
    const first = at.next();
    if (first === null) return false;
    const second = first.next();
    if (second === null) return false;
    const high = first.code;
    const low = second.code;
    return high !== null && low !== null && isHex(high) && isHex(low);
}

// Percent-encodes a whole address, or one part of a query.
export function encodeAddress(address: string, whole: boolean, capital: boolean): string {
    let parts: string[] = [];
    let at = address.start;
    while (at < address.end) {
        const start = at;
        while (kept(at, whole)) at = at.next() ?? address.end;
        if (start < at) parts.add(address.slice(start, at));
        const unsafeStart = at;
        while (at < address.end && !kept(at, whole)) at = at.next() ?? address.end;
        const encoded = percentEncode(address.slice(unsafeStart, at));
        if (!encoded.isEmpty) parts.add(capital ? encoded.upper() : encoded);
    }
    return parts.join("");
}

// Only these schemes are known not to run code.
function trusted(address: string): boolean {
    const colon = address.find(":");
    if (colon === null) return true;
    const slash = address.find("/");
    if (slash !== null && slash < colon) return true;
    const scheme = address.slice(address.start, colon).lower();
    return scheme === "http" || scheme === "https" || scheme === "mailto";
}

function link(place: Link, value: Value): string {
    if (is<Safe<Url>>(value)) return encodeAddress(value.text, !place.query, false);
    const address = show(value);
    if (place.query) return encodeAddress(address, false, false);
    if (!place.started && !trusted(address)) return "#" + refused;
    return encodeAddress(address, true, false);
}

function programValue(value: Value): string {
    if (is<Safe<Script>>(value)) return value.text;
    const json = jsonOf(value);
    const first = json.start.code;
    // A space keeps a number or word apart from the script around it.
    if (first !== null && (first === '"'.code || first === "[".code || first === "{".code)) return json;
    return " " + json + " ";
}

function rule(value: Value): string {
    if (is<Safe<Style>>(value)) return value.text;
    const content = show(value);
    for (const code of content) {
        const safe = isLetter(code) || isDigit(code) || code === " ".code || code === "#".code
            || code === "%".code || code === ",".code || code === ".".code || code === "-".code
            || code === "_".code || code > "\x7f".code;
        if (!safe) return refused;
    }
    const folded = content.lower();
    if (folded.find("expression") !== null || folded.find("mozbinding") !== null) return refused;
    return content;
}

function withoutTags(content: string): string {
    let parts: string[] = [];
    let at = content.start;
    while (at < content.end) {
        const code = at.code;
        if (code === null) break;
        const end = code === "<".code ? scanElement(content, at) : null;
        if (end !== null) {
            at = end;
            continue;
        }
        const next = at.next() ?? content.end;
        parts.add(content.slice(at, next));
        at = next;
    }
    return parts.join("");
}

function attribute(place: Quoted, value: Value): string {
    const purpose: Purpose = place.purpose;
    const outer: Replacement = place.quote === 0 ? bare : text;
    if (is<Link>(purpose)) return rewrite(link(purpose, value), outer);
    if (is<Code>(purpose)) return rewrite(programValue(value), outer);
    if (is<Rules>(purpose)) return rewrite(rule(value), outer);
    if (is<Safe<Html>>(value)) {
        const inner: Replacement = (code: uint32): string | null => {
            if (code === "&".code) return null;
            return place.quote === 0 ? bare(code) : markup(code);
        };
        return rewrite(withoutTags(value.text), inner);
    }
    const content = show(value);
    return place.quote === 0 && content.isEmpty ? refused : rewrite(content, outer);
}

function attributeName(value: Value): string {
    if (is<Safe<Attribute>>(value)) return value.text;
    const name = show(value).lower();
    for (const code of name) {
        if (!isLetter(code) && !isDigit(code)) return refused;
    }
    return name.isEmpty ? refused : name;
}

export function escape(place: Place, value: Value): string {
    if (is<Outside>(place)) return show(value);
    if (is<Content>(place)) return is<Safe<Html>>(value) ? value.text : escapeText(show(value));
    if (is<PlainText>(place)) return is<Safe<Html>>(value) ? rewrite(value.text, markup) : escapeText(show(value));
    if (is<Quoted>(place)) return attribute(place, value);
    if (is<Tag>(place)) return attributeName(value);
    if (is<Program>(place)) return place.quote === 0 ? programValue(value) : rewrite(show(value), program);
    if (is<Comment>(place) || is<Note>(place)) return "";
    return rule(value);
}
