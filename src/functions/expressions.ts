import { argumentText } from "../format/show";
// Regular expressions of templates: the form of Go, searching and replacing.
import type { Arguments } from "../values/arguments";
import { itemsOf, type Value } from "../values/value";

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
    if (markerCode === null || markerCode !== "<".code) return false;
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

export function findAll(input: mut<Arguments>, whole: boolean): Value {
    const expression = argumentText(input, 0);
    const pattern = compilePattern(expression);
    const groupCount = captureCount(patternBody(expression));
    const text = argumentText(input, 1);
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
            for (let i: uint32 = 0; i <= groupCount; i += 1) {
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

export function replacePattern(input: mut<Arguments>): Value {
    const pattern = compilePattern(argumentText(input, 0));
    const other = argumentText(input, 1);
    const text = argumentText(input, 2);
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
