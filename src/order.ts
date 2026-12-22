import { append, at, count, createList, type List } from "./native/list.js";

// Whether the thing at the first position has to come before the other.
export type Before = (first: uint32, second: uint32) => boolean;

function sortRange(start: uint32, end: uint32, before: Before): List<uint32> {
    let result = createList<uint32>();
    if (end - start <= 1) {
        if (start < end) append<uint32>(result, start);
        return move(result);
    }
    const middle = start + (end - start) / 2;
    const left = sortRange(start, middle, before);
    const right = sortRange(middle, end, before);
    let i: uint32 = 0;
    let j: uint32 = 0;
    while (i < count(left) || j < count(right)) {
        if (i === count(left) || (j < count(right) && before(at(right, j), at(left, i)))) {
            append<uint32>(result, at(right, j));
            j += 1;
        } else {
            append<uint32>(result, at(left, i));
            i += 1;
        }
    }
    return move(result);
}

// The positions from zero to size in sorted order. Equal things keep theirs.
export function sortedPositions(size: uint32, before: Before): List<uint32> { return sortRange(0, size, before); }
