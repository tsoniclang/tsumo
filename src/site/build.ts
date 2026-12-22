import { Shared } from "tsonic/resources";
import { Assets } from "../assets/library.js";
import { type Content, Stored } from "../assets/resource.js";
import { flagIn, folded, readData, readFolder, textIn, textsIn } from "../data/read.js";
import { programValue } from "../functions/program.js";
import { standardOperations } from "../functions/standard.js";
import { append, at, count, type List } from "../native/list.js";
import { fileCount, fileName, isFile, openFolder, report } from "../native/files.js";
import { builder, compareText, concat, finish, length, put, slice, startsAt } from "../native/text.js";
import { sortedPositions } from "../order.js";
import { endsWith, folderOf, joinPath } from "../paths.js";
import { unescape } from "../markdown/scan.js";
import { Style } from "../markdown/writer.js";
import { type Part, type Publication, State } from "../state.js";
import { putQuoted, show } from "../template/show.js";
import { Templates, type View } from "../template/templates.js";
import { Table, tableOf } from "../template/value.js";
import { readConfig, type Request } from "./config.js";
import { readContent } from "./content.js";
import { documentsFile, readDocuments, readNavigation } from "./documents.js";
import { feedOf, redirectTo, sitemapOf } from "./feeds.js";
import { layoutOf, readLayouts } from "./layouts.js";
import { readTranslations } from "./translations.js";
import { Library } from "./library.js";
import { fileAddress, siteAddress } from "./links.js";
import { readMenus } from "./menus.js";
import { Output, pageFile } from "./output.js";
import { emptyFront, Page } from "./page.js";
import { partFolder } from "./pager.js";
import type { Rendered } from "./rendered.js";
import { renderTexts } from "./texts.js";
import { Book, ownStores, pageValue, siteValue } from "./views.js";

// The page that a server shows for an unknown address. It is in no list.
function addMissingPage(library: mut<Library>): void {
    let page = new Page("404", "/404", "", "", "", emptyFront("404"), false);
    page.name("404 Page not found");
    page.address = "404.html";
    append<Page>(library.pages, move(page));
}

function copyStatic(output: mut<Output>, root: string): void {
    const folder = openFolder(root);
    for (let i: uint32 = 0; i < fileCount(folder); i += 1) {
        const name = fileName(folder, i);
        if (!output.has(name)) output.copy(name, joinPath(root, name));
    }
}

// The pages in the form that the search of a documentation site reads.
function searchIndex(library: Library, texts: List<Rendered>): string {
    const order = sortedPositions(library.size(), (first: uint32, second: uint32): boolean =>
        compareText(library.page(first).address, library.page(second).address) < 0);
    let output = builder();
    put(output, "[");
    let first = true;
    for (let i: uint32 = 0; i < count(order); i += 1) {
        const page = library.page(at(order, i));
        const mount = page.mount;
        if (page.file === "" || mount === null) continue;
        put(output, first ? "{\"title\":" : ",\n{\"title\":");
        first = false;
        putQuoted(output, page.title);
        put(output, ",\"url\":");
        putQuoted(output, siteAddress(library, page.address));
        put(output, ",\"mount\":");
        putQuoted(output, at(library.mounts, mount).name);
        put(output, ",\"text\":");
        putQuoted(output, unescape(at(texts, at(order, i)).plain));
        put(output, "}");
    }
    put(output, "]\n");
    return finish(output);
}

// Writes a page. If its template divides a list, there is a file for each part.
function writeParts(output: mut<Output>, templates: Templates, view: View, book: Book, id: uint32, owner: string, state: mut<State>): void {
    const page = book.page(id);
    state.start(1);
    output.write(pageFile(page.address), show(templates.render(view, pageValue(book, id), state)), owner);
    const part: borrow<Part | null> = state.part;
    const total: uint32 = part === null || !page.node() ? 0 : part.total();
    if (total === 0) return;
    output.write(pageFile(concat(page.address, partFolder(1))), redirectTo(book.library.value, page), owner);
    for (let number: uint32 = 2; number <= total; number += 1) {
        state.start(number);
        output.write(pageFile(concat(page.address, partFolder(number))), show(templates.render(view, pageValue(book, id), state)), owner);
    }
}

