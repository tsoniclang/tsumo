// The text functions that templates can call.
import { characters, isSpace, isWhite, offsetOf } from "../text/characters";
import { readInteger } from "../text/numbers";
import { Entry, type Operations } from "../values/operations";
import type { Arguments } from "../values/arguments";
import { argumentText, jsonOf, putJson, show } from "../format/show";
import { Html, type Items, itemsOf, Safe, type Value } from "../values/value";
import { findAll, replacePattern } from "./expressions";
import { format, printAll } from "./format";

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
    const mark = input.size() === 3 ? argumentText(input, 1) : " …";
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
            if (isWhite(code) || code === "-".code || code === "/".code) break;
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
        if (beforeCode !== null && beforeCode === "1".code) teen = true;
    }
    return digits + (teen ? "th" : last === "1".code ? "st" : last === "2".code ? "nd" : last === "3".code ? "rd" : "th");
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
        output.add(code === "-".code || code === "_".code ? " " : text.slice(at, next));
        at = next;
    }
    return firstUpper(output.join(""));
}

function substring(input: mut<Arguments>): Value {
    const text = argumentText(input, 0);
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
    const text = argumentText(input, 0);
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
    operations.entries.add(new Entry("lower strings.ToLower", 1, 1, (input: mut<Arguments>): Value => argumentText(input, 0).lower()));
    operations.entries.add(new Entry("upper strings.ToUpper", 1, 1, (input: mut<Arguments>): Value => argumentText(input, 0).upper()));
    operations.entries.add(new Entry("title strings.Title", 1, 1, (input: mut<Arguments>): Value => titleCase(argumentText(input, 0))));
    operations.entries.add(new Entry("strings.FirstUpper", 1, 1, (input: mut<Arguments>): Value => firstUpper(argumentText(input, 0))));
    operations.entries.add(new Entry("humanize inflect.Humanize", 1, 1, (input: mut<Arguments>): Value => humanize(argumentText(input, 0))));
    operations.entries.add(new Entry("replace strings.Replace", 3, 4, (input: mut<Arguments>): Value =>
        replaceText(
            argumentText(input, 0), argumentText(input, 1), argumentText(input, 2),
            input.size() === 4 ? input.integer(3) : int64(-1)
        )));
    operations.entries.add(new Entry("split strings.Split", 2, 3, (input: mut<Arguments>): Value =>
        splitText(argumentText(input, 0), argumentText(input, 1), input.size() === 3 ? input.integer(2) : int64(-1))));
    operations.entries.add(new Entry("trim strings.Trim", 2, 2, (input: mut<Arguments>): Value =>
        trimSet(argumentText(input, 0), argumentText(input, 1), true, true)));
    operations.entries.add(new Entry("strings.TrimLeft", 2, 2, (input: mut<Arguments>): Value =>
        trimSet(argumentText(input, 1), argumentText(input, 0), true, false)));
    operations.entries.add(new Entry("strings.TrimRight", 2, 2, (input: mut<Arguments>): Value =>
        trimSet(argumentText(input, 1), argumentText(input, 0), false, true)));
    operations.entries.add(new Entry("strings.TrimSpace", 1, 1, (input: mut<Arguments>): Value =>
        trimSet(argumentText(input, 0), space, true, true)));
    operations.entries.add(new Entry("chomp strings.Chomp", 1, 1, (input: mut<Arguments>): Value =>
        trimSet(argumentText(input, 0), "\r\n", false, true)));
    operations.entries.add(new Entry("strings.TrimPrefix", 2, 2, (input: mut<Arguments>): Value => {
        const text = argumentText(input, 1);
        const after = text.start.after(argumentText(input, 0));
        return after === null ? text : text.slice(after);
    }));
    operations.entries.add(new Entry("strings.TrimSuffix", 2, 2, (input: mut<Arguments>): Value => {
        const text = argumentText(input, 1);
        const suffix = argumentText(input, 0);
        if (!text.endsWith(suffix)) return text;
        const cut = characters(text) - characters(suffix);
        return text.slice(text.start, offsetOf(text, cut));
    }));
    addSearches(operations);
    addFormats(operations, many);
}

