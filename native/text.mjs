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
export const concat = (first, second) => first + second;
export const upper = text => text.toUpperCase();
export const percentEncode = text => Array.from(Buffer.from(text, "utf8"), byte => "%" + byte.toString(16).padStart(2, "0")).join("");
export const compareText = (left, right) => Buffer.compare(Buffer.from(left, "utf8"), Buffer.from(right, "utf8"));
const collator = new Intl.Collator("en");
export const collate = (left, right) => collator.compare(left, right);
export const integerText = value => String(value);
export function toInteger(text) {
    if (!/^[+-]?(0x[0-9a-f_]+|0b[01_]+|0o[0-7_]+|[0-9][0-9_]*)$/i.test(text)) return null;
    const digits = text.replace(/^[+-]/, "").replaceAll("_", "");
    const size = BigInt(/^0[0-7]+$/.test(digits) ? "0o" + digits.slice(1) : digits);
    const value = text.startsWith("-") ? -size : size;
    return BigInt.asIntN(64, value) === value ? value : null;
}
export const toFloat = text => /^[+-]?([0-9][0-9_]*\.?[0-9_]*|\.[0-9]+)(e[+-]?[0-9]+)?$/i.test(text) ? Number(text.replaceAll("_", "")) : null;
// The spelling Go uses for a float: exponents have two digits.
export function floatText(value) {
    if (Number.isNaN(value)) return "NaN";
    if (!Number.isFinite(value)) return value > 0 ? "+Inf" : "-Inf";
    const size = Math.abs(value);
    if (size !== 0 && (size < 1e-4 || size >= 1e21)) return value.toExponential().replace(/e([+-])(\d)$/, "e$10$2");
    return Object.is(value, -0) ? "-0" : String(value);
}
export const byteLength = text => Buffer.byteLength(text, "utf8");
// Rounds a tie to the even digit, as Go does. toFixed rounds it up.
export function fixedText(value, digits) {
    const text = value.toFixed(Math.min(digits, 100));
    const exact = value.toFixed(Math.min(digits + 40, 100));
    const tie = exact.length > text.length + 1 && /^50*$/.test(exact.slice(digits === 0 ? exact.indexOf(".") + 1 : text.length));
    if (!tie || Number(text.at(-1)) % 2 === 0) return text;
    return exact.slice(0, digits === 0 ? exact.indexOf(".") : text.length);
}