function writePages(output: mut<Output>, templates: Templates, book: Book, state: mut<State>): void {
    const library: borrow<Library> = book.library.value;
    for (let id: uint32 = 0; id < library.size(); id += 1) {
        const page = library.page(id);
        const owner = page.file === "" ? page.path : joinPath(page.root, page.file);
        if (page.kind === "404") {
            const view = layoutOf(templates, page);
            if (view !== null && !output.has("404.html")) output.write("404.html", show(templates.render(view, pageValue(book, id), state)), owner);
        } else if (library.config.makes(page.kind)) {
            const view = layoutOf(templates, page);
            if (view === null) report(concat(concat(concat("There is no layout for the ", page.kind), " "), page.path));
            else writeParts(output, templates, view, book, id, owner, state);
        }
        for (let j: uint32 = 0; j < count(page.files); j += 1) output.copy(fileAddress(page, at(page.files, j)), joinPath(page.root, at(page.files, j)));
        const old = textsIn(page.params.value, "aliases");
        for (let j: uint32 = 0; j < count(old); j += 1) {
            const alias = at(old, j);
            const near = startsAt(alias, "/", 0) ? slice(alias, 1, length(alias)) : joinPath(folderOf(folderOf(page.address)), alias);
            const place = endsWith(near, "/") || endsWith(near, ".html") ? near : concat(near, "/");
            output.write(pageFile(place), redirectTo(library, page), owner);
        }
    }
}

function writeFeeds(output: mut<Output>, book: Book, texts: List<Rendered>): void {
    const library: borrow<Library> = book.library.value;
    if (library.config.makes("rss")) {
        for (let id: uint32 = 0; id < library.size(); id += 1) {
            const page = library.page(id);
            const path = concat(page.address, "index.xml");
            if (page.node() && library.config.makes(page.kind) && !output.has(path)) output.write(path, feedOf(library, texts, id), page.path);
        }
    }
    if (library.config.makes("sitemap") && !output.has("sitemap.xml")) output.write("sitemap.xml", sitemapOf(library), "the sitemap");
}

// The site can have a layout for the file that tells search engines what to read.
function writeRobots(output: mut<Output>, templates: Templates, book: Book, state: mut<State>): void {
    const library: borrow<Library> = book.library.value;
    const name = "robots.txt";
    if (!library.config.flag("enableRobotsTXT", false) || output.has(name)) return;
    const layout = templates.find(name);
    const home = library.find("/");
    if (layout === null || home === null) output.write(name, "User-agent: *\n", name);
    else output.write(name, show(templates.call(layout, pageValue(book, home), state)), name);
}

// Writes the files that templates asked for, unless the site has them already.
function publish(output: mut<Output>, files: List<Publication>): void {
    for (let i: uint32 = 0; i < count(files); i += 1) {
        const file = at(files, i);
        const content: borrow<Content> = file.content;
        if (output.has(file.path)) continue;
        if (is<Stored>(content)) output.copy(file.path, content.path);
        else output.write(file.path, content.text, "a template");
    }
}

// Makes a site and returns the number of its files.
export function buildSite(request: Request): uint32 {
    const config = readConfig(request);
    const theme = config.theme === "" ? "" : joinPath(request.themes === "" ? joinPath(request.source, "themes") : request.themes, config.theme);
    const mounted = joinPath(request.source, documentsFile);
    const documents = isFile(mounted);
    const settings = documents ? folded(readData(mounted, "json")) : null;
    const table = is<Shared<Table>>(settings) ? copy(settings) : new Shared<Table>(new Table(true));
    let library = new Library(move(config), tableOf(readFolder(joinPath(request.source, "data"), "")), documents, flagIn(table.value, "strictLinks"));
    if (documents) readDocuments(library, request, table.value);
    else readContent(library, request);
    library.arrange();
    addMissingPage(library);
    if (documents) readNavigation(library, request.source);
    const menus = readMenus(library);
    library.menus = move(menus);

    const base = library.config.base;
    const style = new Style(true, documents || library.config.flag("markup.goldmark.renderer.unsafe", false),
        library.config.flag("markup.goldmark.extensions.typographer", true), library.config.flag("markup.highlight.codeFences", true));
    const language = library.config.language;
    const pages = library.size();
    const book = new Book(new Shared<Library>(move(library)));
    const program = programValue(request.environment, book.library.value.data, request.server);
    let assets = new Assets();
    assets.add(joinPath(request.source, "assets"));
    if (theme !== "") assets.add(joinPath(theme, "assets"));
    let templates = new Templates(standardOperations(), siteValue(book), move(program), request.now, request.source, base, move(assets), style);
    readLayouts(templates, joinPath(request.source, "layouts"));
    if (theme !== "") readLayouts(templates, joinPath(theme, "layouts"));
    readLayouts(templates, request.standard);
    readTranslations(templates, joinPath(request.source, "i18n"), language);
    if (theme !== "") readTranslations(templates, joinPath(theme, "i18n"), language);
    let state = new State(pages + ownStores);
    renderTexts(templates, book, state);

    let output = new Output(request.target);
    copyStatic(output, joinPath(request.source, "static"));
    if (theme !== "") copyStatic(output, joinPath(theme, "static"));
    writePages(output, templates, book, state);
    writeRobots(output, templates, book, state);
    if (!documents) writeFeeds(output, book, state.texts);
    else if (flagIn(table.value, "search")) {
        const name = textIn(table.value, "searchFile");
        output.write(name === "" ? "search.json" : name, searchIndex(book.library.value, state.texts), "the search index");
    }
    publish(output, state.published);
    return output.size;
}
