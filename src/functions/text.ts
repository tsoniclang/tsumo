import type { Shared } from "tsonic/resources";
import { isDigit, isWhite } from "../characters.js";
import { append, count, createList } from "../native/list.js";
import { compile, groupEnd, groups, groupStart, replacement, search } from "../native/patterns.js";
import {
    type Builder, builder, codeAt, concat, find, finish, fixedText, isUnicodeSpace, length, lower, put, slice, startsAt, toInteger, upper,
} from "../native/text.js";
import type { Operations } from "../template/operations.js";
import type { Arguments } from "../template/run.js";
import { jsonOf, putJson, putQuoted, putValue, show } from "../template/show.js";
import { Html, type Items, itemsOf, Named, Safe, type SafeText, type Table, type Value } from "../template/value.js";

function isHighHalf(code: uint32): boolean { return code >= 0xd800 && code < 0xdc00; }

// The position after the character at a position.
function nextCharacter(text: string, position: uint32): uint32 { return isHighHalf(codeAt(text, position)) ? position + 2 : position + 1; }

export function characters(text: string): uint32 {
    let result: uint32 = 0;
    for (let i: uint32 = 0; i < length(text); i = nextCharacter(text, i)) result += 1;
    return result;
}

// The position of a character counted from the start.
function offsetOf(text: string, character: uint32): uint32 {
    let position: uint32 = 0;
    for (let i: uint32 = 0; i < character && position < length(text); i += 1) position = nextCharacter(text, position);
    return position;
}

function endsWith(text: string, part: string): boolean {
    return length(part) <= length(text) && startsAt(text, part, length(text) - length(part));
}

function contains(text: string, part: string): boolean { return find(text, part, 0) !== null; }

export function replaceText(text: string, part: string, other: string, most: int64): string {
    if (length(part) === 0) return text;
    let output = builder();
    let start: uint32 = 0;
    let left = most;
    while (left !== 0) {
        const found = find(text, part, start);
        if (found === null) break;
        put(output, slice(text, start, found));
        put(output, other);
        start = found + length(part);
        left -= 1;
    }
    put(output, slice(text, start, length(text)));
    return finish(output);
}

function splitText(text: string, separator: string, most: int64): Value {
    let parts = createList<Value>();
    let start: uint32 = 0;
    let left = most;
    while (left !== 1 && start <= length(text)) {
        if (length(separator) === 0) {
            const end = nextCharacter(text, start);
            if (end >= length(text)) break;
            append<Value>(parts, slice(text, start, end));
            start = end;
        } else {
            const found = find(text, separator, start);
            if (found === null) break;
            append<Value>(parts, slice(text, start, found));
            start = found + length(separator);
        }
        left -= 1;
    }
    append<Value>(parts, slice(text, start, length(text)));
    return itemsOf(move(parts));
}

// Removes the characters of a set from one or both ends.
function trimSet(text: string, set: string, front: boolean, back: boolean): string {
    let start: uint32 = 0;
    let end = length(text);
    while (front && start < end && contains(set, slice(text, start, nextCharacter(text, start)))) start = nextCharacter(text, start);
    while (back && end > start) {
        const code = codeAt(text, end - 1);
        const size = code >= 0xdc00 && code < 0xe000 && end - start > 1 ? uint32(2) : uint32(1);
        if (!contains(set, slice(text, end - size, end))) break;
        end -= size;
    }
    return slice(text, start, end);
}

const space: string = " \t\n\r\u000b\u000c\u00a0";

function truncate(input: mut<Arguments>): Value {
    const last = input.at(input.size() - 1);
    const text = show(last);
    const mark = input.size() === 3 ? input.text(1) : " …";
    const most = input.size32(0);
    const safe = is<Safe<Html>>(last);
    if (characters(text) <= most) return input.value(input.size() - 1);
    let end = offsetOf(text, most);
    // Cut between words if there is a space to cut at.
    if (!isWhite(codeAt(text, end))) {
        let word = end;
        while (word > 0 && !isWhite(codeAt(text, word - 1))) word -= 1;
        if (word > 0) end = word;
    }
    while (end > 0 && isWhite(codeAt(text, end - 1))) end -= 1;
    const result = concat(slice(text, 0, end), mark);
    if (safe) return new Safe<Html>(result);
    return result;
}

