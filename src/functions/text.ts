import { Operations } from "../template/operations.ts";
import { Arguments } from "../template/run.ts";
import { Value, SafeText, Items, itemsOf, truth } from "../template/value.ts";
import { show, jsonOf } from "../template/show.ts";
import { isDigit, isWhite, isSpace } from "../characters.ts";

function textResult(text: string): Value {
    return SafeText(text);
}

function isUpperCode(code: uint32): bool {
    return code >= 65 && code <= 90;
}

function isLowerCode(code: uint32): bool {
    return code >= 97 && code <= 122;
}

function isLetterCode(code: uint32): bool {
    return isUpperCode(code) || isLowerCode(code) || code >= 128;
}

function isWordCode(code: uint32): bool {
    return isLetterCode(code) || isDigit(code) || code === 39;
}

function isSpaceCode(code: uint32): bool {
    return isSpace(code) || isWhite(code);
}

function isSmallWord(word: string): bool {
    if (word === "a") { return true; }
    if (word === "an") { return true; }
    if (word === "and") { return true; }
    if (word === "at") { return true; }
    if (word === "but") { return true; }
    if (word === "by") { return true; }
    if (word === "for") { return true; }
    if (word === "in") { return true; }
    if (word === "nor") { return true; }
    if (word === "of") { return true; }
    if (word === "on") { return true; }
    if (word === "or") { return true; }
    if (word === "per") { return true; }
    if (word === "so") { return true; }
    if (word === "the") { return true; }
    if (word === "to") { return true; }
    if (word === "up") { return true; }
    if (word === "via") { return true; }
    if (word === "yet") { return true; }
    return false;
}

function nextWordStart(text: string, from: Position): Position {
    let count: uint32 = text.characterCount();
    let index: Position = from;
    while (index < count) {
        if (isWordCode(text.code(index))) {
            return index;
        }
        index = index + 1;
    }
    return -1;
}

function firstUpperText(text: string): string {
    let count: uint32 = text.characterCount();
    if (count === 0) {
        return text;
    }
    return text.slice(0, 1).upper() + text.slice(1, count);
}

function titleCaseText(text: string): string {
    let count: uint32 = text.characterCount();
    let output = "";
    let index: Position = 0;
    let seen: bool = false;
    while (index < count) {
        let code = text.code(index);
        if (isWordCode(code)) {
            let end: Position = index;
            while (end < count && isWordCode(text.code(end))) {
                end = end + 1;
            }
            let word = text.slice(index, end);
            let lower = word.lower();
            let next = nextWordStart(text, end);
            let lastWord = next < 0;
            if (seen && !lastWord && isSmallWord(lower)) {
                output = output + lower;
            } else {
                output = output + lower.slice(0, 1).upper() + lower.slice(1, lower.characterCount());
            }
            seen = true;
            index = end;
        } else {
            output = output + text.slice(index, index + 1);
            index = index + 1;
        }
    }
    return output;
}

function humanizeText(text: string): string {
    let output = "";
    let count: uint32 = text.characterCount();
    let index: Position = 0;
    while (index < count) {
        let code = text.code(index);
        let ch = text.slice(index, index + 1);
        if (code === 95 || code === 45) {
            output = output + " ";
        } else if (isUpperCode(code)) {
            if (index > 0) {
                let prev = text.code(index - 1);
                if (isLowerCode(prev) || isDigit(prev)) {
                    output = output + " ";
                } else if (isUpperCode(prev) && index + 1 < count && isLowerCode(text.code(index + 1))) {
                    output = output + " ";
                }
            }
            output = output + ch.lower();
        } else {
            output = output + ch;
        }
        index = index + 1;
    }
    return firstUpperText(output.trim());
}

function trimStartText(text: string): string {
    let total: uint32 = text.characterCount();
    let start: Position = 0;
    while (start < total) {
        if (!isSpaceCode(text.code(start))) {
            break;
        }
        start = start + 1;
    }
    return text.slice(start, total);
}

