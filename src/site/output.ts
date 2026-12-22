import { Error } from "tsonic/resources";
import { createIndex, type Index, insert, lookup } from "../native/index.js";
import { append, at, createList, type List } from "../native/list.js";
import { copyFile, writeText } from "../native/files.js";
import { concat } from "../native/text.js";
import { endsWith, joinPath } from "../paths.js";

// The files of the finished site. Two sources cannot make the same file.
export class Output {
    private readonly root: string;
    private owners: List<string>;
    private index: Index;
    size: uint32;

    constructor(root: string) {
        this.root = root;
        this.owners = createList<string>();
        this.index = createIndex();
        this.size = 0;
    }

    has(path: string): boolean { return lookup(this.index, path) !== null; }

    private claim(this: mut<Output>, path: string, owner: string): string {
        const other = lookup(this.index, path);
        if (other !== null) {
            throw new Error(concat(concat(concat(concat(owner, " and "), at(this.owners, other)), " both make the file "), path));
        }
        insert(this.index, path, this.size);
        append<string>(this.owners, owner);
        this.size += 1;
        return joinPath(this.root, path);
    }

    write(this: mut<Output>, path: string, text: string, owner: string): void { writeText(this.claim(path, owner), text); }
    copy(this: mut<Output>, path: string, source: string): void { copyFile(source, this.claim(path, source)); }
}

// The file that a server sends for an address.
export function pageFile(address: string): string {
    return address === "" || endsWith(address, "/") ? concat(address, "index.html") : address;
}
