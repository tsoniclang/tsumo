// Sizes of images in pixels, read from the first bytes of their files.

export class Size implements ImplicitlyCopyable {
    readonly width: uint32;
    readonly height: uint32;

    constructor(width: uint32, height: uint32) {
        this.width = width;
        this.height = height;
    }
}

function byteAt(bytes: uint8[], at: uint32): uint32 {
    return at < bytes.count ? uint32(bytes[at]) : 0;
}

function big(bytes: uint8[], at: uint32): uint32 {
    return byteAt(bytes, at) * 256 + byteAt(bytes, at + 1);
}

function little(bytes: uint8[], at: uint32): uint32 {
    return byteAt(bytes, at + 1) * 256 + byteAt(bytes, at);
}

function startsWithAt(bytes: uint8[], at: uint32, text: string): boolean {
    let index = at;
    for (const code of text) {
        if (index >= bytes.count || uint32(bytes[index]) !== code) return false;
        index += 1;
    }
    return true;
}

function jpegSize(bytes: uint8[]): Size | null {
    let i: uint32 = 2;
    while (i + 9 < bytes.count && byteAt(bytes, i) === 255) {
        const kind = byteAt(bytes, i + 1);
        const frame = kind >= 192 && kind <= 207 && kind !== 196 && kind !== 200 && kind !== 204;
        if (frame) return new Size(big(bytes, i + 7), big(bytes, i + 5));
        const size = big(bytes, i + 2);
        i += size + 2;
    }
    return null;
}

function webpSize(bytes: uint8[]): Size | null {
    if (startsWithAt(bytes, 12, "VP8X")) {
        const width = little(bytes, 24) + byteAt(bytes, 26) * 65536 + 1;
        const height = little(bytes, 27) + byteAt(bytes, 29) * 65536 + 1;
        return new Size(width, height);
    }
    if (startsWithAt(bytes, 12, "VP8 ")) return new Size(little(bytes, 26) % 16384, little(bytes, 28) % 16384);
    if (!startsWithAt(bytes, 12, "VP8L")) return null;
    const first = little(bytes, 21);
    return new Size(first % 16384 + 1, first / 16384 + (little(bytes, 23) % 4096) * 4 + 1);
}

export function sizeOf(bytes: uint8[]): Size | null {
    if (startsWithAt(bytes, 1, "PNG")) {
        return new Size(big(bytes, 16) * 65536 + big(bytes, 18), big(bytes, 20) * 65536 + big(bytes, 22));
    }
    if (startsWithAt(bytes, 0, "GIF8")) return new Size(little(bytes, 6), little(bytes, 8));
    if (byteAt(bytes, 0) === 255 && byteAt(bytes, 1) === 216) return jpegSize(bytes);
    return startsWithAt(bytes, 0, "RIFF") && startsWithAt(bytes, 8, "WEBP") ? webpSize(bytes) : null;
}