function trimEndText(text: string): string {
    let end: Position = text.characterCount();
    while (end > 0) {
        if (!isSpaceCode(text.code(end - 1))) {
            break;
        }
        end = end - 1;
    }
    return text.slice(0, end);
}

function trimSetText(text: string, set: string): string {
    let start: Position = 0;
    let end: Position = text.characterCount();
    while (start < end) {
        let ch = text.slice(start, start + 1);
        if (!set.contains(ch)) {
            break;
        }
        start = start + 1;
    }
    while (end > start) {
        let ch = text.slice(end - 1, end);
        if (!set.contains(ch)) {
            break;
        }
        end = end - 1;
    }
    return text.slice(start, end);
}

function truncateText(text: string, limit: uint32, suffix: string): string {
    let total: uint32 = text.characterCount();
    if (total <= limit) {
        return text;
    }
    let suffixCount: uint32 = suffix.characterCount();
    if (suffixCount >= limit) {
        return suffix.slice(0, limit);
    }
    let keep: uint32 = limit - suffixCount;
    return text.slice(0, keep) + suffix;
}

function replaceTextValue(text: string, findText: string, replacement: string, limit: uint32, limited: bool): string {
    let findCount: uint32 = findText.characterCount();
    if (findCount === 0) {
        return text;
    }
    if (limited && limit === 0) {
        return text;
    }
    let total: uint32 = text.characterCount();
    let position: Position = 0;
    let replaced: uint32 = 0;
    let output = "";
    while (position < total) {
        if (limited && replaced >= limit) {
            break;
        }
        let rest = text.slice(position, total);
        let found = rest.find(findText);
        if (found < 0) {
            break;
        }
        let at: Position = position + found;
        output = output + text.slice(position, at) + replacement;
        position = at + findCount;
        replaced = replaced + 1;
    }
    output = output + text.slice(position, total);
    return output;
}

function splitTextValue(text: string, separator: string, limit: uint32, limited: bool): Value {
    let values: Value[] = [];
    if (limited && limit === 0) {
        return itemsOf(values);
    }
    let total: uint32 = text.characterCount();
    let separatorCount: uint32 = separator.characterCount();
    if (separatorCount === 0) {
        let index: Position = 0;
        let count: uint32 = 0;
        while (index < total) {
            if (limited && count >= limit) {
                break;
            }
            values.add(textResult(text.slice(index, index + 1)));
            index = index + 1;
            count = count + 1;
        }
        return itemsOf(values);
    }
    let position: Position = 0;
    let done: bool = false;
    while (position <= total) {
        if (limited && values.size() >= limit) {
            break;
        }
        let rest = text.slice(position, total);
        let found = rest.find(separator);
        if (found < 0) {
            values.add(textResult(text.slice(position, total)));
            done = true;
            break;
        }
        let at: Position = position + found;
        values.add(textResult(text.slice(position, at)));
        position = at + separatorCount;
    }
    if (!done && (!limited || values.size() < limit)) {
        values.add(textResult(text.slice(position, total)));
    }
    return itemsOf(values);
}

function findLastText(text: string, needle: string): Position {
    let total: uint32 = text.characterCount();
    let needleCount: uint32 = needle.characterCount();
    if (needleCount === 0) {
        return total;
    }
    if (needleCount > total) {
        return -1;
    }
    let start: Position = total - needleCount;
    while (start >= 0) {
        if (text.slice(start, start + needleCount) === needle) {
            return start;
        }
        start = start - 1;
    }
    return -1;
}

function regexReplaceText(text: string, pattern: RegExp, replacement: string): string {
    let matches = pattern.findAll(text);
    if (matches.size() === 0) {
        return text;
    }
    let total: uint32 = text.characterCount();
    let last: Position = 0;
    let output = "";
    let index: uint32 = 0;
    while (index < matches.size()) {
        let item = matches.at(index);
        output = output + text.slice(last, item.start) + replacement;
        last = item.end;
        index = index + 1;
    }
    output = output + text.slice(last, total);
    return output;
}