function isSmallWord(word: string): boolean {
    return word === "a" || word === "an" || word === "and" || word === "as" || word === "at" || word === "but" || word === "by"
        || word === "for" || word === "if" || word === "in" || word === "nor" || word === "of" || word === "on" || word === "or"
        || word === "per" || word === "the" || word === "to" || word === "vs" || word === "via" || word === "en" || word === "v";
}

export function firstUpper(text: string): string {
    if (length(text) === 0) return text;
    const end = nextCharacter(text, 0);
    return concat(upper(slice(text, 0, end)), slice(text, end, length(text)));
}

// Title case by the rules of the Associated Press, which Hugo uses.
export function titleCase(text: string): string {
    let output = builder();
    let start: uint32 = 0;
    while (start < length(text)) {
        let end = start;
        while (end < length(text) && !isWhite(codeAt(text, end)) && codeAt(text, end) !== 45 && codeAt(text, end) !== 47) end += 1;
        const word = slice(text, start, end);
        const inner = start !== 0 && end !== length(text) && isSmallWord(lower(word));
        put(output, inner ? lower(word) : firstUpper(word));
        if (end < length(text)) put(output, slice(text, end, end + 1));
        start = end + 1;
    }
    return finish(output);
}

function ordinal(digits: string): string {
    const last = codeAt(digits, length(digits) - 1);
    const teen = length(digits) > 1 && codeAt(digits, length(digits) - 2) === 49;
    return concat(digits, teen ? "th" : last === 49 ? "st" : last === 50 ? "nd" : last === 51 ? "rd" : "th");
}

export function humanize(text: string): string {
    const number = toInteger(text);
    if (number !== null) return ordinal(text);
    let output = builder();
    for (let i: uint32 = 0; i < length(text); i += 1) {
        const code = codeAt(text, i);
        put(output, code === 45 || code === 95 ? " " : slice(text, i, i + 1));
    }
    return firstUpper(finish(output));
}

function substring(input: mut<Arguments>): Value {
    const text = input.text(0);
    const size = int64(characters(text));
    let start = input.integer(1);
    if (start < 0) start = start + size;
    if (start < 0) start = 0;
    let end = size;
    if (input.size() === 3) {
        const wanted = input.integer(2);
        end = wanted < 0 ? size + wanted : start + wanted;
    }
    if (end > size) end = size;
    if (start >= end) return "";
    return slice(text, offsetOf(text, uint32(start)), offsetOf(text, uint32(end)));
}

function between(input: mut<Arguments>): Value {
    const text = input.text(0);
    const size = characters(text);
    const start = input.size() > 1 ? input.size32(1) : uint32(0);
    const end = input.size() > 2 ? input.size32(2) : size;
    if (start > end || end > size) input.fail("the range is outside the text");
    return slice(text, offsetOf(text, start), offsetOf(text, end));
}

function countWords(text: string): uint32 {
    let words: uint32 = 0;
    let inside = false;
    for (let i: uint32 = 0; i < length(text); i += 1) {
        const white = isUnicodeSpace(text, i, false);
        if (!white && !inside) words += 1;
        inside = !white;
    }
    return words;
}

function findAll(input: mut<Arguments>, whole: boolean): Value {
    const pattern = compile(input.text(0));
    const text = input.text(1);
    const most = input.size() === 3 ? input.integer(2) : int64(-1);
    let results = createList<Value>();
    let start: uint32 = 0;
    while ((most < 0 || int64(count(results)) < most) && start <= length(text) && search(pattern, text, start)) {
        const from = groupStart(pattern, 0) ?? 0;
        const end = groupEnd(pattern, 0) ?? 0;
        if (whole) append<Value>(results, slice(text, from, end));
        else {
            let parts = createList<Value>();
            for (let i: uint32 = 0; i < groups(pattern); i += 1) {
                append<Value>(parts, slice(text, groupStart(pattern, i) ?? 0, groupEnd(pattern, i) ?? 0));
            }
            append<Value>(results, itemsOf(move(parts)));
        }
        start = end === from ? nextCharacter(text, end) : end;
    }
    return itemsOf(move(results));
}

