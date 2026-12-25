// Resources that templates can read, describe and publish.
import { absoluteAddress, relativeAddress } from "../functions/address";
import { readBytes, readText } from "../files/files";
import { endingOf, firstName, lastName } from "../files/paths";
import type { Arguments } from "../template/run";
import { Table, tableOf } from "../values/value";
import type { Value } from "../values/value";
import { sizeOf } from "./images";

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

function mediaOf(ending: string): string {
    if (ending === "css") return "text/css";
    if (ending === "js" || ending === "mjs") return "text/javascript";
    if (ending === "html" || ending === "htm") return "text/html";
    if (ending === "txt") return "text/plain";
    if (ending === "csv") return "text/csv";
    if (ending === "md") return "text/markdown";
    if (ending === "json") return "application/json";
    if (ending === "xml") return "application/xml";
    if (ending === "pdf") return "application/pdf";
    if (ending === "svg") return "image/svg+xml";
    if (ending === "jpg" || ending === "jpeg") return "image/jpeg";
    if (ending === "png" || ending === "gif" || ending === "webp" || ending === "avif") return "image/" + ending;
    if (ending === "mp4" || ending === "webm") return "video/" + ending;
    if (ending === "mp3") return "audio/mpeg";
    if (ending === "ogg" || ending === "wav" || ending === "flac") return "audio/" + ending;
    if (ending === "woff" || ending === "woff2" || ending === "ttf" || ending === "otf") return "font/" + ending;
    return "application/octet-stream";
}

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

    ending(): string { return endingOf(this.path).lower(); }

    // The kind of file, such as `image` or `text`.
    kind(): string { return firstName(mediaOf(this.ending())); }

    text(): string {
        const content: borrow<Content> = this.content;
        return is<Made>(content) ? content.text : readText(content.path);
    }

    private side(wide: boolean, input: Arguments): Value {
        const content: borrow<Content> = this.content;
        const size = is<Stored>(content) ? sizeOf(readBytes(content.path)) : null;
        if (size === null) input.fail("the size of this file is not known: " + this.name);
        return int64(wide ? size.width : size.height);
    }

    private media(): Value {
        let table = new Table(false);
        const media = mediaOf(this.ending());
        table.set("Type", media);
        table.set("MainType", firstName(media));
        table.set("SubType", lastName(media));
        return tableOf(move(table));
    }

    member(name: string, input: mut<Arguments>): Value {
        if (name === "Name" || name === "Title") return this.name;
        if (name === "ResourceType") return this.kind();
        if (name === "MediaType") return this.media();
        if (name === "Content") return this.text();
        if (name === "Width") return this.side(true, input);
        if (name === "Height") return this.side(false, input);
        if (name === "Params") return tableOf(new Table(true));
        if (name === "Data") {
            let table = new Table(false);
            table.set("Integrity", this.integrity);
            return tableOf(move(table));
        }
        if (name === "RelPermalink" || name === "Permalink" || name === "Publish") {
            input.state.publish(this);
            const address = relativeAddress(input.templates.base, this.path);
            return name === "Publish" ? "" : name === "Permalink" ? absoluteAddress(input.templates.base, address) : address;
        }
        if (name === "Resize" || name === "Fit" || name === "Fill" || name === "Crop"
            || name === "Process" || name === "Filter") {
            input.fail("Tsumo does not change images");
        }
        input.unknown("resource");
    }
}
