// Addresses in templates: base paths, relative and absolute links, and URL names.
import { isDigit, isLetter, isWhite } from "../characters";
import { encodeAddress } from "../template/escape";
import { Entry, type Operations } from "../template/operations";
import type { Arguments } from "../template/run";
import type { Value } from "../template/value";

// The path of a base address, which always ends with a slash.
export function basePath(base: string): string {
    const scheme = base.find("://");
    let start = base.start;
    if (scheme !== null) {
        const afterScheme = scheme.after("://");
        if (afterScheme !== null) start = afterScheme;
    }
    const slash = base.find("/", start);
    const path = slash === null ? "/" : base.slice(slash);
    return path.endsWith("/") ? path : path + "/";
}

function hasScheme(address: string): boolean {
    return address.startsWith("//") || address.find("://") !== null
        || address.startsWith("mailto:") || address.startsWith("data:");
}

function origin(base: string): string {
    const scheme = base.find("://");
    if (scheme === null) return "";
    const start = scheme.after("://");
    if (start === null) return "";
    const slash = base.find("/", start);
    if (slash === null) return base;
    return base.slice(base.start, slash);
}

// A path that starts with a slash is used as it is. Others go under the base.
export function relativeAddress(base: string, address: string): string {
    if (hasScheme(address)) return address;
    const path = address.startsWith("/") || address.startsWith("#") ? address : basePath(base) + address;
    return path;
}

export function absoluteAddress(base: string, address: string): string {
    if (hasScheme(address)) return address;
    const path = address.startsWith("/")
        ? encodeAddress(address, true, true)
        : encodeAddress(basePath(base) + address, true, true);
    return origin(base) + path;
}

// The part of a path that stands for a title: words joined by hyphens.
export function pathName(text: string): string {
    let parts: string[] = [];
    let pending = false;
    let last: uint32 = 45;
    for (const code of text) {
        const hyphen = isWhite(code) || code === 45;
        const kept = isLetter(code) || isDigit(code) || code > 127 || code === 46 || code === 47
            || code === 92 || code === 95 || code === 43 || code === 126 || code === 37 || code === 64;
        if (hyphen) {
            pending = code !== 45 && last !== 45;
            if (code !== 45 || (last === 45 && parts.count === 0)) continue;
            parts.add("-");
            last = 45;
        } else if (kept) {
            if (pending) parts.add("-");
            pending = false;
            last = code;
            const piece = string.fromCode(code);
            if (piece !== null) parts.add(piece);
        }
    }
    return parts.join("").lower();
}

export function urlize(text: string): string { return encodeAddress(pathName(text), true, true); }

export function addAddress(operations: mut<Operations>): void {
    operations.entries.add(new Entry("relURL urls.RelURL relLangURL urls.RelLangURL", 1, 1, (input: mut<Arguments>): Value =>
        relativeAddress(input.templates.base, input.text(0))));
    operations.entries.add(new Entry("absURL urls.AbsURL absLangURL urls.AbsLangURL", 1, 1, (input: mut<Arguments>): Value =>
        absoluteAddress(input.templates.base, input.text(0))));
    operations.entries.add(new Entry("urlize urls.URLize", 1, 1, (input: mut<Arguments>): Value => urlize(input.text(0))));
    operations.entries.add(new Entry("urls.PathEscape", 1, 1, (input: mut<Arguments>): Value =>
        encodeAddress(input.text(0), false, true)));
}