function replacePattern(input: mut<Arguments>): Value {
    const pattern = compile(input.text(0));
    const other = input.text(1);
    const text = input.text(2);
    let left = input.size() === 4 ? input.integer(3) : int64(-1);
    let output = builder();
    let copied: uint32 = 0;
    let start: uint32 = 0;
    while (left !== 0 && start <= length(text) && search(pattern, text, start)) {
        const from = groupStart(pattern, 0) ?? 0;
        const end = groupEnd(pattern, 0) ?? 0;
        put(output, slice(text, copied, from));
        put(output, replacement(pattern, text, other));
        copied = end;
        start = end === from ? nextCharacter(text, end) : end;
        left -= 1;
    }
    put(output, slice(text, copied, length(text)));
    return finish(output);
}

function putPadded(output: mut<Builder>, text: string, width: uint32, left: boolean, zeros: boolean): void {
    const size = characters(text);
    if (left) put(output, text);
    const sign = zeros && codeAt(text, 0) === 45;
    if (sign) put(output, "-");
    for (let i = size; i < width; i += 1) put(output, zeros && !left ? "0" : " ");
    if (!left) put(output, sign ? slice(text, 1, length(text)) : text);
}

function radix(value: int64, base: int64): string {
    if (value < 0) return concat("-", radix(-value, base));
    const digit = uint32(value % base);
    const last = slice("0123456789abcdef", digit, digit + 1);
    return value < base ? last : concat(radix(value / base, base), last);
}

function goName(value: Value): string {
    if (value === null) return "<nil>";
    if (is<boolean>(value)) return "bool";
    if (is<int64>(value)) return "int";
    if (is<float64>(value)) return "float64";
    if (is<string>(value)) return "string";
    if (is<SafeText>(value)) return "template.HTML";
    if (is<Shared<Items>>(value)) return "[]interface {}";
    if (is<Named>(value)) return "time.Month";
    return is<Shared<Table>>(value) ? "map[string]interface {}" : "time.Time";
}

function putVerb(output: mut<Builder>, value: Value, verb: uint32, digits: uint32 | null, wrong: string): void {
    if (verb === 118) {
        putValue(output, value);
        return;
    }
    if (verb === 84) {
        put(output, goName(value));
        return;
    }
    if (verb === 115 && !is<int64 | float64 | boolean>(value) && value !== null) {
        const text = show(value);
        put(output, digits === null ? text : slice(text, 0, offsetOf(text, digits)));
        return;
    }
    if (verb === 113 && is<string | SafeText>(value)) {
        putQuoted(output, show(value));
        return;
    }
    if (verb === 116 && is<boolean>(value)) {
        putValue(output, value);
        return;
    }
    if (is<Named>(value)) {
        putVerb(output, value.number, verb, digits, wrong);
        return;
    }
    if (is<int64>(value)) {
        if (verb === 100 || verb === 120 || verb === 88 || verb === 111 || verb === 98) {
            const text = radix(value, verb === 100 ? 10 : verb === 111 ? 8 : verb === 98 ? 2 : 16);
            put(output, verb === 88 ? upper(text) : text);
            return;
        }
    }
    if (is<float64>(value)) {
        if (verb === 102 || verb === 70) {
            put(output, fixedText(value, digits ?? 6));
            return;
        }
        if (verb === 103) {
            putValue(output, value);
            return;
        }
    }
    put(output, "%!");
    put(output, wrong);
    put(output, "(");
    put(output, goName(value));
    if (value !== null) {
        put(output, "=");
        putValue(output, value);
    }
    put(output, ")");
}

