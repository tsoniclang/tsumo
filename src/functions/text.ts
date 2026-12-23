// The text functions that templates can call.
import { isDigit, isSpace, isWhite } from "../characters";
import { readInteger, writeFixed } from "../numbers";
import type { Operations } from "../template/operations";
import type { Arguments } from "../template/run";
import { jsonOf, putJson, putQuoted, putValue, show } from "../template/show";
import {
    Html, type Items, itemsOf, Named, Safe, type SafeText, type Table, type Value
} from "../template/value";

const flagPrefixPattern = /^\(\?([ims]+)\)/;
const goNamedGroupPattern = /\(\?P</;
const goStartPattern = /\\A/;
const goEndPattern = /\\z/;
const replacementPattern = /\$(?:(\$)|\{(\w+)\}|(\w+))/;

function patternBody(expression: string): string {
    let source = expression;
    const prefix = flagPrefixPattern.find(expression);
    if (prefix !== null && prefix.start === expression.start) source = expression.slice(prefix.end);
    return source.replaceAll(goNamedGroupPattern, "(?<")
        .replaceAll(goStartPattern, "^")
        .replaceAll(goEndPattern, "$");
}

function patternFlags(expression: string): string {
    const prefix = flagPrefixPattern.find(expression);
    if (prefix === null || !(prefix.start === expression.start)) return "";
    return prefix.group(1) ?? "";
}

function compilePattern(expression: string): RegExp {
    return new RegExp(patternBody(expression), patternFlags(expression));
}

function groupStartsAt(at: Position): boolean {
    const after = at.next();
    if (after === null) return true;
    const afterCode = after.code;
    if (afterCode === null) return true;
    if (afterCode !== "?".code) return true;
    const marker = after.next();
    if (marker === null) return false;
    const markerCode = marker.code;
    if (markerCode !== "<".code) return false;
    const first = marker.next();
    if (first === null) return false;
    const firstCode = first.code;
    return firstCode !== null && firstCode !== "=".code && firstCode !== "!".code;
}

function captureCount(source: string): uint32 {
    let count: uint32 = 0;
    let at = source.start;
    let inClass = false;
    while (at < source.end) {
        const code = at.code;
        if (code === null) break;
        if (code === "\\".code) {
            const next = at.next();
            if (next === null) break;
            const after = next.next();
            if (after === null) break;
            at = after;
            continue;
        }
        if (inClass) {
            if (code === "]".code) inClass = false;
        } else if (code === "[".code) {
            inClass = true;
        } else if (code === "(".code) {
            if (groupStartsAt(at)) count += 1;
        }
        const next = at.next();
        if (next === null) break;
        at = next;
    }
    return count;
}

function groupText(match: Match, name: string): string {
    const index = uint32.parse(name);
    if (index !== null) return match.group(index) ?? "";
    return match.group(name) ?? "";
}

function expandTemplate(template: string, match: Match): string {
    let output: string[] = [];
    let at = template.start;
    while (at < template.end) {
        const token = replacementPattern.find(template, at);
        if (token === null) break;
        output.add(template.slice(at, token.start));
        const dollar = token.group(1);
        if (dollar !== null) {
            output.add("$");
        } else {
            const name = token.group(2) ?? token.group(3) ?? "";
            output.add(groupText(match, name));
        }
        at = token.end;
    }
    output.add(template.slice(at));
    return output.join("");
}

export function characters(text: string): uint32 {
    return text.characterCount;
}

// The position of a character counted from the start.
function offsetOf(text: string, character: uint32): Position {
    let at = text.start;
    for (let i: uint32 = 0; i < character && at < text.end; i += 1) {
        const next = at.next();
        if (next === null) return at;
        at = next;
    }
    return at;
}

export function replaceText(text: string, part: string, other: string, most: int64): string {
    if (part.isEmpty) return text;
    let output: string[] = [];
    let start = text.start;
    let left = most;
    while (left !== 0) {
        const found = text.find(part, start);
        if (found === null) break;
        output.add(text.slice(start, found));
        output.add(other);
        const after = found.after(part);
        if (after === null) break;
        start = after;
        left -= 1;
    }
    output.add(text.slice(start));
    return output.join("");
}

function splitText(text: string, separator: string, most: int64): Value {
    let parts: Value[] = [];
    let start = text.start;
    let left = most;
    while (left !== 1 && start < text.end) {
        if (separator.isEmpty) {
            const end = start.next();
            if (end === null) break;
            if (end === text.end) break;
            parts.add(text.slice(start, end));
            start = end;
        } else {
            const found = text.find(separator, start);
            if (found === null) break;
            parts.add(text.slice(start, found));
            const after = found.after(separator);
            if (after === null) break;
            start = after;
        }
        left -= 1;
    }
    parts.add(text.slice(start));
    return itemsOf(move(parts));
}

// Removes the characters of a set from one or both ends.
function trimSet(text: string, set: string, front: boolean, back: boolean): string {
    let start = text.start;
    let end = text.end;
    while (front && start < end) {
        const next = start.next();
        if (next === null) break;
        if (!set.contains(text.slice(start, next))) break;
        start = next;
    }
    while (back && start < end) {
        const before = end.previous();
        if (before === null) break;
        if (!set.contains(text.slice(before, end))) break;
        end = before;
    }
    return text.slice(start, end);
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
    const code = end.code;
    if (code === null || !isWhite(code)) {
        let word = end;
        while (text.start < word) {
            const before = word.previous();
            if (before === null) break;
            const beforeCode = before.code;
            if (beforeCode !== null && isWhite(beforeCode)) break;
            word = before;
        }
        if (text.start < word) end = word;
    }
    while (text.start < end) {
        const before = end.previous();
        if (before === null) break;
        const beforeCode = before.code;
        if (beforeCode === null || !isWhite(beforeCode)) break;
        end = before;
    }
    const result = text.slice(text.start, end) + mark;
    if (safe) return new Safe<Html>(result);
    return result;
}

function isSmallWord(word: string): boolean {
    return word === "a" || word === "an" || word === "and" || word === "as" || word === "at"
        || word === "but" || word === "by" || word === "for" || word === "if" || word === "in"
        || word === "nor" || word === "of" || word === "on" || word === "or" || word === "per"
        || word === "the" || word === "to" || word === "vs" || word === "via" || word === "en"
        || word === "v";
}

export function firstUpper(text: string): string {
    if (text.isEmpty) return text;
    const end = text.start.next();
    if (end === null) return text;
    return text.slice(text.start, end).upper() + text.slice(end);
}

// Title case by the rules of the Associated Press, which Hugo uses.
export function titleCase(text: string): string {
    let output: string[] = [];
    let start = text.start;
    while (start < text.end) {
        let end = start;
        while (end < text.end) {
            const code = end.code;
            if (code === null) break;
            if (isWhite(code) || code === 45 || code === 47) break;
            const next = end.next();
            if (next === null) break;
            end = next;
        }
        const word = text.slice(start, end);
        const inner = !(start === text.start) && !(end === text.end) && isSmallWord(word.lower());
        output.add(inner ? word.lower() : firstUpper(word));
        if (end < text.end) {
            const next = end.next();
            if (next !== null) {
                output.add(text.slice(end, next));
                start = next;
            } else {
                start = end;
            }
        } else {
            start = end;
        }
    }
    return output.join("");
}

function ordinal(digits: string): string {
    const lastAt = digits.end.previous();
    if (lastAt === null) return digits + "th";
    const last = lastAt.code;
    if (last === null) return digits + "th";
    const beforeLastAt = lastAt.previous();
    let teen = false;
    if (beforeLastAt !== null) {
        const beforeCode = beforeLastAt.code;
        if (beforeCode !== null && beforeCode === 49) teen = true;
    }
    return digits + (teen ? "th" : last === 49 ? "st" : last === 50 ? "nd" : last === 51 ? "rd" : "th");
}

export function humanize(text: string): string {
    const number = readInteger(text);
    if (number !== null) return ordinal(text);
    let output: string[] = [];
    let at = text.start;
    while (at < text.end) {
        const next = at.next();
        if (next === null) break;
        const code = at.code;
        if (code === null) break;
        output.add(code === 45 || code === 95 ? " " : text.slice(at, next));
        at = next;
    }
    return firstUpper(output.join(""));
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
    return text.slice(offsetOf(text, uint32(start)), offsetOf(text, uint32(end)));
}

function between(input: mut<Arguments>): Value {
    const text = input.text(0);
    const size = characters(text);
    const start = input.size() > 1 ? input.size32(1) : uint32(0);
    const end = input.size() > 2 ? input.size32(2) : size;
    if (start > end || end > size) input.fail("the range is outside the text");
    return text.slice(offsetOf(text, start), offsetOf(text, end));
}

function countWords(text: string): uint32 {
    let words: uint32 = 0;
    let inside = false;
    let at = text.start;
    while (at < text.end) {
        const code = at.code;
        const white = code !== null && isSpace(code);
        if (!white && !inside) words += 1;
        inside = !white;
        const next = at.next();
        if (next === null) break;
        at = next;
    }
    return words;
}

function findAll(input: mut<Arguments>, whole: boolean): Value {
    const expression = input.text(0);
    const pattern = compilePattern(expression);
    const groupCount = captureCount(patternBody(expression));
    const text = input.text(1);
    const most = input.size() === 3 ? input.integer(2) : int64(-1);
    let results: Value[] = [];
    let start = text.start;
    while (most < 0 || int64(results.count) < most) {
        const match = pattern.find(text, start);
        if (match === null) break;
        if (whole) {
            results.add(match.text);
        } else {
            let parts: Value[] = [];
            for (let i: uint32 = 0; i < groupCount; i += 1) {
                const from = match.groupStart(i);
                const end = match.groupEnd(i);
                parts.add(from === null || end === null ? "" : text.slice(from, end));
            }
            results.add(itemsOf(move(parts)));
        }
        if (match.end === match.start) {
            const next = match.end.next();
            if (next === null) break;
            start = next;
        } else {
            start = match.end;
        }
    }
    return itemsOf(move(results));
}

function replacePattern(input: mut<Arguments>): Value {
    const pattern = compilePattern(input.text(0));
    const other = input.text(1);
    const text = input.text(2);
    let left = input.size() === 4 ? input.integer(3) : int64(-1);
    let output: string[] = [];
    let copied = text.start;
    let start = text.start;
    while (left !== 0) {
        const match = pattern.find(text, start);
        if (match === null) break;
        output.add(text.slice(copied, match.start));
        output.add(expandTemplate(other, match));
        copied = match.end;
        left -= 1;
        if (match.end === match.start) {
            const next = match.end.next();
            if (next === null) break;
            start = next;
        } else {
            start = match.end;
        }
    }
    output.add(text.slice(copied));
    return output.join("");
}

function putPadded(output: mut<string[]>, text: string, width: uint32, left: boolean, zeros: boolean): void {
    const size = characters(text);
    if (left) output.add(text);
    const first = text.start.code;
    const sign = zeros && first !== null && first === 45;
    if (sign) output.add("-");
    for (let i = size; i < width; i += 1) output.add(zeros && !left ? "0" : " ");
    if (!left) {
        if (sign) {
            const after = text.start.next();
            output.add(after === null ? "" : text.slice(after));
        } else {
            output.add(text);
        }
    }
}

function radix(value: int64, base: int64): string {
    if (value < 0) return "-" + radix(-value, base);
    const digit = uint32(value % base);
    const digits = "0123456789abcdef";
    const at = offsetOf(digits, digit);
    const next = at.next();
    const last = next === null ? digits.slice(at) : digits.slice(at, next);
    return value < base ? last : radix(value / base, base) + last;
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

function putVerb(output: mut<string[]>, value: Value, verb: uint32, digits: uint32 | null, wrong: string): void {
    if (verb === 118) {
        putValue(output, value);
        return;
    }
    if (verb === 84) {
        output.add(goName(value));
        return;
    }
    if (verb === 115 && !is<int64 | float64 | boolean>(value) && value !== null) {
        const text = show(value);
        output.add(digits === null ? text : text.slice(text.start, offsetOf(text, digits)));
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
            const base = verb === 100 ? 10 : verb === 111 ? 8 : verb === 98 ? 2 : 16;
            const text = radix(value, base);
            output.add(verb === 88 ? text.upper() : text);
            return;
        }
    }
    if (is<float64>(value)) {
        if (verb === 102 || verb === 70) {
            output.add(writeFixed(value, digits ?? 6));
            return;
        }
        if (verb === 103) {
            putValue(output, value);
            return;
        }
    }
    output.add("%!");
    output.add(wrong);
    output.add("(");
    output.add(goName(value));
    if (value !== null) {
        output.add("=");
        putValue(output, value);
    }
    output.add(")");
}

export function format(input: mut<Arguments>): string {
    const layout = input.text(0);
    let output: string[] = [];
    let next: uint32 = 1;
    let i = layout.start;
    while (i < layout.end) {
        const found = layout.find("%", i);
        const start = found ?? layout.end;
        output.add(layout.slice(i, start));
        if (start === layout.end) break;
        const afterPercent = start.next();
        if (afterPercent === null) break;
        i = afterPercent;
        const afterCode = i.code;
        if (afterCode !== null && afterCode === 37) {
            output.add("%");
            const nextChar = i.next();
            if (nextChar === null) break;
            i = nextChar;
            continue;
        }
        let left = false;
        let zeros = false;
        let plus = false;
        while (i < layout.end) {
            const flag = i.code;
            if (flag === null || (flag !== 45 && flag !== 48 && flag !== 43 && flag !== 35)) break;
            if (flag === 45) left = true;
            if (flag === 48) zeros = true;
            if (flag === 43) plus = true;
            const nextChar = i.next();
            if (nextChar === null) break;
            i = nextChar;
        }
        let width: uint32 = 0;
        while (i < layout.end) {
            const code = i.code;
            if (code === null || !isDigit(code)) break;
            width = width * 10 + code - 48;
            const nextChar = i.next();
            if (nextChar === null) break;
            i = nextChar;
        }
        let digits: uint32 | null = null;
        if (i < layout.end) {
            const dotCode = i.code;
            if (dotCode !== null && dotCode === 46) {
                const afterDot = i.next();
                if (afterDot !== null) {
                    i = afterDot;
                    let size: uint32 = 0;
                    while (i < layout.end) {
                        const code = i.code;
                        if (code === null || !isDigit(code)) break;
                        size = size * 10 + code - 48;
                        const nextChar = i.next();
                        if (nextChar === null) break;
                        i = nextChar;
                    }
                    digits = size;
                }
            }
        }
        if (i === layout.end) {
            output.add("%!(NOVERB)");
            break;
        }
        const verbEnd = i.next() ?? layout.end;
        const verb = layout.slice(i, verbEnd);
        const verbCode = i.code ?? 0;
        i = verbEnd;
        if (next >= input.size()) {
            output.add("%!");
            output.add(verb);
            output.add("(MISSING)");
            continue;
        }
        const value = input.at(next);
        next += 1;
        let part: string[] = [];
        if (plus && is<int64 | float64>(value)) {
            const shown = show(value);
            const firstCode = shown.start.code;
            if (firstCode === null || firstCode !== 45) part.add("+");
        }
        putVerb(part, value, verbCode, digits, verb);
        putPadded(output, part.join(""), width, left, zeros);
    }
    if (next < input.size()) {
        output.add("%!(EXTRA ");
        for (let extra = next; extra < input.size(); extra += 1) {
            if (extra !== next) output.add(", ");
            output.add(goName(input.at(extra)));
            output.add("=");
            putValue(output, input.at(extra));
        }
        output.add(")");
    }
    return output.join("");
}

// Adjacent values get a space between them unless one of them is text.
function printAll(input: mut<Arguments>, line: boolean): string {
    let output: string[] = [];
    for (let i: uint32 = 0; i < input.size(); i += 1) {
        const apart = i !== 0 && (line || (!is<string>(input.at(i - 1)) && !is<string>(input.at(i))));
        if (apart) output.add(" ");
        putValue(output, input.at(i));
    }
    if (line) output.add("\n");
    return output.join("");
}

export function joinAll(input: mut<Arguments>): string {
    let output: string[] = [];
    for (let i: uint32 = 0; i < input.size(); i += 1) output.add(input.text(i));
    return output.join("");
}

function jsonify(input: mut<Arguments>): Value {
    if (input.size() === 1) return new Safe<Html>(jsonOf(input.at(0)));
    const options = input.table(0);
    let output: string[] = [];
    const prefix = show(options.value.get("prefix"));
    const indent = show(options.value.get("indent"));
    putJson(output, input.at(1), prefix, indent, 0);
    return new Safe<Html>(output.join(""));
}

export function addText(operations: mut<Operations>, many: uint32): void {
    operations.add("lower strings.ToLower", 1, 1, (input: mut<Arguments>): Value => input.text(0).lower());
    operations.add("upper strings.ToUpper", 1, 1, (input: mut<Arguments>): Value => input.text(0).upper());
    operations.add("title strings.Title", 1, 1, (input: mut<Arguments>): Value => titleCase(input.text(0)));
    operations.add("strings.FirstUpper", 1, 1, (input: mut<Arguments>): Value => firstUpper(input.text(0)));
    operations.add("humanize inflect.Humanize", 1, 1, (input: mut<Arguments>): Value => humanize(input.text(0)));
    operations.add("replace strings.Replace", 3, 4, (input: mut<Arguments>): Value =>
        replaceText(
            input.text(0), input.text(1), input.text(2),
            input.size() === 4 ? input.integer(3) : int64(-1)
        ));
    operations.add("split strings.Split", 2, 3, (input: mut<Arguments>): Value =>
        splitText(input.text(0), input.text(1), input.size() === 3 ? input.integer(2) : int64(-1)));
    operations.add("trim strings.Trim", 2, 2, (input: mut<Arguments>): Value =>
        trimSet(input.text(0), input.text(1), true, true));
    operations.add("strings.TrimLeft", 2, 2, (input: mut<Arguments>): Value =>
        trimSet(input.text(1), input.text(0), true, false));
    operations.add("strings.TrimRight", 2, 2, (input: mut<Arguments>): Value =>
        trimSet(input.text(1), input.text(0), false, true));
    operations.add("strings.TrimSpace", 1, 1, (input: mut<Arguments>): Value =>
        trimSet(input.text(0), space, true, true));
    operations.add("chomp strings.Chomp", 1, 1, (input: mut<Arguments>): Value =>
        trimSet(input.text(0), "\r\n", false, true));
    operations.add("strings.TrimPrefix", 2, 2, (input: mut<Arguments>): Value => {
        const text = input.text(1);
        const after = text.start.after(input.text(0));
        return after === null ? text : text.slice(after);
    });
    operations.add("strings.TrimSuffix", 2, 2, (input: mut<Arguments>): Value => {
        const text = input.text(1);
        const suffix = input.text(0);
        if (!text.endsWith(suffix)) return text;
        const cut = characters(text) - characters(suffix);
        return text.slice(text.start, offsetOf(text, cut));
    });
    operations.add("hasPrefix strings.HasPrefix", 2, 2, (input: mut<Arguments>): Value =>
        input.text(0).startsWith(input.text(1)));
    operations.add("hasSuffix strings.HasSuffix", 2, 2, (input: mut<Arguments>): Value =>
        input.text(0).endsWith(input.text(1)));
    operations.add("strings.Contains", 2, 2, (input: mut<Arguments>): Value =>
        input.text(0).contains(input.text(1)));
    operations.add("strings.ContainsAny", 2, 2, (input: mut<Arguments>): Value => {
        const text = input.text(0);
        const set = input.text(1);
        let at = text.start;
        while (at < text.end) {
            const next = at.next();
            if (next === null) break;
            if (set.contains(text.slice(at, next))) return true;
            at = next;
        }
        return false;
    });
    operations.add("strings.Repeat", 2, 2, (input: mut<Arguments>): Value => {
        let output: string[] = [];
        for (let i = input.size32(0); i > 0; i -= 1) output.add(input.text(1));
        return output.join("");
    });
    operations.add("strings.Count", 2, 2, (input: mut<Arguments>): Value => {
        const parts = splitText(input.text(1), input.text(0), -1);
        if (!is<Shared<Items>>(parts)) return int64(0);
        return int64(parts.value.values.count) - 1;
    });
    operations.add("countrunes strings.CountRunes", 1, 1, (input: mut<Arguments>): Value => {
        const text = input.text(0);
        let size: int64 = 0;
        let at = text.start;
        while (at < text.end) {
            const code = at.code;
            if (code !== null && !isSpace(code)) size += 1;
            const next = at.next();
            if (next === null) break;
            at = next;
        }
        return size;
    });
    operations.add("strings.RuneCount", 1, 1, (input: mut<Arguments>): Value =>
        int64(characters(input.text(0))));
    operations.add("countwords strings.CountWords", 1, 1, (input: mut<Arguments>): Value =>
        int64(countWords(input.text(0))));
    operations.add("substr strings.Substr", 2, 3, substring);
    operations.add("slicestr strings.SliceString", 1, 3, between);
    operations.add("truncate strings.Truncate", 2, 3, truncate);
    operations.add("findRE strings.FindRE", 2, 3, (input: mut<Arguments>): Value => findAll(input, true));
    operations.add("findRESubmatch strings.FindRESubmatch", 2, 3, (input: mut<Arguments>): Value =>
        findAll(input, false));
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
