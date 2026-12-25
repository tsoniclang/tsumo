// Template functions for Markdown, highlighting, digests and encoding.
import { digest } from "../files/digests";
import { decodeBase64, encodeBase64 } from "../text/encoding";
import { highlight } from "../highlight/highlight";
import { languageOf } from "../highlight/languages";
import { settingsOf } from "../highlight/options";
import { NoHooks } from "../markdown/hooks";
import { unescape } from "../markdown/html/scan";
import { renderDocument, type Style as TextStyle } from "../markdown/writer";
import { plainText } from "../text/plain";
import { escapeText } from "../format/escape";
import { Entry, type Operations } from "../values/operations";
import type { Arguments } from "../values/arguments";
import { argumentText, show } from "../format/show";
import { Attribute, Html, Safe, Script, Style, type Table, Url, type Value } from "../values/value";

// Markdown for use inside a line.
export function renderInline(text: string, style: TextStyle): string {
    let hooks = new NoHooks();
    const document = renderDocument<NoHooks>(text, style, hooks);
    return withoutParagraph(document.html);
}

// One paragraph loses its element.
export function withoutParagraph(html: string): string {
    const start = html.start.after("<p>");
    if (start === null || !html.endsWith("</p>\n")) return html;
    if (html.find("<p>", start) !== null) return html;
    const close = html.findLast("</p>\n");
    if (close === null) return html;
    return html.slice(start, close);
}

// `highlight CODE LANGUAGE [OPTIONS]`, with options in a table or a text.
function highlighted(input: mut<Arguments>): Value {
    const options = input.size() > 2 ? input.value(2) : null;
    if (is<Shared<Table>>(options)) {
        return new Safe<Html>(highlight(argumentText(input, 0), argumentText(input, 1), options.value));
    }
    return new Safe<Html>(highlight(argumentText(input, 0), argumentText(input, 1), settingsOf(show(options), true)));
}

function decodedBase64(text: string): string {
    const data = decodeBase64(text);
    if (data === null) return "";
    return string.fromBytes(data) ?? "";
}

export function addMarkup(operations: mut<Operations>): void {
    operations.entries.add(new Entry("safeHTML safe.HTML", 1, 1, (input: mut<Arguments>): Value => new Safe<Html>(argumentText(input, 0))));
    operations.entries.add(new Entry("safeURL safe.URL", 1, 1, (input: mut<Arguments>): Value => new Safe<Url>(argumentText(input, 0))));
    operations.entries.add(new Entry("safeJS safe.JS safeJSStr safe.JSStr", 1, 1,
        (input: mut<Arguments>): Value => new Safe<Script>(argumentText(input, 0))));
    operations.entries.add(new Entry("safeCSS safe.CSS", 1, 1, (input: mut<Arguments>): Value => new Safe<Style>(argumentText(input, 0))));
    operations.entries.add(new Entry("safeHTMLAttr safe.HTMLAttr", 1, 1,
        (input: mut<Arguments>): Value => new Safe<Attribute>(argumentText(input, 0))));
    operations.entries.add(new Entry("htmlEscape transform.HTMLEscape", 1, 1,
        (input: mut<Arguments>): Value => escapeText(argumentText(input, 0))));
    operations.entries.add(new Entry("htmlUnescape transform.HTMLUnescape", 1, 1,
        (input: mut<Arguments>): Value => unescape(argumentText(input, 0))));
    operations.entries.add(new Entry("plainify transform.Plainify", 1, 1,
        (input: mut<Arguments>): Value => plainText(argumentText(input, 0))));
    operations.entries.add(new Entry("markdownify transform.Markdownify", 1, 1,
        (input: mut<Arguments>): Value => new Safe<Html>(
            renderInline(argumentText(input, 0), input.templates.style))));
    operations.entries.add(new Entry("highlight transform.Highlight", 2, 3, highlighted));
    operations.entries.add(new Entry("transform.CanHighlight", 1, 1,
        (input: mut<Arguments>): Value => languageOf(argumentText(input, 0)) !== null));
    operations.entries.add(new Entry("md5 crypto.MD5", 1, 1, (input: mut<Arguments>): Value => digest("md5", argumentText(input, 0))));
    operations.entries.add(new Entry("sha1 crypto.SHA1", 1, 1, (input: mut<Arguments>): Value => digest("sha1", argumentText(input, 0))));
    operations.entries.add(new Entry("sha256 crypto.SHA256", 1, 1, (input: mut<Arguments>): Value => digest("sha256", argumentText(input, 0))));
    operations.entries.add(new Entry("base64Encode encoding.Base64Encode", 1, 1,
        (input: mut<Arguments>): Value => encodeBase64(argumentText(input, 0).toBytes())));
    operations.entries.add(new Entry("base64Decode encoding.Base64Decode", 1, 1,
        (input: mut<Arguments>): Value => decodedBase64(argumentText(input, 0))));
}
