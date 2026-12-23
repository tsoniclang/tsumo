// Writes the parts of a document with the templates in `layouts/_markup`.
import { settingsOf } from "../highlight/options";
import type { CodePart, HeadingPart, Hooks, LinkPart, QuotePart } from "../markdown/hooks";
import type { State } from "../state";
import { show } from "../template/show";
import type { Templates } from "../template/templates";
import { Html, Safe, Table, tableOf } from "../template/value";
import type { PageLinks } from "./links";
import type { Book } from "./views";
import { pageValue } from "./views";

export class PageHooks implements Hooks {
    private readonly templates: borrow<Templates, templates>;
    private readonly links: borrow<PageLinks, links>;
    private readonly book: Book;
    private readonly page: uint32;
    private state: mut<State, state>;

    constructor(templates: Templates, links: PageLinks, book: Book, page: uint32, state: mut<State>) {
        this.templates = templates;
        this.links = links;
        this.book = copy(book);
        this.page = page;
        this.state = state;
    }

    private file(name: string): uint32 | null {
        return this.templates.find("markup/render-" + name + ".html");
    }

    private context(position: uint32): Table {
        let table = new Table(false);
        table.set("Page", pageValue(this.book, this.page));
        table.set("PageInner", pageValue(this.book, this.page));
        table.set("Ordinal", int64(position));
        return move(table);
    }

    private write(this: mut<PageHooks>, file: uint32, table: owned<Table>): string {
        return show(this.templates.call(file, tableOf(move(table)), this.state));
    }

    // In a site of mounted documents, links have been checked and lead to pages.
    private target(address: string): string {
        return this.book.library.value.documents ? this.links.resolve(address) : address;
    }

    private address(this: mut<PageHooks>, name: string, part: LinkPart): string | null {
        const file = this.file(name);
        if (file === null) return null;
        let table = this.context(part.position);
        table.set("Destination", this.target(part.address));
        table.set("Title", part.title);
        table.set("Text", new Safe<Html>(part.html));
        table.set("PlainText", part.plain);
        table.set("IsBlock", false);
        table.set("Attributes", tableOf(new Table(false)));
        return this.write(file, move(table));
    }

    resolve(address: string): string { return this.links.resolve(address); }
    link(this: mut<PageHooks>, part: LinkPart): string | null { return this.address("link", part); }
    image(this: mut<PageHooks>, part: LinkPart): string | null { return this.address("image", part); }

    heading(this: mut<PageHooks>, part: HeadingPart): string | null {
        const file = this.file("heading");
        if (file === null) return null;
        let table = this.context(0);
        table.set("Level", int64(part.level));
        table.set("Anchor", part.id);
        table.set("Text", new Safe<Html>(part.html));
        table.set("PlainText", part.plain);
        table.set("Attributes", tableOf(new Table(false)));
        return this.write(file, move(table));
    }

    code(this: mut<PageHooks>, part: CodePart): string | null {
        const own = part.language === "" ? null : this.file("codeblock-" + part.language);
        const file = own ?? this.file("codeblock");
        if (file === null) return null;
        const text = part.text;
        let inner = text;
        const last = text.end.previous();
        if (last !== null) {
            const code = last.code;
            if (code !== null && code === "\n".code) inner = text.slice(text.start, last);
        }
        let table = this.context(part.position);
        table.set("Type", part.language);
        table.set("Inner", inner);
        table.set("Options", tableOf(settingsOf(part.settings, true)));
        table.set("Attributes", tableOf(settingsOf(part.settings, false)));
        return this.write(file, move(table));
    }

    writesQuotes(): boolean { return this.file("blockquote") !== null; }

    quote(this: mut<PageHooks>, part: QuotePart): string | null {
        const file = this.file("blockquote");
        if (file === null) return null;
        let table = this.context(part.position);
        table.set("Type", part.alert === "" ? "regular" : "alert");
        table.set("AlertType", part.alert);
        table.set("AlertTitle", part.title);
        table.set("AlertSign", "");
        table.set("Text", new Safe<Html>(part.html));
        table.set("Attributes", tableOf(new Table(false)));
        return this.write(file, move(table));
    }
}
