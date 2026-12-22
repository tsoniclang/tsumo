import { renderMarkdown } from "./html.js";
import { readText, writeText } from "./native/files.js";

export { renderMarkdown } from "./html.js";

export function build(source: string, target: string): void {
    writeText(target, renderMarkdown(readText(source)));
}
