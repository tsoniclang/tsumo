import { Shared } from "tsonic/resources";
import { flagIn, folded, readData, readFolder, textIn, textsIn } from "../data/read.js";
import { programValue } from "../functions/program.js";
import { standardOperations } from "../functions/standard.js";
import { append, at, count } from "../native/list.js";
import { fileCount, fileName, isFile, openFolder, report } from "../native/files.js";
import { builder, compareText, concat, finish, length, put, slice, startsAt } from "../native/text.js";
import { sortedPositions } from "../order.js";
import { endsWith, folderOf, joinPath } from "../paths.js";
import { unescape } from "../markdown/scan.js";
import { putQuoted, show } from "../template/show.js";
import { Templates } from "../template/templates.js";
import { Table, tableOf } from "../template/value.js";
import { readConfig, type Request } from "./config.js";
import { readContent } from "./content.js";
import { documentsFile, readDocuments, readNavigation } from "./documents.js";
import { feedOf, redirectTo, sitemapOf } from "./feeds.js";
import { layoutOf, readLayouts } from "./layouts.js";
import { Library } from "./library.js";
import { fileAddress, siteAddress } from "./links.js";
import { readMenus } from "./menus.js";
import { Output, pageFile } from "./output.js";
import { emptyFront, Page } from "./page.js";
import { renderTexts, type Texts } from "./texts.js";
import { Book, pageValue, siteValue } from "./views.js";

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
function searchIndex(library: Library, texts: Texts): string {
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
        putQuoted(output, unescape(at(texts.pages, at(order, i)).plain));
        put(output, "}");
    }
    put(output, "]\n");
    return finish(output);
}

function writePages(output: mut<Output>, templates: Templates, book: Book): void {
    const library: borrow<Library> = book.library.value;
    for (let id: uint32 = 0; id < library.size(); id += 1) {
        const page = library.page(id);
        const owner = page.file === "" ? page.path : joinPath(page.root, page.file);
        if (page.kind === "404") {
            const view = layoutOf(templates, page);
            if (view !== null && !output.has("404.html")) output.write("404.html", show(templates.render(view, pageValue(book, id))), owner);
        } else if (library.config.makes(page.kind)) {
            const view = layoutOf(templates, page);
            if (view === null) report(concat(concat(concat("There is no layout for the ", page.kind), " "), page.path));
            else output.write(pageFile(page.address), show(templates.render(view, pageValue(book, id))), owner);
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

function writeFeeds(output: mut<Output>, book: Book): void {
    const library: borrow<Library> = book.library.value;
    const texts: borrow<Texts> = book.texts.value;
    if (library.config.makes("rss")) {
        for (let id: uint32 = 0; id < library.size(); id += 1) {
            const page = library.page(id);
            const path = concat(page.address, "index.xml");
            if (page.node() && library.config.makes(page.kind) && !output.has(path)) output.write(path, feedOf(library, texts, id), page.path);
        }
    }
    if (library.config.makes("sitemap") && !output.has("sitemap.xml")) output.write("sitemap.xml", sitemapOf(library), "the sitemap");
    if (library.config.flag("enableRobotsTXT", false) && !output.has("robots.txt")) output.write("robots.txt", "User-agent: *\n", "robots.txt");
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

    const texts = renderTexts(library);
    const base = library.config.base;
    const book = new Book(new Shared<Library>(move(library)), move(texts));
    const program = programValue(request.environment, book.library.value.data, request.server);
    let templates = new Templates(standardOperations(), siteValue(book), move(program), base);
    readLayouts(templates, joinPath(request.source, "layouts"));
    if (theme !== "") readLayouts(templates, joinPath(theme, "layouts"));

    let output = new Output(request.target);
    copyStatic(output, joinPath(request.source, "static"));
    if (theme !== "") copyStatic(output, joinPath(theme, "static"));
    writePages(output, templates, book);
    if (!documents) writeFeeds(output, book);
    else if (flagIn(table.value, "search")) {
        const name = textIn(table.value, "searchFile");
        output.write(name === "" ? "search.json" : name, searchIndex(book.library.value, book.texts.value), "the search index");
    }
    return output.size;
}
