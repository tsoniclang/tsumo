// The parts of a document that a site can write in its own way. A result of
// null means that the part is written as usual.

export class LinkPart {
    readonly address: string;
    readonly title: string;
    readonly html: string;          // the text of the link, or the alternative text of an image
    readonly plain: string;
    readonly position: uint32;      // how many of its kind came before
    constructor(address: string, title: string, html: string, plain: string, position: uint32) {
        this.address = address;
        this.title = title;
        this.html = html;
        this.plain = plain;
        this.position = position;
    }
}

export class HeadingPart {
    readonly level: uint32;
    readonly id: string;
    readonly html: string;
    readonly plain: string;
    constructor(level: uint32, id: string, html: string, plain: string) {
        this.level = level;
        this.id = id;
        this.html = html;
        this.plain = plain;
    }
}

export class CodePart {
    readonly language: string;
    readonly settings: string;      // the text between braces after the language
    readonly text: string;
    readonly position: uint32;
    constructor(language: string, settings: string, text: string, position: uint32) {
        this.language = language;
        this.settings = settings;
        this.text = text;
        this.position = position;
    }
}

export class QuotePart {
    readonly html: string;
    readonly alert: string;         // the kind of an alert such as [!NOTE], or nothing
    readonly title: string;
    readonly position: uint32;
    constructor(html: string, alert: string, title: string, position: uint32) {
        this.html = html;
        this.alert = alert;
        this.title = title;
        this.position = position;
    }
}

export interface Hooks {
    resolve(address: string): string;       // where a link or an image leads
    link(this: mut<this>, part: LinkPart): string | null;
    image(this: mut<this>, part: LinkPart): string | null;
    heading(this: mut<this>, part: HeadingPart): string | null;
    code(this: mut<this>, part: CodePart): string | null;
    writesQuotes(): boolean;
    quote(this: mut<this>, part: QuotePart): string | null;
}

export class NoHooks implements Hooks {
    resolve(address: string): string { return address; }
    link(this: mut<NoHooks>, part: LinkPart): string | null { return null; }
    image(this: mut<NoHooks>, part: LinkPart): string | null { return null; }
    heading(this: mut<NoHooks>, part: HeadingPart): string | null { return null; }
    code(this: mut<NoHooks>, part: CodePart): string | null { return null; }
    writesQuotes(): boolean { return false; }
    quote(this: mut<NoHooks>, part: QuotePart): string | null { return null; }
}
