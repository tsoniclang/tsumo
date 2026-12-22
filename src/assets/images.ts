import { codeAt, length, startsAt } from "../native/text.js";

export class Size implements ImplicitlyCopyable {
    readonly width: uint32;
    readonly height: uint32;
    constructor(width: uint32, height: uint32) { this.width = width; this.height = height; }
}

// The bytes of a file come as the codes of a text.
function big(bytes: string, at: uint32): uint32 { return codeAt(bytes, at) * 256 + codeAt(bytes, at + 1); }
function little(bytes: string, at: uint32): uint32 { return codeAt(bytes, at + 1) * 256 + codeAt(bytes, at); }

function jpegSize(bytes: string): Size | null {
    let i: uint32 = 2;
    while (i + 9 < length(bytes) && codeAt(bytes, i) === 255) {
        const kind = codeAt(bytes, i + 1);
        const frame = kind >= 192 && kind <= 207 && kind !== 196 && kind !== 200 && kind !== 204;
        if (frame) return new Size(big(bytes, i + 7), big(bytes, i + 5));
        const size = big(bytes, i + 2);
        i += size + 2;
    }
    return null;
}

function webpSize(bytes: string): Size | null {
    if (startsAt(bytes, "VP8X", 12)) return new Size(little(bytes, 24) + codeAt(bytes, 26) * 65536 + 1, little(bytes, 27) + codeAt(bytes, 29) * 65536 + 1);
    if (startsAt(bytes, "VP8 ", 12)) return new Size(little(bytes, 26) % 16384, little(bytes, 28) % 16384);
    if (!startsAt(bytes, "VP8L", 12)) return null;
    const first = little(bytes, 21);
    return new Size(first % 16384 + 1, first / 16384 + (little(bytes, 23) % 4096) * 4 + 1);
}

// The size of an image in pixels, from the start of its file.
export function sizeOf(bytes: string): Size | null {
    if (startsAt(bytes, "PNG", 1)) return new Size(big(bytes, 16) * 65536 + big(bytes, 18), big(bytes, 20) * 65536 + big(bytes, 22));
    if (startsAt(bytes, "GIF8", 0)) return new Size(little(bytes, 6), little(bytes, 8));
    if (codeAt(bytes, 0) === 255 && codeAt(bytes, 1) === 216) return jpegSize(bytes);
    return startsAt(bytes, "RIFF", 0) && startsAt(bytes, "WEBP", 8) ? webpSize(bytes) : null;
}
