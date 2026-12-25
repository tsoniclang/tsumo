// Where the content of a resource comes from.
export class Stored {
    readonly path: string;
    constructor(path: string) { this.path = path; }
}
export class Made {
    readonly text: string;
    constructor(text: string) { this.text = text; }
}
export type Content = Stored | Made;

// A file that templates can use, change and publish.
export class Resource {
    readonly name: string;
    readonly path: string;          // where it is published, below the address of the home page
    readonly content: Content;
    readonly integrity: string;

    constructor(name: string, path: string, content: owned<Content>, integrity: string) {
        this.name = name;
        this.path = path;
        this.content = move(content);
        this.integrity = integrity;
    }
}
