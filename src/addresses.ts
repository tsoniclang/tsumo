// The parts of an address, and the position where its query or fragment starts.

// An address is `scheme:opaque`, or `scheme://user@host/path`, and can have a query and a fragment behind it.
// Nothing is decoded. A part that is not there is empty.
export class Address {
    readonly scheme: string;
    readonly opaque: string;
    readonly host: string;          // with the port
    readonly path: string;
    readonly query: string;
    readonly fragment: string;
    readonly front: string;         // all before the path
    readonly back: string;          // all behind the path

    constructor(text: string) {
        const end = pathEnd(text);
        const colon = text.find(":");
        const slash = text.find("/") ?? end;
        const absolute = colon !== null && colon !== text.start && colon < slash && colon < end;
        const start = absolute && colon !== null ? (colon.after(":") ?? end) : text.start;
        const opaque = absolute && start.after("/") === null;
        const authority = start.after("//");
        let path = opaque ? end : start;
        if (authority !== null) {
            const next = text.find("/", authority) ?? end;
            path = next < end ? next : end;
        }
        const owner = authority === null ? "" : text.slice(authority, path);
        const user = owner.findLast("@");
        const host = user === null ? null : user.after("@");
        const mark = text.find("#", end);
        const query = end.after("?");
        this.scheme = absolute && colon !== null ? text.slice(text.start, colon).lower() : "";
        this.opaque = opaque ? text.slice(start, end) : "";
        this.host = host === null ? owner : owner.slice(host);
        this.path = text.slice(path, end);
        this.query = query === null ? "" : text.slice(query, mark ?? text.end);
        const fragment = mark === null ? null : mark.after("#");
        this.fragment = fragment === null ? "" : text.slice(fragment);
        this.front = text.slice(text.start, path);
        this.back = text.slice(end);
    }

    // The colon of the port. A host in brackets has colons of its own.
    private portMark(): Position | null {
        const bracket = this.host.findLast("]");
        return this.host.find(":", bracket ?? this.host.start);
    }

    hostName(): string {
        const name = this.host.slice(this.host.start, this.portMark() ?? this.host.end);
        const inner = name.start.after("[");
        const bracket = name.findLast("]");
        return inner === null || bracket === null ? name : name.slice(inner, bracket);
    }

    port(): string {
        const mark = this.portMark();
        const start = mark === null ? null : mark.after(":");
        return start === null ? "" : this.host.slice(start);
    }
}

// The position where the query or the fragment of an address starts.
export function pathEnd(address: string): Position {
    const query = address.find("?") ?? address.end;
    const fragment = address.find("#") ?? address.end;
    return query < fragment ? query : fragment;
}
