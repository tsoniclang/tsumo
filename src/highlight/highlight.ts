import { putAttribute, putEscaped } from "../markdown/elements.js";
import { type Builder, builder, concat, finish, put } from "../native/text.js";
import type { Table } from "../template/value.js";
import { Code, Elements } from "./code.js";
import { type Language, languageOf } from "./languages.js";
import { ChosenLines } from "./options.js";
import { Painter } from "./painter.js";
import { Settings } from "./settings.js";

function paint(language: Language, source: string, painter: mut<Painter<ChosenLines>>): void {
    if (is<Code>(language)) language.paint<ChosenLines>(source, painter);
    else if (is<Elements>(language)) language.paint<ChosenLines>(source, painter);
    else if (is<Settings>(language)) language.paint<ChosenLines>(source, painter);
    else language.paint<ChosenLines>(source, painter);
}

function putCode(output: mut<Builder>, name: string): void {
    put(output, "<code");
    if (name !== "") {
        putAttribute(output, "class", concat("language-", name));
        putAttribute(output, "data-lang", name);
    }
    put(output, ">");
}

// Writes code with a class on each part. The style sheet of a site gives the colours.
export function highlight(source: string, name: string, options: Table): string {
    const language = languageOf(name);
    let output = builder();
    if (language === null) {
        put(output, "<pre tabindex=\"0\">");
        putCode(output, name);
        putEscaped(output, source);
        put(output, "</code></pre>");
        return finish(output);
    }
    const lines = new ChosenLines(options);
    let painter = new Painter<ChosenLines>(lines);
    paint(language, source, painter);
    put(output, "<div class=\"highlight\"><pre tabindex=\"0\" class=\"chroma\">");
    putCode(output, name);
    put(output, painter.finish());
    put(output, "</code></pre></div>");
    return finish(output);
}
