import type { Shared } from "tsonic/resources";
import { highlight } from "../highlight/highlight.js";
import { languageOf } from "../highlight/languages.js";
import { settingsOf } from "../highlight/options.js";
import { NoHooks } from "../markdown/hooks.js";
import { renderDocument, type Style as TextStyle } from "../markdown/writer.js";
import { digest, encodeBase64, decodeBase64 } from "../native/digests.js";
import { find, length, slice, startsAt } from "../native/text.js";
import { plainText } from "../plain.js";
import { unescape } from "../markdown/scan.js";
import { escapeText } from "../template/escape.js";
import type { Operations } from "../template/operations.js";
import type { Arguments } from "../template/run.js";
import { show } from "../template/show.js";
import { Attribute, Html, Safe, Script, Style, type Table, Url, type Value } from "../template/value.js";

// Markdown for use inside a line.
export function renderInline(text: string, style: TextStyle): string {
    let hooks = new NoHooks();
    const document = renderDocument<NoHooks>(text, style, hooks);
    return withoutParagraph(document.html);
}

// One paragraph loses its element.
export function withoutParagraph(html: string): string {
    const end = length(html);
    if (!startsAt(html, "<p>", 0) || !startsAt(html, "</p>\n", end < 5 ? 0 : end - 5)) return html;
    if (find(html, "<p>", 1) !== null) return html;
    const inner = slice(html, 3, end - 5);
    return inner;
}

// `highlight CODE LANGUAGE [OPTIONS]`, with options in a table or a text.
function highlighted(input: mut<Arguments>): Value {
    const options = input.size() > 2 ? input.value(2) : null;
    if (is<Shared<Table>>(options)) return new Safe<Html>(highlight(input.text(0), input.text(1), options.value));
    return new Safe<Html>(highlight(input.text(0), input.text(1), settingsOf(show(options), true)));
}

export function addMarkup(operations: mut<Operations>): void {
    operations.add("safeHTML safe.HTML", 1, 1, (input: mut<Arguments>): Value => new Safe<Html>(input.text(0)));
    operations.add("safeURL safe.URL", 1, 1, (input: mut<Arguments>): Value => new Safe<Url>(input.text(0)));
    operations.add("safeJS safe.JS safeJSStr safe.JSStr", 1, 1, (input: mut<Arguments>): Value => new Safe<Script>(input.text(0)));
    operations.add("safeCSS safe.CSS", 1, 1, (input: mut<Arguments>): Value => new Safe<Style>(input.text(0)));
    operations.add("safeHTMLAttr safe.HTMLAttr", 1, 1, (input: mut<Arguments>): Value => new Safe<Attribute>(input.text(0)));
    operations.add("htmlEscape transform.HTMLEscape", 1, 1, (input: mut<Arguments>): Value => escapeText(input.text(0)));
    operations.add("htmlUnescape transform.HTMLUnescape", 1, 1, (input: mut<Arguments>): Value => unescape(input.text(0)));
    operations.add("plainify transform.Plainify", 1, 1, (input: mut<Arguments>): Value => plainText(input.text(0)));
    operations.add("markdownify transform.Markdownify", 1, 1, (input: mut<Arguments>): Value => new Safe<Html>(renderInline(input.text(0), input.templates.style)));
    operations.add("highlight transform.Highlight", 2, 3, highlighted);
    operations.add("transform.CanHighlight", 1, 1, (input: mut<Arguments>): Value => languageOf(input.text(0)) !== null);
    operations.add("md5 crypto.MD5", 1, 1, (input: mut<Arguments>): Value => digest("md5", input.text(0)));
    operations.add("sha1 crypto.SHA1", 1, 1, (input: mut<Arguments>): Value => digest("sha1", input.text(0)));
    operations.add("sha256 crypto.SHA256", 1, 1, (input: mut<Arguments>): Value => digest("sha256", input.text(0)));
    operations.add("base64Encode encoding.Base64Encode", 1, 1, (input: mut<Arguments>): Value => encodeBase64(input.text(0)));
    operations.add("base64Decode encoding.Base64Decode", 1, 1, (input: mut<Arguments>): Value => decodeBase64(input.text(0)));
}
