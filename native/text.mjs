import entities from "./entities.json" with { type: "json" };

// The last code unit is kept apart, so that reading it does not join the parts.
class Builder {
    text = "";
    last = 0;
}
export const length = text => text.length;
export const codeAt = (text, offset) => offset < text.length ? text.charCodeAt(offset) : 0;
export function slice(text, start, end) {
    if (start > end || end > text.length) throw new RangeError("Text range " + start + " to " + end);
    return text.slice(start, end);
}
export function find(text, part, start) {
    const position = text.indexOf(part, start);
    return position < 0 ? null : position;
}
export const startsAt = (text, part, start) => text.startsWith(part, start);
export const lower = text => text.toLowerCase();
export const builder = () => new Builder();
export function put(base, key, part) {
    if (part === "") return;
    base[key].text += part;
    base[key].last = part.charCodeAt(part.length - 1);
}
export const finish = output => output.text;
export const lastCode = output => output.last;
export function truncate(base, key, end) {
    const text = base[key].text.slice(0, end);
    base[key].text = text;
    base[key].last = end === 0 ? 0 : text.charCodeAt(text.length - 1);
}

export const foldLabel = text => text.trim().replace(/[ \t\r\n]+/g, " ").toLowerCase().toUpperCase();
export const encodeUrl = text => text.replace(/%(?![0-9a-fA-F]{2})|[^\w\-.!~*'();/?:@&=+$,#%]+/gu, part => encodeURIComponent(part));
export const clean = text => text.replace(/^\uFEFF/, "").replaceAll("\0", "\uFFFD");
export const scalar = code => code === 0 || code > 0x10ffff || (code >= 0xd800 && code < 0xe000) ? "\uFFFD" : String.fromCodePoint(code);
export const toNumber = text => Number(text);
export const numberText = value => String(value);
export const namedEntity = name => Object.hasOwn(entities, name) ? entities[name] : null;

function near(text, offset, before) {
    if (!before) return offset < text.length ? String.fromCodePoint(text.codePointAt(offset)) : "\n";
    if (offset === 0) return "\n";
    const low = text.charCodeAt(offset - 1);
    return low >= 0xdc00 && low < 0xe000 && offset > 1 ? text.slice(offset - 2, offset) : text[offset - 1];
}
export const isUnicodeSpace = (text, offset, before) => /[\s]/u.test(near(text, offset, before));
export const isPunctuation = (text, offset, before) => /[\p{P}\p{S}]/u.test(near(text, offset, before));