export function format(input: mut<Arguments>): string {
    const layout = input.text(0);
    let output = builder();
    let next: uint32 = 1;
    let i: uint32 = 0;
    while (i < length(layout)) {
        const start = find(layout, "%", i) ?? length(layout);
        put(output, slice(layout, i, start));
        if (start === length(layout)) break;
        i = start + 1;
        if (codeAt(layout, i) === 37) {
            put(output, "%");
            i += 1;
            continue;
        }
        let left = false;
        let zeros = false;
        let plus = false;
        while (codeAt(layout, i) === 45 || codeAt(layout, i) === 48 || codeAt(layout, i) === 43 || codeAt(layout, i) === 35) {
            if (codeAt(layout, i) === 45) left = true;
            if (codeAt(layout, i) === 48) zeros = true;
            if (codeAt(layout, i) === 43) plus = true;
            i += 1;
        }
        let width: uint32 = 0;
        while (isDigit(codeAt(layout, i))) {
            width = width * 10 + codeAt(layout, i) - 48;
            i += 1;
        }
        let digits: uint32 | null = null;
        if (codeAt(layout, i) === 46) {
            i += 1;
            let size: uint32 = 0;
            while (isDigit(codeAt(layout, i))) {
                size = size * 10 + codeAt(layout, i) - 48;
                i += 1;
            }
            digits = size;
        }
        if (i === length(layout)) {
            put(output, "%!(NOVERB)");
            break;
        }
        const verb = slice(layout, i, i + 1);
        i += 1;
        if (next >= input.size()) {
            put(output, "%!");
            put(output, verb);
            put(output, "(MISSING)");
            continue;
        }
        const value = input.at(next);
        next += 1;
        let part = builder();
        if (plus && is<int64 | float64>(value) && codeAt(show(value), 0) !== 45) put(part, "+");
        putVerb(part, value, codeAt(verb, 0), digits, verb);
        putPadded(output, finish(part), width, left, zeros);
    }
    if (next < input.size()) {
        put(output, "%!(EXTRA ");
        for (let extra = next; extra < input.size(); extra += 1) {
            if (extra !== next) put(output, ", ");
            put(output, goName(input.at(extra)));
            put(output, "=");
            putValue(output, input.at(extra));
        }
        put(output, ")");
    }
    return finish(output);
}

// Adjacent values get a space between them unless one of them is text.
function printAll(input: mut<Arguments>, line: boolean): string {
    let output = builder();
    for (let i: uint32 = 0; i < input.size(); i += 1) {
        const apart = i !== 0 && (line || (!is<string>(input.at(i - 1)) && !is<string>(input.at(i))));
        if (apart) put(output, " ");
        putValue(output, input.at(i));
    }
    if (line) put(output, "\n");
    return finish(output);
}

export function joinAll(input: mut<Arguments>): string {
    let output = builder();
    for (let i: uint32 = 0; i < input.size(); i += 1) put(output, input.text(i));
    return finish(output);
}

function jsonify(input: mut<Arguments>): Value {
    if (input.size() === 1) return new Safe<Html>(jsonOf(input.at(0)));
    const options = input.table(0);
    let output = builder();
    putJson(output, input.at(1), show(options.value.get("prefix")), show(options.value.get("indent")), 0);
    return new Safe<Html>(finish(output));
}

