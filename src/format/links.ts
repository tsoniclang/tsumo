// Addresses in templates: base paths, relative and absolute links, and URL names.
import { isDigit, isLetter, isWhite } from "../text/characters";
import { encodeAddress } from "./escape";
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
    let last: uint32 = "-".code;
    for (const code of text) {
        const hyphen = isWhite(code) || code === "-".code;
        const kept = isLetter(code) || isDigit(code) || code > 127 || code === ".".code || code === "/".code
            || code === "\\".code || code === "_".code || code === "+".code || code === "~".code || code === "%".code || code === "@".code;
        if (hyphen) {
            pending = code !== "-".code && last !== "-".code;
            if (code !== "-".code || (last === "-".code && parts.count === 0)) continue;
            parts.add("-");
            last = "-".code;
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
