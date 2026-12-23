// The position where the query or the fragment of an address starts.
export function pathEnd(address: string): Position {
    const query = address.find("?") ?? address.end;
    const fragment = address.find("#") ?? address.end;
    return query < fragment ? query : fragment;
}
