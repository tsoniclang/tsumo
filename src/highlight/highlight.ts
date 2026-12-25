// Writes highlighted code as HTML styled by the site's style sheet.
import { putAttribute, putEscaped } from "../markdown/html/elements";
import { Output } from "../text/output";
import type { Table } from "../values/value";
import { Code, Elements } from "./code";
import { type Language, languageOf } from "./languages";
import { ChosenLines } from "./options";
import { Painter } from "./painter";
import { Settings } from "./settings";

function paint(language: Language, source: string, painter: mut<Painter<ChosenLines>>): void {
    if (is<Code>(language)) language.paint<ChosenLines>(source, painter);
    else if (is<Elements>(language)) language.paint<ChosenLines>(source, painter);
    else if (is<Settings>(language)) language.paint<ChosenLines>(source, painter);
    else language.paint<ChosenLines>(source, painter);
}

function putCode(output: mut<Output>, name: string): void {
    output.put("<code");
    if (name !== "") {
        putAttribute(output, "class", "language-" + name);
        putAttribute(output, "data-lang", name);
    }
    output.put(">");
}

// Writes code with a class on each part. The style sheet of a site gives the colours.
export function highlight(source: string, name: string, options: Table): string {
    const language = languageOf(name);
    let output = new Output();
    if (language === null) {
        output.put("<pre tabindex=\"0\">");
        putCode(output, name);
        putEscaped(output, source);
        output.put("</code></pre>");
        return output.finish();
    }
    const lines = new ChosenLines(options);
    let painter = new Painter<ChosenLines>(lines);
    paint(language, source, painter);
    output.put("<div class=\"highlight\"><pre tabindex=\"0\" class=\"chroma\">");
    putCode(output, name);
    output.put(painter.finish());
    output.put("</code></pre></div>");
    return output.finish();
}
