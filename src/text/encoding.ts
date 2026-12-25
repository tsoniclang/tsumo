// URL escaping, Base64, and hexadecimal bytes.
const urlCharacters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~!*'();/?:@&=+$,#";

export function encodeUrl(text: string): string {
    const data = text.toBytes();
    let parts: string[] = [];
    for (let i: uint32 = 0; i < data.count; i += 1) {
        const code = uint32(data[i]);
        if (code === "%".code) {
            if (i + 2 < data.count && isHex(uint32(data[i + 1])) && isHex(uint32(data[i + 2]))) {
                parts.add("%");
                continue;
            }
            parts.add("%25");
            continue;
        }
        if (isUrlByte(code)) {
            parts.add(codeText(code));
            continue;
        }
        parts.add("%" + hexText(code >> 4, true) + hexText(code & 15, true));
    }
    return parts.join("");
}

export function percentEncode(text: string): string {
    const data = text.toBytes();
    let parts: string[] = [];
    for (const byte of data) {
        const code = uint32(byte);
        parts.add("%" + hexText(code >> 4, false) + hexText(code & 15, false));
    }
    return parts.join("");
}

// The text that percent escapes stand for. Null if one of them has no two digits, or if the bytes are no text.
export function decodeUrl(text: string): string | null {
    const data = text.toBytes();
    let bytes: uint8[] = [];
    for (let i: uint32 = 0; i < data.count; i += 1) {
        if (uint32(data[i]) !== "%".code) {
            bytes.add(data[i]);
            continue;
        }
        if (i + 2 >= data.count) return null;
        const high = hexValue(uint32(data[i + 1]));
        const low = hexValue(uint32(data[i + 2]));
        if (high > 15 || low > 15) return null;
        bytes.add(uint8(high * 16 + low));
        i += 2;
    }
    return string.fromBytes(bytes);
}

export function encodeBase64(data: Slice<uint8>): string {
    let parts: string[] = [];
    for (let i: uint32 = 0; i < data.count; i += 3) {
        const a = uint32(data[i]);
        let b: uint32 = 0;
        if (i + 1 < data.count) b = uint32(data[i + 1]);
        let c: uint32 = 0;
        if (i + 2 < data.count) c = uint32(data[i + 2]);
        const value = (a << 16) | (b << 8) | c;
        const left = data.count - i;
        parts.add(base64Letter((value >> 18) & 63));
        parts.add(base64Letter((value >> 12) & 63));
        if (left === 1) {
            parts.add("=");
            parts.add("=");
        } else if (left === 2) {
            parts.add(base64Letter((value >> 6) & 63));
            parts.add("=");
        } else {
            parts.add(base64Letter((value >> 6) & 63));
            parts.add(base64Letter(value & 63));
        }
    }
    return parts.join("");
}

export function decodeBase64(text: string): uint8[] | null {
    const data = text.toBytes();
    if (data.count % 4 !== 0) return null;
    let out: uint8[] = [];
    for (let i: uint32 = 0; i < data.count; i += 4) {
        const a = base64Value(uint32(data[i]));
        const b = base64Value(uint32(data[i + 1]));
        if (a === 64 || b === 64) return null;
        const last = i + 4 === data.count;
        const cCode = uint32(data[i + 2]);
        const dCode = uint32(data[i + 3]);
        const c = base64Value(cCode);
        const d = base64Value(dCode);
        if (!last) {
            if (c === 64 || d === 64) return null;
            out.add(uint8((a << 2) | (b >> 4)));
            out.add(uint8(((b & 15) << 4) | (c >> 2)));
            out.add(uint8(((c & 3) << 6) | d));
            continue;
        }
        if (c === 64) {
            if (cCode !== "=".code || dCode !== "=".code) return null;
            out.add(uint8((a << 2) | (b >> 4)));
            continue;
        }
        if (dCode === "=".code) {
            out.add(uint8((a << 2) | (b >> 4)));
            out.add(uint8(((b & 15) << 4) | (c >> 2)));
            continue;
        }
        if (d === 64) return null;
        out.add(uint8((a << 2) | (b >> 4)));
        out.add(uint8(((b & 15) << 4) | (c >> 2)));
        out.add(uint8(((c & 3) << 6) | d));
    }
    return move(out);
}

export function bytesOfHex(text: string): uint8[] {
    const data = text.toBytes();
    if (data.count % 2 !== 0) throw new Error("The hexadecimal text has an odd number of digits");
    let out: uint8[] = [];
    for (let i: uint32 = 0; i < data.count; i += 2) {
        const high = hexValue(uint32(data[i]));
        const low = hexValue(uint32(data[i + 1]));
        if (high > 15 || low > 15) throw new Error("The text is not hexadecimal");
        out.add(uint8((high << 4) | low));
    }
    return move(out);
}

function isUrlByte(code: uint32): boolean {
    return urlCharacters.contains(codeText(code));
}

function isHex(code: uint32): boolean {
    return (code >= "0".code && code <= "9".code) || (code >= "A".code && code <= "F".code) || (code >= "a".code && code <= "f".code);
}

function base64Letter(value: uint32): string {
    if (value < 26) return codeText(value + "A".code);
    if (value < 52) return codeText(value + 71);
    if (value < 62) return codeText(value - 4);
    if (value === 62) return "+";
    return "/";
}

function base64Value(code: uint32): uint32 {
    if (code >= "A".code && code <= "Z".code) return code - "A".code;
    if (code >= "a".code && code <= "z".code) return code - 71;
    if (code >= "0".code && code <= "9".code) return code + 4;
    if (code === "+".code) return 62;
    if (code === "/".code) return 63;
    return 64;
}

function hexText(value: uint32, upper: boolean): string {
    if (value < 10) return codeText(value + "0".code);
    if (upper) return codeText(value + 55);
    return codeText(value + 87);
}

function hexValue(code: uint32): uint32 {
    if (code >= "0".code && code <= "9".code) return code - "0".code;
    if (code >= "A".code && code <= "F".code) return code - 55;
    if (code >= "a".code && code <= "f".code) return code - 87;
    return 16;
}

function codeText(code: uint32): string {
    const text = string.fromCode(code);
    if (text === null) throw new Error("The character code cannot be shown as text");
    return text;
}