function regexSplitValue(text: string, pattern: RegExp): Value {
    let values: Value[] = [];
    let total: uint32 = text.characterCount();
    let matches = pattern.findAll(text);
    let last: Position = 0;
    let index: uint32 = 0;
    while (index < matches.size()) {
        let item = matches.at(index);
        values.add(textResult(text.slice(last, item.start)));
        last = item.end;
        index = index + 1;
    }
    values.add(textResult(text.slice(last, total)));
    return itemsOf(values);
}

function parseCount(text: string): uint32 {
    let value: uint32 = 0;
    let saw: bool = false;
    let index: Position = 0;
    let total: uint32 = text.characterCount();
    while (index < total) {
        let code = text.code(index);
        if (!isDigit(code)) {
            break;
        }
        saw = true;
        value = value * 10 + (code - 48);
        index = index + 1;
    }
    if (!saw) {
        return 4294967295;
    }
    return value;
}

function formatText(template: string, args: Value[]): string {
    let output = "";
    let total: uint32 = template.characterCount();
    let index: Position = 0;
    let automatic: uint32 = 0;
    while (index < total) {
        let ch = template.slice(index, index + 1);
        if (ch === "{") {
            if (index + 1 < total && template.slice(index + 1, index + 2) === "{") {
                output = output + "{";
                index = index + 2;
                continue;
            }
            let end: Position = index + 1;
            let token = "";
            while (end < total) {
                let current = template.slice(end, end + 1);
                if (current === "}") {
                    break;
                }
                token = token + current;
                end = end + 1;
            }
            if (end < total) {
                let argument: uint32 = automatic;
                if (token.characterCount() > 0) {
                    argument = parseCount(token);
                } else {
                    automatic = automatic + 1;
                }
                if (argument < args.size()) {
                    output = output + show(args.at(argument));
                }
                index = end + 1;
            } else {
                output = output + ch;
                index = index + 1;
            }
        } else if (ch === "}" && index + 1 < total && template.slice(index + 1, index + 2) === "}") {
            output = output + "}";
            index = index + 2;
        } else {
            output = output + ch;
            index = index + 1;
        }
    }
    return output;
}

function printfText(template: string, args: Value[]): string {
    let output = "";
    let total: uint32 = template.characterCount();
    let index: Position = 0;
    let next: uint32 = 0;
    while (index < total) {
        let ch = template.slice(index, index + 1);
        if (ch === "%" && index + 1 < total) {
            let spec = template.slice(index + 1, index + 2);
            if (spec === "%") {
                output = output + "%";
                index = index + 2;
            } else if (spec === "s" || spec === "d" || spec === "i" || spec === "f" || spec === "q") {
                if (next < args.size()) {
                    let value = args.at(next);
                    if (spec === "q") {
                        output = output + jsonOf(value);
                    } else {
                        output = output + show(value);
                    }
                    next = next + 1;
                }
                index = index + 2;
            } else {
                output = output + ch;
                index = index + 1;
            }
        } else {
            output = output + ch;
            index = index + 1;
        }
    }
    return output;
}

function joinList(list: Items, separator: string): string {
    let output = "";
    let index: uint32 = 0;
    while (index < list.size()) {
        if (index > 0) {
            output = output + separator;
        }
        output = output + show(list.at(index));
        index = index + 1;
    }
    return output;
}

export function characters(input: mut<Arguments>): Value {
    let text = input.text(0);
    let values: Value[] = [];
    let total: uint32 = text.characterCount();
    let index: Position = 0;
    while (index < total) {
        values.add(textResult(text.slice(index, index + 1)));
        index = index + 1;
    }
    return itemsOf(values);
}

export function lower(input: mut<Arguments>): Value {
    return textResult(input.text(0).lower());
}

export function upper(input: mut<Arguments>): Value {
    return textResult(input.text(0).upper());
}

export function firstUpper(input: mut<Arguments>): Value {
    return textResult(firstUpperText(input.text(0)));
}

export function titleCase(input: mut<Arguments>): Value {
    return textResult(titleCaseText(input.text(0)));
}

export function humanize(input: mut<Arguments>): Value {
    return textResult(humanizeText(input.text(0)));
}

export function trim(input: mut<Arguments>): Value {
    return textResult(input.text(0).trim());
}

