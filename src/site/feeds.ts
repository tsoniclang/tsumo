import { absoluteAddress } from "../functions/address.js";
import { replaceText } from "../functions/text.js";
import { at, count, type List } from "../native/list.js";
import { type Builder, builder, concat, finish, put, slice, length } from "../native/text.js";
import { escapeText } from "../template/escape.js";
import type { Library } from "./library.js";
import { siteAddress } from "./links.js";
import type { Page } from "./page.js";
import type { Rendered } from "./rendered.js";

const feedTime: string = "Mon, 02 Jan 2006 15:04:05 -0700";

export function permalink(library: Library, address: string): string {
    return absoluteAddress(library.config.base, siteAddress(library, address));
}

function element(output: mut<Builder>, indent: string, name: string, text: string): void {
    put(output, indent);
    put(output, "<");
    put(output, name);
    put(output, ">");
    put(output, escapeText(text));
    put(output, "</");
    put(output, name);
    put(output, ">\n");
}

// Readers of a feed do not know the site, so its addresses have to be whole.
function wholeAddresses(library: Library, html: string): string {
    const root = slice(permalink(library, ""), 0, length(permalink(library, "")) - length(siteAddress(library, "")) + 1);
    return replaceText(replaceText(html, " src=\"/", concat(" src=\"", root), -1), " href=\"/", concat(" href=\"", root), -1);
}

export function feedOf(library: Library, texts: List<Rendered>, id: uint32): string {
    const page = library.page(id);
    const same = page.title === library.title || page.title === "";
    const address = permalink(library, page.address);
    let output = builder();
    put(output, "<?xml version=\"1.0\" encoding=\"utf-8\" standalone=\"yes\"?>\n<rss version=\"2.0\" xmlns:atom=\"http://www.w3.org/2005/Atom\">\n\t<channel>\n");
    element(output, "\t\t", "title", same ? library.title : concat(concat(page.title, " on "), library.title));
    element(output, "\t\t", "link", address);
    element(output, "\t\t", "description", same ? concat("Recent content on ", library.title)
        : concat(concat(concat("Recent content in ", page.title), " on "), library.title));
    element(output, "\t\t", "generator", "Tsumo");
    element(output, "\t\t", "language", library.config.language);
    if (library.config.copyright !== "") element(output, "\t\t", "copyright", library.config.copyright);
    if (!page.date.zero()) element(output, "\t\t", "lastBuildDate", page.date.format(feedTime));
    put(output, "\t\t<atom:link href=\"");
    put(output, escapeText(concat(address, "index.xml")));
    put(output, "\" rel=\"self\" type=\"application/rss+xml\" />\n");
    const ids: borrow<List<uint32>> = page.kind === "home" ? library.order : page.children;
    for (let i: uint32 = 0; i < count(ids); i += 1) {
        const item = library.page(at(ids, i));
        if (page.kind === "taxonomy" ? item.kind !== "term" : item.kind !== "page") continue;
        const place = permalink(library, item.address);
        put(output, "\t\t<item>\n");
        element(output, "\t\t\t", "title", item.title);
        element(output, "\t\t\t", "link", place);
        element(output, "\t\t\t", "pubDate", item.published.format(feedTime));
        element(output, "\t\t\t", "guid", place);
        element(output, "\t\t\t", "description", wholeAddresses(library, at(texts, at(ids, i)).summary));
        put(output, "\t\t</item>\n");
    }
    put(output, "\t</channel>\n</rss>\n");
    return finish(output);
}

export function sitemapOf(library: Library): string {
    let output = builder();
    put(output, "<?xml version=\"1.0\" encoding=\"utf-8\" standalone=\"yes\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n");
    for (let i: uint32 = 0; i < count(library.order); i += 1) {
        const page = library.page(at(library.order, i));
        put(output, "\t<url>\n");
        element(output, "\t\t", "loc", permalink(library, page.address));
        if (!page.changed.zero()) element(output, "\t\t", "lastmod", page.changed.format("2006-01-02T15:04:05-07:00"));
        put(output, "\t</url>\n");
    }
    put(output, "</urlset>\n");
    return finish(output);
}

// A page at an old address that leads to the new one.
export function redirectTo(library: Library, page: Page): string {
    const address = escapeText(permalink(library, page.address));
    let output = builder();
    put(output, "<!DOCTYPE html>\n<html lang=\"");
    put(output, escapeText(library.config.language));
    put(output, "\">\n\t<head>\n\t\t<title>");
    put(output, address);
    put(output, "</title>\n\t\t<link rel=\"canonical\" href=\"");
    put(output, address);
    put(output, "\">\n\t\t<meta charset=\"utf-8\">\n\t\t<meta http-equiv=\"refresh\" content=\"0; url=");
    put(output, address);
    put(output, "\">\n\t</head>\n</html>\n");
    return finish(output);
}
