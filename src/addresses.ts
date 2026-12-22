import { find, length } from "./native/text.js";

// The position where the query or the fragment of an address starts.
export function pathEnd(address: string): uint32 {
    const query = find(address, "?", 0) ?? length(address);
    const fragment = find(address, "#", 0) ?? length(address);
    return query < fragment ? query : fragment;
}
