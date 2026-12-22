import { isDigit, isLetter, isWhite } from "../characters.js";
import { builder, codeAt, concat, find, finish, length, lower, put, slice, startsAt } from "../native/text.js";
import { encodeAddress } from "../template/escape.js";
import type { Operations } from "../template/operations.js";
import type { Arguments } from "../template/run.js";
import type { Value } from "../template/value.js";

// The path of a base address, which always ends with a slash.
export function basePath(base: string): string {
    const scheme = find(base, "://", 0);
    const start = scheme === null ? uint32(0) : scheme + 3;
    const slash = find(base, "/", start);
    const path = slash === null ? "/" : slice(base, slash, length(base));
    return codeAt(path, length(path) - 1) === 47 ? path : concat(path, "/");
}

function hasScheme(address: string): boolean {
    return startsAt(address, "//", 0) || find(address, "://", 0) !== null || startsAt(address, "mailto:", 0) || startsAt(address, "data:", 0);
}

function origin(base: string): string {
    const scheme = find(base, "://", 0);
    if (scheme === null) return "";
    return slice(base, 0, find(base, "/", scheme + 3) ?? length(base));
}

// A path that starts with a slash is used as it is. Others go under the base.
export function relativeAddress(base: string, address: string): string {
    if (hasScheme(address)) return address;
    const path = codeAt(address, 0) === 47 || startsAt(address, "#", 0) ? address : concat(basePath(base), address);
    return path;
}

export function absoluteAddress(base: string, address: string): string {
    if (hasScheme(address)) return address;
    return concat(origin(base), codeAt(address, 0) === 47 ? encodeAddress(address, true, true) : encodeAddress(concat(basePath(base), address), true, true));
}

// The part of a path that stands for a title: words joined by hyphens.
export function pathName(text: string): string {
    let output = builder();
    let pending = false;
    let last: uint32 = 45;
    for (let i: uint32 = 0; i < length(text); i += 1) {
        const code = codeAt(text, i);
        const hyphen = isWhite(code) || code === 45;
        const kept = isLetter(code) || isDigit(code) || code > 127 || code === 46 || code === 47 || code === 92 || code === 95
            || code === 43 || code === 126 || code === 37 || code === 64;
        if (hyphen) {
            pending = code !== 45 && last !== 45;
            if (code !== 45 || (last === 45 && length(finish(output)) === 0)) continue;
            put(output, "-");
            last = 45;
        } else if (kept) {
            if (pending) put(output, "-");
            pending = false;
            last = code;
            put(output, slice(text, i, i + 1));
        }
    }
    return lower(finish(output));
}

export function urlize(text: string): string { return encodeAddress(pathName(text), true, true); }

export function addAddress(operations: mut<Operations>): void {
    operations.add("relURL urls.RelURL relLangURL urls.RelLangURL", 1, 1, (input: mut<Arguments>): Value =>
        relativeAddress(input.templates.base, input.text(0)));
    operations.add("absURL urls.AbsURL absLangURL urls.AbsLangURL", 1, 1, (input: mut<Arguments>): Value =>
        absoluteAddress(input.templates.base, input.text(0)));
    operations.add("urlize urls.URLize", 1, 1, (input: mut<Arguments>): Value => urlize(input.text(0)));
    operations.add("urls.PathEscape", 1, 1, (input: mut<Arguments>): Value => encodeAddress(input.text(0), false, true));
}
