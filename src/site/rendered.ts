import { countWords, plainText } from "../plain.js";

// What the text of one page became.
export class Rendered implements Copyable {
    readonly html: string;
    readonly summary: string;
    readonly plain: string;
    readonly contents: string;      // the table of contents
    readonly words: uint32;
    readonly shortened: boolean;    // the summary is not the whole text

    constructor(html: string, summary: string, contents: string, shortened: boolean) {
        this.html = html;
        this.summary = summary;
        this.plain = plainText(html);
        this.contents = contents;
        this.words = countWords(this.plain);
        this.shortened = shortened;
    }
}
