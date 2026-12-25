// The RSS feeds, sitemap and redirect pages of a site.
import { absoluteAddress } from "../format/links";
import { replaceText } from "../functions/text";
import { escapeText } from "../format/escape";
import type { Library } from "./pages/library";
import { siteAddress } from "./pages/links";
import type { Page } from "./pages/page";
import type { Rendered } from "../values/rendered";

const feedTime: string = 'Mon, 02 Jan 2006 15:04:05 -0700';

export function permalink(library: Library, address: string): string {
    return absoluteAddress(library.config.base, siteAddress(library, address));
}

function element(output: mut<string[]>, indent: string, name: string, text: string): void {
    output.add(indent);
    output.add('<');
    output.add(name);
    output.add('>');
    output.add(escapeText(text));
    output.add('</');
    output.add(name);
    output.add('>\n');
}

// Readers of a feed do not know the site, so its addresses have to be whole.
function wholeAddresses(library: Library, html: string): string {
    const address = permalink(library, '');
    const scheme = address.find('://');
    let root = address;
    if (scheme !== null) {
        const after = scheme.after('://');
        if (after !== null) {
            const slash = address.find('/', after);
            if (slash !== null) {
                const end = slash.next() ?? address.end;
                root = address.slice(address.start, end);
            }
        }
    }
    return replaceText(
        replaceText(html, ' src="/', ' src="' + root, -1),
        ' href="/',
        ' href="' + root,
        -1
    );
}

export function feedOf(library: Library, texts: Rendered[], id: uint32): string {
    const page = library.page(id);
    const same = page.title === library.title || page.title === '';
    const address = permalink(library, page.address);
    let output: string[] = [];
    output.add('<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n');
    output.add('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n');
    output.add('\t<channel>\n');
    element(output, '\t\t', 'title', same ? library.title : page.title + ' on ' + library.title);
    element(output, '\t\t', 'link', address);
    element(output, '\t\t', 'description', same ? 'Recent content on ' + library.title
        : 'Recent content in ' + page.title + ' on ' + library.title);
    element(output, '\t\t', 'generator', 'Tsumo');
    element(output, '\t\t', 'language', library.config.language);
    if (library.config.copyright !== '') element(output, '\t\t', 'copyright', library.config.copyright);
    if (!page.date.zero()) element(output, '\t\t', 'lastBuildDate', page.date.format(feedTime));
    output.add('\t\t<atom:link href="');
    output.add(escapeText(address + 'index.xml'));
    output.add('" rel="self" type="application/rss+xml" />\n');
    const ids: borrow<uint32[]> = page.kind === 'home' ? library.order : page.children;
    for (let i: uint32 = 0; i < ids.count; i += 1) {
        const item = library.page(ids[i]);
        if (page.kind === 'taxonomy' ? item.kind !== 'term' : item.kind !== 'page') continue;
        const place = permalink(library, item.address);
        output.add('\t\t<item>\n');
        element(output, '\t\t\t', 'title', item.title);
        element(output, '\t\t\t', 'link', place);
        element(output, '\t\t\t', 'pubDate', item.published.format(feedTime));
        element(output, '\t\t\t', 'guid', place);
        element(output, '\t\t\t', 'description',
            wholeAddresses(library, texts[ids[i]].summary));
        output.add('\t\t</item>\n');
    }
    output.add('\t</channel>\n</rss>\n');
    return output.join('');
}

export function sitemapOf(library: Library): string {
    let output: string[] = [];
    output.add('<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n');
    output.add('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n');
    for (let i: uint32 = 0; i < library.order.count; i += 1) {
        const page = library.page(library.order[i]);
        output.add('\t<url>\n');
        element(output, '\t\t', 'loc', permalink(library, page.address));
        if (!page.changed.zero()) {
            element(output, '\t\t', 'lastmod', page.changed.format('2006-01-02T15:04:05-07:00'));
        }
        output.add('\t</url>\n');
    }
    output.add('</urlset>\n');
    return output.join('');
}

// A page at an old address that leads to the new one.
export function redirectTo(library: Library, page: Page): string {
    const address = escapeText(permalink(library, page.address));
    let output: string[] = [];
    output.add('<!DOCTYPE html>\n<html lang="');
    output.add(escapeText(library.config.language));
    output.add('">\n\t<head>\n\t\t<title>');
    output.add(address);
    output.add('</title>\n\t\t<link rel="canonical" href="');
    output.add(address);
    output.add('">\n\t\t<meta charset="utf-8">\n\t\t<meta http-equiv="refresh" content="0; url=');
    output.add(address);
    output.add('">\n\t</head>\n</html>\n');
    return output.join('');
}
