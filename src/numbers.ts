import { type Builder, put, slice } from "./native/text.js";

export function digit(value: uint32): string { return slice("0123456789", value, value + 1); }

export function putNumber(output: mut<Builder>, value: uint32): void {
    if (value >= 10) putNumber(output, value / 10);
    put(output, digit(value % 10));
}
