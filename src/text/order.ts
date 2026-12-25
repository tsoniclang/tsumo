// Orders positions and names by a caller's rule.

export type Before = (first: uint32, second: uint32) => boolean;

// One folded character for each code from U+00C0 to U+017F.
const foldTable =
    "aaaaaaæceeeeiiii" +
    "ðnooooo×øuuuuyþß" +
    "aaaaaaæceeeeiiii" +
    "ðnooooo÷øuuuuyþy" +
    "aaaaaa" + "cccccccc" + "dd" +
    "đđ" + "eeeeeeeeee" + "gggg" +
    "gggghhħħiiiiiiii" +
    "iıĳĳjjkkĸllllllŀ" +
    "ŀłłnnnnnnŉŋŋoooo" +
    "ooœœrrrrrrssssss" +
    "ssttttŧŧuuuuuuuu" +
    "uuuuwwyyyzzzzzzſ";

function foldCode(code: uint32): string {
    if (code >= 0xC0 && code <= 0x17F) {
        const at = foldTable.at16(code - 0xC0);
        if (at !== null) {
            const next = at.next();
            if (next !== null) return foldTable.slice(at, next);
        }
    }
    const text = string.fromCode(code);
    if (text === null) return "";
    return text.lower();
}

function fold(text: string): string {
    let parts: string[] = [];
    for (const code of text) parts.add(foldCode(code));
    return parts.join("");
}

export function compareNames(a: string, b: string): int32 {
    const first = fold(a);
    const second = fold(b);
    const order = first.compare(second);
    if (order !== 0) return order;
    return a.compare(b);
}

function sortRange(start: uint32, end: uint32, before: Before): uint32[] {
    let result: uint32[] = [];
    if (end - start <= 1) {
        if (start < end) result.add(start);
        return move(result);
    }
    const middle = start + (end - start) / 2;
    const left = sortRange(start, middle, before);
    const right = sortRange(middle, end, before);
    let i: uint32 = 0;
    let j: uint32 = 0;
    while (i < left.count || j < right.count) {
        if (i === left.count || (j < right.count && before(right[j], left[i]))) {
            result.add(right[j]);
            j += 1;
        } else {
            result.add(left[i]);
            i += 1;
        }
    }
    return move(result);
}

// The positions from zero to size in sorted order. Equal things keep theirs.
export function sortedPositions(size: uint32, before: Before): uint32[] {
    return sortRange(0, size, before);
}

export function sortedNames(names: string[]): string[] {
    const positions = sortedPositions(names.count, (first: uint32, second: uint32): boolean => {
        return compareNames(names[first], names[second]) < 0;
    });
    let result: string[] = [];
    for (const position of positions) result.add(names[position]);
    return move(result);
}
