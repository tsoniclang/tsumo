class Builder {
    text = "";
}
export const length = text => text.length;
export const codeAt = (text, offset) => offset < text.length ? text.charCodeAt(offset) : 0;
export function slice(text, start, end) {
    if (start > end || end > text.length) throw new RangeError("Text range " + start + " to " + end);
    return text.slice(start, end);
}
export function find(text, part, start) {
    const position = text.indexOf(part, start);
    return position < 0 ? null : position;
}
export const startsAt = (text, part, start) => text.startsWith(part, start);
export const lower = text => text.toLowerCase();
export const builder = () => new Builder();
export const put = (base, key, part) => { base[key].text += part; };
export const finish = output => output.text;