function addSearches(operations: mut<Operations>): void {
    operations.entries.add(new Entry("hasPrefix strings.HasPrefix", 2, 2, (input: mut<Arguments>): Value =>
        argumentText(input, 0).startsWith(argumentText(input, 1))));
    operations.entries.add(new Entry("hasSuffix strings.HasSuffix", 2, 2, (input: mut<Arguments>): Value =>
        argumentText(input, 0).endsWith(argumentText(input, 1))));
    operations.entries.add(new Entry("strings.Contains", 2, 2, (input: mut<Arguments>): Value =>
        argumentText(input, 0).contains(argumentText(input, 1))));
    operations.entries.add(new Entry("strings.ContainsAny", 2, 2, (input: mut<Arguments>): Value => {
        const text = argumentText(input, 0);
        const set = argumentText(input, 1);
        let at = text.start;
        while (at < text.end) {
            const next = at.next();
            if (next === null) break;
            if (set.contains(text.slice(at, next))) return true;
            at = next;
        }
        return false;
    }));
    operations.entries.add(new Entry("strings.Repeat", 2, 2, (input: mut<Arguments>): Value => {
        let output: string[] = [];
        for (let i = input.size32(0); i > 0; i -= 1) output.add(argumentText(input, 1));
        return output.join("");
    }));
    operations.entries.add(new Entry("strings.Count", 2, 2, (input: mut<Arguments>): Value => {
        const parts = splitText(argumentText(input, 1), argumentText(input, 0), -1);
        if (!is<Shared<Items>>(parts)) return int64(0);
        return int64(parts.value.values.count) - 1;
    }));
    operations.entries.add(new Entry("countrunes strings.CountRunes", 1, 1, (input: mut<Arguments>): Value => {
        const text = argumentText(input, 0);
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
    }));
    operations.entries.add(new Entry("strings.RuneCount", 1, 1, (input: mut<Arguments>): Value =>
        int64(characters(argumentText(input, 0)))));
    operations.entries.add(new Entry("countwords strings.CountWords", 1, 1, (input: mut<Arguments>): Value =>
        int64(countWords(argumentText(input, 0)))));
    operations.entries.add(new Entry("substr strings.Substr", 2, 3, substring));
    operations.entries.add(new Entry("slicestr strings.SliceString", 1, 3, between));
    operations.entries.add(new Entry("truncate strings.Truncate", 2, 3, truncate));
    operations.entries.add(new Entry("findRE strings.FindRE", 2, 3, (input: mut<Arguments>): Value => findAll(input, true)));
    operations.entries.add(new Entry("findRESubmatch strings.FindRESubmatch", 2, 3, (input: mut<Arguments>): Value =>
        findAll(input, false)));
    operations.entries.add(new Entry("replaceRE strings.ReplaceRE", 3, 4, replacePattern));
}

function addFormats(operations: mut<Operations>, many: uint32): void {
    operations.entries.add(new Entry("printf fmt.Printf", 1, many, (input: mut<Arguments>): Value => format(input)));
    operations.entries.add(new Entry("print fmt.Print", 0, many, (input: mut<Arguments>): Value => printAll(input, false)));
    operations.entries.add(new Entry("println fmt.Println", 0, many, (input: mut<Arguments>): Value => printAll(input, true)));
    operations.entries.add(new Entry("errorf fmt.Errorf", 1, many, (input: mut<Arguments>): Value => {
        const message = format(input);
        input.fail(message);
    }));
    operations.entries.add(new Entry("jsonify encoding.Jsonify", 1, 2, jsonify));
    operations.entries.add(new Entry("string cast.ToString", 1, 1, (input: mut<Arguments>): Value => argumentText(input, 0)));
    operations.entries.add(new Entry("int cast.ToInt", 1, 1, (input: mut<Arguments>): Value => input.integer(0)));
    operations.entries.add(new Entry("float cast.ToFloat", 1, 1, (input: mut<Arguments>): Value => {
        const number = input.number(0);
        return is<int64>(number) ? float64(number) : number;
    }));
}
