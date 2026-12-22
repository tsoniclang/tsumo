import { renderMarkdown } from "../html.js";
import { digest, encodeBase64, decodeBase64 } from "../native/digests.js";
import { builder, find, finish, length, put, slice, startsAt } from "../native/text.js";
import { unescape } from "../scan.js";
import { escapeText } from "../template/escape.js";
import type { Operations } from "../template/operations.js";
import type { Arguments } from "../template/run.js";
import { Attribute, Html, Safe, Script, Style, Url, type Value } from "../template/value.js";

export function plainText(text: string): string {
    let output = builder();
    let i: uint32 = 0;
    while (i < length(text)) {
        const open = find(text, "<", i) ?? length(text);
        put(output, slice(text, i, open));
        if (open === length(text)) break;
        const close = find(text, ">", open);
        if (close === null) break;
        if (startsAt(text, "</p>", open) || startsAt(text, "<br", open)) put(output, "\n");
        i = close + 1;
    }
    return finish(output);
}

// Markdown for use inside a line: one paragraph loses its element.
export function renderInline(text: string): string {
    const html = renderMarkdown(text);
    const end = length(html);
    if (!startsAt(html, "<p>", 0) || !startsAt(html, "</p>\n", end < 5 ? 0 : end - 5)) return html;
    if (find(html, "<p>", 1) !== null) return html;
    const inner = slice(html, 3, end - 5);
    return inner;
}

export function addMarkup(operations: mut<Operations>): void {
    operations.add("safeHTML safe.HTML", 1, 1, (input: Arguments): Value => new Safe<Html>(input.text(0)));
    operations.add("safeURL safe.URL", 1, 1, (input: Arguments): Value => new Safe<Url>(input.text(0)));
    operations.add("safeJS safe.JS safeJSStr safe.JSStr", 1, 1, (input: Arguments): Value => new Safe<Script>(input.text(0)));
    operations.add("safeCSS safe.CSS", 1, 1, (input: Arguments): Value => new Safe<Style>(input.text(0)));
    operations.add("safeHTMLAttr safe.HTMLAttr", 1, 1, (input: Arguments): Value => new Safe<Attribute>(input.text(0)));
    operations.add("htmlEscape transform.HTMLEscape", 1, 1, (input: Arguments): Value => escapeText(input.text(0)));
    operations.add("htmlUnescape transform.HTMLUnescape", 1, 1, (input: Arguments): Value => unescape(input.text(0)));
    operations.add("plainify transform.Plainify", 1, 1, (input: Arguments): Value => plainText(input.text(0)));
    operations.add("markdownify transform.Markdownify", 1, 1, (input: Arguments): Value => new Safe<Html>(renderInline(input.text(0))));
    operations.add("md5 crypto.MD5", 1, 1, (input: Arguments): Value => digest("md5", input.text(0)));
    operations.add("sha1 crypto.SHA1", 1, 1, (input: Arguments): Value => digest("sha1", input.text(0)));
    operations.add("sha256 crypto.SHA256", 1, 1, (input: Arguments): Value => digest("sha256", input.text(0)));
    operations.add("base64Encode encoding.Base64Encode", 1, 1, (input: Arguments): Value => encodeBase64(input.text(0)));
    operations.add("base64Decode encoding.Base64Decode", 1, 1, (input: Arguments): Value => decodeBase64(input.text(0)));
}