export function trimStart(input: mut<Arguments>): Value {
    return textResult(trimStartText(input.text(0)));
}

export function trimEnd(input: mut<Arguments>): Value {
    return textResult(trimEndText(input.text(0)));
}

export function trimSet(input: mut<Arguments>): Value {
    return textResult(trimSetText(input.text(0), input.text(1)));
}

export function truncate(input: mut<Arguments>): Value {
    let text = input.text(0);
    let limit = input.size32(1);
    let suffix = "...";
    if (input.size() > 2) {
        suffix = input.text(2);
    }
    return textResult(truncateText(text, limit, suffix));
}

export function replaceText(input: mut<Arguments>): Value {
    let text = input.text(0);
    let findText = input.text(1);
    let replacement = input.text(2);
    let limited = input.size() > 3;
    let limit: uint32 = 0;
    if (limited) {
        limit = input.size32(3);
    }
    return textResult(replaceTextValue(text, findText, replacement, limit, limited));
}

export function splitText(input: mut<Arguments>): Value {
    let text = input.text(0);
    let separator = input.text(1);
    let limited = input.size() > 2;
    let limit: uint32 = 0;
    if (limited) {
        limit = input.size32(2);
    }
    return splitTextValue(text, separator, limit, limited);
}

export function find(input: mut<Arguments>): Value {
    let text = input.text(0);
    let needle = input.text(1);
    let found: Position = text.find(needle);
    return found;
}

export function findLast(input: mut<Arguments>): Value {
    return findLastText(input.text(0), input.text(1));
}

export function contains(input: mut<Arguments>): Value {
    return input.text(0).contains(input.text(1));
}

export function startsWith(input: mut<Arguments>): Value {
    return input.text(0).startsWith(input.text(1));
}

export function endsWith(input: mut<Arguments>): Value {
    return input.text(0).endsWith(input.text(1));
}

export function replace(input: mut<Arguments>): Value {
    let text = input.text(0);
    let patternText = input.text(1);
    let replacement = input.text(2);
    let flags = "";
    if (input.size() > 3) {
        flags = input.text(3);
    }
    let pattern = new RegExp(patternText, flags);
    return textResult(regexReplaceText(text, pattern, replacement));
}

export function split(input: mut<Arguments>): Value {
    let text = input.text(0);
    let patternText = input.text(1);
    let flags = "";
    if (input.size() > 2) {
        flags = input.text(2);
    }
    let pattern = new RegExp(patternText, flags);
    return regexSplitValue(text, pattern);
}

export function matches(input: mut<Arguments>): Value {
    let text = input.text(0);
    let patternText = input.text(1);
    let flags = "";
    if (input.size() > 2) {
        flags = input.text(2);
    }
    let pattern = new RegExp(patternText, flags);
    return pattern.test(text);
}

export function match(input: mut<Arguments>): Value {
    let text = input.text(0);
    let patternText = input.text(1);
    let flags = "";
    if (input.size() > 2) {
        flags = input.text(2);
    }
    let pattern = new RegExp(patternText, flags);
    let all = pattern.findAll(text);
    if (all.size() === 0) {
        return textResult("");
    }
    let first = all.at(0);
    return textResult(first.text);
}

export function matchAll(input: mut<Arguments>): Value {
    let text = input.text(0);
    let patternText = input.text(1);
    let flags = "";
    if (input.size() > 2) {
        flags = input.text(2);
    }
    let pattern = new RegExp(patternText, flags);
    let all = pattern.findAll(text);
    let values: Value[] = [];
    let index: uint32 = 0;
    while (index < all.size()) {
        values.add(textResult(all.at(index).text));
        index = index + 1;
    }
    return itemsOf(values);
}

export function format(input: mut<Arguments>): Value {
    let args: Value[] = [];
    let index: uint32 = 1;
    let count: uint32 = input.size();
    while (index < count) {
        args.add(input.value(index));
        index = index + 1;
    }
    return textResult(formatText(input.text(0), args));
}

