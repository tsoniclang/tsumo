// The files of the finished site. Two sources cannot make the same file.
import { copyFile, writeText } from "../files/files";
import { joinPath } from "../files/paths";

export class Output {
    private readonly root: string;
    private index: Map<string, string>;
    size: uint32;

    constructor(root: string) {
        this.root = root;
        this.index = new Map<string, string>();
        this.size = 0;
    }

    has(path: string): boolean {
        return this.index.has(path);
    }

    private claim(this: mut<Output>, path: string, owner: string): string {
        if (this.index.has(path)) {
            const other = this.index[path];
            throw new Error(`${owner} and ${other} both make the file ${path}`);
        }
        this.index.set(path, owner);
        this.size += 1;
        return joinPath(this.root, path);
    }

    write(this: mut<Output>, path: string, text: string, owner: string): void {
        writeText(this.claim(path, owner), text);
    }

    copy(this: mut<Output>, path: string, source: string): void {
        copyFile(source, this.claim(path, source));
    }
}

// The file that a server sends for an address.
export function pageFile(address: string): string {
    return address === "" || address.endsWith("/") ? address + "index.html" : address;
}
