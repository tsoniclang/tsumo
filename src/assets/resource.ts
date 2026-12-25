// Resources that templates can read, describe and publish.
import { absoluteAddress, relativeAddress } from "../format/links";
import { readBytes, readText } from "../files/files";
import { endingOf, firstName, lastName } from "../files/paths";
import type { Arguments } from "../values/arguments";
import { Table, tableOf } from "../values/value";
import type { Value } from "../values/value";
import { type Content, Made, type Resource, Stored } from "../values/resource";
import { sizeOf } from "./images";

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

export function resourceEnding(resource: Resource): string { return endingOf(resource.path).lower(); }

// The kind of file, such as `image` or `text`.
export function resourceKind(resource: Resource): string { return firstName(mediaOf(resourceEnding(resource))); }

export function resourceText(resource: Resource): string {
    const content: borrow<Content> = resource.content;
    return is<Made>(content) ? content.text : readText(content.path);
}

function side(resource: Resource, wide: boolean, input: Arguments): Value {
    const content: borrow<Content> = resource.content;
    const size = is<Stored>(content) ? sizeOf(readBytes(content.path)) : null;
    if (size === null) input.fail("the size of this file is not known: " + resource.name);
    return int64(wide ? size.width : size.height);
}

function media(resource: Resource): Value {
    let table = new Table(false);
    const media = mediaOf(resourceEnding(resource));
    table.set("Type", media);
    table.set("MainType", firstName(media));
    table.set("SubType", lastName(media));
    return tableOf(move(table));
}

export function resourceMember(resource: Resource, name: string, input: mut<Arguments>): Value {
    if (name === "Name" || name === "Title") return resource.name;
    if (name === "ResourceType") return resourceKind(resource);
    if (name === "MediaType") return media(resource);
    if (name === "Content") return resourceText(resource);
    if (name === "Width") return side(resource, true, input);
    if (name === "Height") return side(resource, false, input);
    if (name === "Params") return tableOf(new Table(true));
    if (name === "Data") {
        let table = new Table(false);
        table.set("Integrity", resource.integrity);
        return tableOf(move(table));
    }
    if (name === "RelPermalink" || name === "Permalink" || name === "Publish") {
        input.state.publish(resource);
        const address = relativeAddress(input.templates.base, resource.path);
        return name === "Publish" ? "" : name === "Permalink" ? absoluteAddress(input.templates.base, address) : address;
    }
    if (name === "Resize" || name === "Fit" || name === "Fill" || name === "Crop"
        || name === "Process" || name === "Filter") {
        input.fail("Tsumo does not change images");
    }
    input.unknown("resource");
}
