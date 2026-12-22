import { jsonText, parseJson } from "./data/json.js";
import { parseToml } from "./data/toml.js";
import { parseYaml } from "./data/yaml.js";
import { renderMarkdown } from "./html.js";
import { readText, writeText } from "./native/files.js";

export { renderMarkdown } from "./html.js";

export function build(source: string, target: string): void {
    writeText(target, renderMarkdown(readText(source)));
}

export function convertData(format: string, text: string, name: string): string {
    if (format === "yaml") return jsonText(parseYaml(text, name, 1));
    if (format === "toml") return jsonText(parseToml(text, name));
    return jsonText(parseJson(text, name));
}