export function printf(input: mut<Arguments>): Value {
    let args: Value[] = [];
    let index: uint32 = 1;
    let count: uint32 = input.size();
    while (index < count) {
        args.add(input.value(index));
        index = index + 1;
    }
    return textResult(printfText(input.text(0), args));
}

export function join(input: mut<Arguments>): Value {
    let list = input.items(0);
    let separator = input.text(1);
    return textResult(joinList(list, separator));
}

export function joinAll(input: mut<Arguments>): Value {
    let list = input.items(0);
    let separator = "";
    if (input.size() > 1) {
        separator = input.text(1);
    }
    return textResult(joinList(list, separator));
}

export function print(input: mut<Arguments>): Value {
    return textResult(show(input.value(0)));
}

export function printAll(input: mut<Arguments>): Value {
    let list = input.items(0);
    let separator = "";
    if (input.size() > 1) {
        separator = input.text(1);
    }
    return textResult(joinList(list, separator));
}

export function jsonify(input: mut<Arguments>): Value {
    return textResult(jsonOf(input.value(0)));
}

export function stringCast(input: mut<Arguments>): Value {
    return textResult(show(input.value(0)));
}

export function numberCast(input: mut<Arguments>): Value {
    return input.number(0);
}

export function integerCast(input: mut<Arguments>): Value {
    return input.integer(0);
}

export function booleanCast(input: mut<Arguments>): Value {
    return truth(input.value(0));
}

export function sizeCast(input: mut<Arguments>): Value {
    return input.size32(0);
}

function addBasicText(): void {
    Operations.add(["characters", "chars"], 1, 1, characters);
    Operations.add(["lower", "lowercase", "toLower", "toLowerCase"], 1, 1, lower);
    Operations.add(["upper", "uppercase", "toUpper", "toUpperCase"], 1, 1, upper);
    Operations.add(["firstUpper", "capitalize"], 1, 1, firstUpper);
    Operations.add(["titleCase", "title"], 1, 1, titleCase);
    Operations.add(["humanize"], 1, 1, humanize);
    Operations.add(["trim"], 1, 1, trim);
    Operations.add(["trimStart", "trimLeft", "ltrim"], 1, 1, trimStart);
    Operations.add(["trimEnd", "trimRight", "rtrim"], 1, 1, trimEnd);
    Operations.add(["trimSet", "trimChars"], 2, 2, trimSet);
    Operations.add(["truncate"], 2, 3, truncate);
    Operations.add(["replaceText", "replaceAll"], 3, 4, replaceText);
    Operations.add(["splitText"], 2, 3, splitText);
}

function addSearchText(): void {
    Operations.add(["find", "indexOf"], 2, 2, find);
    Operations.add(["findLast", "lastIndexOf"], 2, 2, findLast);
    Operations.add(["contains", "includes"], 2, 2, contains);
    Operations.add(["startsWith"], 2, 2, startsWith);
    Operations.add(["endsWith"], 2, 2, endsWith);
    Operations.add(["replace"], 3, 4, replace);
    Operations.add(["split"], 2, 3, split);
    Operations.add(["matches", "regexTest"], 2, 3, matches);
    Operations.add(["match", "regexFind"], 2, 3, match);
    Operations.add(["matchAll", "regexFindAll"], 2, 3, matchAll);
}

function addFormatText(): void {
    Operations.add(["format"], 1, 2147483647, format);
    Operations.add(["printf"], 1, 2147483647, printf);
    Operations.add(["join"], 2, 2, join);
    Operations.add(["joinAll"], 1, 2, joinAll);
    Operations.add(["print"], 1, 1, print);
    Operations.add(["printAll"], 1, 2, printAll);
    Operations.add(["json", "jsonify", "toJson"], 1, 1, jsonify);
    Operations.add(["string", "str"], 1, 1, stringCast);
    Operations.add(["number", "float"], 1, 1, numberCast);
    Operations.add(["integer", "int"], 1, 1, integerCast);
    Operations.add(["boolean", "bool"], 1, 1, booleanCast);
    Operations.add(["size32", "uint"], 1, 1, sizeCast);
}

export function addText(): void {
    addBasicText();
    addSearchText();
    addFormatText();
}
