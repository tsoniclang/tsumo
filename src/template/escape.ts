import { isDigit, isLetter } from "../characters.js";
import { builder, codeAt, concat, find, finish, length, lower, percentEncode, put, slice, upper } from "../native/text.js";
import { scanElement } from "../markdown/scan.js";
import { Code, Comment, Content, Link, Note, Outside, type Place, PlainText, Program, type Purpose, Quoted, Rules, Tag } from "./place.js";
import { jsonOf, show } from "./show.js";
import type { Attribute, Html, Safe, Script, Style, Url, Value } from "./value.js";

// What an unsafe value becomes where no escape would make it safe.
const refused: string = "ZgotmplZ";

// The replacement for one code unit, or null to keep it.
type Replacement = (code: uint32) => string | null;

function rewrite(text: string, replacement: Replacement): string {
    let output = builder();
    let start: uint32 = 0;
    for (let i: uint32 = 0; i < length(text); i += 1) {
        const part = replacement(codeAt(text, i));
        if (part === null) continue;
        put(output, slice(text, start, i));
        put(output, part);
        start = i + 1;
    }
    if (start === 0) return text;
    put(output, slice(text, start, length(text)));
    return finish(output);
}

function markup(code: uint32): string | null {
    if (code === 34) return "&#34;";
    if (code === 39) return "&#39;";
    if (code === 43) return "&#43;";
    if (code === 60) return "&lt;";
    if (code === 62) return "&gt;";
    return code === 0 ? "\uFFFD" : null;
}

function text(code: uint32): string | null { return code === 38 ? "&amp;" : markup(code); }

// Without quotes, a space or an equals sign would also end the value.
function bare(code: uint32): string | null {
    if (code === 9) return "&#9;";
    if (code === 10) return "&#10;";
    if (code === 11) return "&#11;";
    if (code === 12) return "&#12;";
    if (code === 13) return "&#13;";
    if (code === 32) return "&#32;";
    if (code === 61) return "&#61;";
    if (code === 96) return "&#96;";
    return text(code);
}

function program(code: uint32): string | null {
    if (code === 34) return "\\u0022";
    if (code === 38) return "\\u0026";
    if (code === 39) return "\\u0027";
    if (code === 43) return "\\u002b";
    if (code === 47) return "\\/";
    if (code === 60) return "\\u003c";
    if (code === 62) return "\\u003e";
    if (code === 92) return "\\\\";
    if (code === 96) return "\\u0060";
    if (code === 9) return "\\t";
    if (code === 10) return "\\n";
    if (code === 12) return "\\f";
    if (code === 13) return "\\r";
    if (code === 0) return "\\u0000";
    if (code === 11) return "\\u000b";
    if (code === 0x2028) return "\\u2028";
    return code === 0x2029 ? "\\u2029" : null;
}

export function escapeText(value: string): string { return rewrite(value, text); }

function isUnreserved(code: uint32): boolean {
    return isLetter(code) || isDigit(code) || code === 45 || code === 46 || code === 95 || code === 126;
}

function isReserved(code: uint32): boolean {
    return code === 33 || code === 35 || code === 36 || code === 38 || (code >= 42 && code <= 44) || code === 47
        || code === 58 || code === 59 || code === 61 || code === 63 || code === 64 || code === 91 || code === 93;
}

function isHex(code: uint32): boolean { return isDigit(code) || (code >= 65 && code <= 70) || (code >= 97 && code <= 102); }

// Percent-encodes a whole address, or one part of a query.
export function encodeAddress(address: string, whole: boolean, capital: boolean): string {
    let output = builder();
    let i: uint32 = 0;
    while (i < length(address)) {
        const start = i;
        while (i < length(address) && (isUnreserved(codeAt(address, i)) || (whole && (isReserved(codeAt(address, i))
            || (codeAt(address, i) === 37 && isHex(codeAt(address, i + 1)) && isHex(codeAt(address, i + 2))))))) i += 1;
        put(output, slice(address, start, i));
        const unsafeStart = i;
        while (i < length(address) && !isUnreserved(codeAt(address, i)) && !(whole && (isReserved(codeAt(address, i))
            || (codeAt(address, i) === 37 && isHex(codeAt(address, i + 1)) && isHex(codeAt(address, i + 2)))))) i += 1;
        const encoded = percentEncode(slice(address, unsafeStart, i));
        put(output, capital ? upper(encoded) : encoded);
    }
    return finish(output);
}

// Only these schemes are known not to run code.
function trusted(address: string): boolean {
    const colon = find(address, ":", 0);
    if (colon === null) return true;
    const slash = find(address, "/", 0);
    if (slash !== null && slash < colon) return true;
    const scheme = lower(slice(address, 0, colon));
    return scheme === "http" || scheme === "https" || scheme === "mailto";
}

function link(place: Link, value: Value): string {
    if (is<Safe<Url>>(value)) return encodeAddress(value.text, !place.query, false);
    const address = show(value);
    if (place.query) return encodeAddress(address, false, false);
    if (!place.started && !trusted(address)) return concat("#", refused);
    return encodeAddress(address, true, false);
}

function programValue(value: Value): string {
    if (is<Safe<Script>>(value)) return value.text;
        const json = jsonOf(value);
    const first = codeAt(json, 0);
    // A space keeps a number or word apart from the script around it.
    return first === 34 || first === 91 || first === 123 ? json : concat(concat(" ", json), " ");
}

function rule(value: Value): string {
    if (is<Safe<Style>>(value)) return value.text;
    const content = show(value);
    for (let i: uint32 = 0; i < length(content); i += 1) {
        const code = codeAt(content, i);
        const safe = isLetter(code) || isDigit(code) || code === 32 || code === 35 || code === 37 || code === 44 || code === 46
            || code === 45 || code === 95 || code > 127;
        if (!safe) return refused;
    }
    const folded = lower(content);
    return find(folded, "expression", 0) !== null || find(folded, "mozbinding", 0) !== null ? refused : content;
}

function withoutTags(content: string): string {
    let output = builder();
    let i: uint32 = 0;
    while (i < length(content)) {
        const end = codeAt(content, i) === 60 ? scanElement(content, i) : null;
        if (end === null) put(output, slice(content, i, i + 1));
        i = end ?? i + 1;
    }
    return finish(output);
}

function attribute(place: Quoted, value: Value): string {
    const purpose: Purpose = place.purpose;
    const outer: Replacement = place.quote === 0 ? bare : text;
    if (is<Link>(purpose)) return rewrite(link(purpose, value), outer);
    if (is<Code>(purpose)) return rewrite(programValue(value), outer);
    if (is<Rules>(purpose)) return rewrite(rule(value), outer);
    if (is<Safe<Html>>(value)) {
        const inner: Replacement = (code: uint32): string | null => code === 38 ? null : place.quote === 0 ? bare(code) : markup(code);
        return rewrite(withoutTags(value.text), inner);
    }
    const content = show(value);
    return place.quote === 0 && length(content) === 0 ? refused : rewrite(content, outer);
}

function attributeName(value: Value): string {
    if (is<Safe<Attribute>>(value)) return value.text;
    const name = lower(show(value));
    for (let i: uint32 = 0; i < length(name); i += 1) if (!isLetter(codeAt(name, i)) && !isDigit(codeAt(name, i))) return refused;
    return length(name) === 0 ? refused : name;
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
