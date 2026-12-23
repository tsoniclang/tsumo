// Owns address resolution and URL path-name functions.
import { isDigit, isLetter, isWhite } from "../characters";
import { encodeAddress } from "../template/escape";
import { Operations } from "../template/operations";
import { Arguments } from "../template/run";

export function basePath(address: string): string {
    const scheme = address.find("://");
    let start: Position = address.start;
    if (scheme !== null) {
        const after = scheme.after("://");
        if (after === null) {
            return "/";
        }
        const first = address.find("/", after);
        if (first === null) {
            return "/";
        }
        start = first;
    }
    let slash = address.find("/", start);
    if (slash === null) {
        if (scheme === null) {
            return "";
        }
        return "/";
    }
    let last: Position = slash;
    slash = address.find("/", slash.next);
    while (slash !== null) {
        last = slash;
        slash = address.find("/", slash.next);
    }
    if (scheme === null) {
        return address.slice(address.start, last.next);
    }
    return address.slice(start, last.next);
}

function hasScheme(address: string): boolean {
    return address.find("://") !== null ||
        address.start.after("//") !== null ||
        address.start.after("mailto:") !== null ||
        address.start.after("data:") !== null;
}

function origin(address: string): string {
    const scheme = address.find("://");
    if (scheme === null) {
        return "";
    }
    const after = scheme.after("://");
    if (after === null) {
        return "";
    }
    const slash = address.find("/", after);
    if (slash === null) {
        return address;
    }
    return address.slice(address.start, slash);
}

export function relativeAddress(address: string, base: string): string {
    if (hasScheme(address) || address.start.after("/") !== null ||
        address.start.after("#") !== null) {
        return address;
    }
    return basePath(base) + address;
}

export function absoluteAddress(address: string, base: string): string {
    if (hasScheme(address)) {
        return address;
    }
    if (address.start.after("/") !== null) {
        return origin(base) + encodeAddress(address, true, true);
    }
    return origin(base) + encodeAddress(basePath(base) + address, true, true);
}

export function pathName(text: string): string {
    const result: string[] = [];
    let hyphen: boolean = false;
    let hasText: boolean = false;
    let position: Position = text.start;
    while (true) {
        const code = position.code;
        if (code === null) {
            break;
        }
        if (isWhite(code) || code === "-".code) {
            if (hasText) {
                hyphen = true;
            }
        } else if (isLetter(code) || isDigit(code) || code > 127 ||
            code === ".".code || code === "/".code || code === "\\".code ||
            code === "_".code || code === "+".code || code === "~".code ||
            code === "%".code || code === "@".code) {
            if (hyphen) {
                result.push("-");
                hyphen = false;
            }
            result.push(text.slice(position, position.next));
            hasText = true;
        }
        position = position.next;
    }
    return result.join("").lower();
}

export function urlize(text: string): string {
    return encodeAddress(pathName(text), true, true);
}

export function addAddress(operations: Operations): void {
    operations.add(["relativeAddress", "relative"], 2, 2,
        (arguments: Arguments) => relativeAddress(arguments.text(0), arguments.text(1)));
    operations.add(["absoluteAddress", "absolute"], 2, 2,
        (arguments: Arguments) => absoluteAddress(arguments.text(0), arguments.text(1)));
    operations.add(["urlize"], 1, 1,
        (arguments: Arguments) => urlize(arguments.text(0)));
    operations.add(["urls.PathEscape"], 1, 1,
        (arguments: Arguments) => encodeAddress(arguments.text(0), false, true));
}
