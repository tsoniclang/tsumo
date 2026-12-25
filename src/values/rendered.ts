// What the text of one page became.
import { countWords, plainText } from "../text/plain";

export class Rendered implements Copyable {
    readonly html: string;
    readonly summary: string;
    readonly plain: string;
    readonly contents: string;
    readonly words: uint32;
    readonly shortened: boolean;

    constructor(html: string, summary: string, contents: string, shortened: boolean) {
        this.html = html;
        this.summary = summary;
        this.plain = plainText(html);
        this.contents = contents;
        this.words = countWords(this.plain);
        this.shortened = shortened;
    }
}