export function addText(operations: mut<Operations>, many: uint32): void {
    operations.add("lower strings.ToLower", 1, 1, (input: mut<Arguments>): Value => lower(input.text(0)));
    operations.add("upper strings.ToUpper", 1, 1, (input: mut<Arguments>): Value => upper(input.text(0)));
    operations.add("title strings.Title", 1, 1, (input: mut<Arguments>): Value => titleCase(input.text(0)));
    operations.add("strings.FirstUpper", 1, 1, (input: mut<Arguments>): Value => firstUpper(input.text(0)));
    operations.add("humanize inflect.Humanize", 1, 1, (input: mut<Arguments>): Value => humanize(input.text(0)));
    operations.add("replace strings.Replace", 3, 4, (input: mut<Arguments>): Value =>
        replaceText(input.text(0), input.text(1), input.text(2), input.size() === 4 ? input.integer(3) : int64(-1)));
    operations.add("split strings.Split", 2, 3, (input: mut<Arguments>): Value =>
        splitText(input.text(0), input.text(1), input.size() === 3 ? input.integer(2) : int64(-1)));
    operations.add("trim strings.Trim", 2, 2, (input: mut<Arguments>): Value => trimSet(input.text(0), input.text(1), true, true));
    operations.add("strings.TrimLeft", 2, 2, (input: mut<Arguments>): Value => trimSet(input.text(1), input.text(0), true, false));
    operations.add("strings.TrimRight", 2, 2, (input: mut<Arguments>): Value => trimSet(input.text(1), input.text(0), false, true));
    operations.add("strings.TrimSpace", 1, 1, (input: mut<Arguments>): Value => trimSet(input.text(0), space, true, true));
    operations.add("chomp strings.Chomp", 1, 1, (input: mut<Arguments>): Value => trimSet(input.text(0), "\r\n", false, true));
    operations.add("strings.TrimPrefix", 2, 2, (input: mut<Arguments>): Value => {
        const text = input.text(1);
        return startsAt(text, input.text(0), 0) ? slice(text, length(input.text(0)), length(text)) : text;
    });
    operations.add("strings.TrimSuffix", 2, 2, (input: mut<Arguments>): Value => {
        const text = input.text(1);
        return endsWith(text, input.text(0)) ? slice(text, 0, length(text) - length(input.text(0))) : text;
    });
    operations.add("hasPrefix strings.HasPrefix", 2, 2, (input: mut<Arguments>): Value => startsAt(input.text(0), input.text(1), 0));
    operations.add("hasSuffix strings.HasSuffix", 2, 2, (input: mut<Arguments>): Value => endsWith(input.text(0), input.text(1)));
    operations.add("strings.Contains", 2, 2, (input: mut<Arguments>): Value => contains(input.text(0), input.text(1)));
    operations.add("strings.ContainsAny", 2, 2, (input: mut<Arguments>): Value => {
        const text = input.text(0);
        for (let i: uint32 = 0; i < length(text); i = nextCharacter(text, i)) if (contains(input.text(1), slice(text, i, nextCharacter(text, i)))) return true;
        return false;
    });
    operations.add("strings.Repeat", 2, 2, (input: mut<Arguments>): Value => {
        let output = builder();
        for (let i = input.size32(0); i > 0; i -= 1) put(output, input.text(1));
        return finish(output);
    });
    operations.add("strings.Count", 2, 2, (input: mut<Arguments>): Value => {
        const parts = splitText(input.text(1), input.text(0), -1);
        return is<Shared<Items>>(parts) ? int64(count(parts.value.values)) - 1 : int64(0);
    });
    operations.add("countrunes strings.CountRunes", 1, 1, (input: mut<Arguments>): Value => {
        const text = input.text(0);
        let size: int64 = 0;
        for (let i: uint32 = 0; i < length(text); i = nextCharacter(text, i)) if (!isUnicodeSpace(text, i, false)) size += 1;
        return size;
    });
    operations.add("strings.RuneCount", 1, 1, (input: mut<Arguments>): Value => int64(characters(input.text(0))));
    operations.add("countwords strings.CountWords", 1, 1, (input: mut<Arguments>): Value => int64(countWords(input.text(0))));
    operations.add("substr strings.Substr", 2, 3, substring);
    operations.add("slicestr strings.SliceString", 1, 3, between);
    operations.add("truncate strings.Truncate", 2, 3, truncate);
    operations.add("findRE strings.FindRE", 2, 3, (input: mut<Arguments>): Value => findAll(input, true));
    operations.add("findRESubmatch strings.FindRESubmatch", 2, 3, (input: mut<Arguments>): Value => findAll(input, false));
    operations.add("replaceRE strings.ReplaceRE", 3, 4, replacePattern);
    operations.add("printf fmt.Printf", 1, many, (input: mut<Arguments>): Value => format(input));
    operations.add("print fmt.Print", 0, many, (input: mut<Arguments>): Value => printAll(input, false));
    operations.add("println fmt.Println", 0, many, (input: mut<Arguments>): Value => printAll(input, true));
    operations.add("errorf fmt.Errorf", 1, many, (input: mut<Arguments>): Value => {
        const message = format(input);
        input.fail(message);
    });
    operations.add("jsonify encoding.Jsonify", 1, 2, jsonify);
    operations.add("string cast.ToString", 1, 1, (input: mut<Arguments>): Value => input.text(0));
    operations.add("int cast.ToInt", 1, 1, (input: mut<Arguments>): Value => input.integer(0));
    operations.add("float cast.ToFloat", 1, 1, (input: mut<Arguments>): Value => {
        const number = input.number(0);
        return is<int64>(number) ? float64(number) : number;
    });
}
