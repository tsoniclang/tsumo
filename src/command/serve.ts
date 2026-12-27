// The preview: which file an address means, and when a change starts a build.
import { existsSync, FSWatcher, statSync } from "node:fs";
import { createServer, IncomingMessage, ServerResponse } from "node:http";
import { extname, join, relative, resolve, sep } from "node:path";
import { stdout } from "node:process";
import { folded, readData, textIn } from "../data/read";
import { bytesOfHex } from "../text/encoding";
import { isFile, readText, report } from "../files/files";
import { basePath } from "../format/links";
import type { Request } from "../site/pages/config";
import { documentsFile } from "../site/documents";
import type { Items, Table } from "../values/value";
import { buildInto, inside } from "./build";
import { follow, Reload, sendFile, sendText } from "./web";

const reload: string = '<script>new EventSource("/__tsumo/changes").onmessage = () => location.reload();</script>';
const plain: string = "text/plain; charset=utf-8";

const endings: string[21] = [".html", ".css", ".js", ".mjs", ".json", ".xml", ".txt", ".svg", ".png", ".jpg", ".jpeg",
    ".gif", ".webp", ".avif", ".ico", ".woff", ".woff2", ".wasm", ".pdf", ".mp4", ".webm"];
const kinds: string[21] = ["text/html; charset=utf-8", "text/css; charset=utf-8", "text/javascript; charset=utf-8",
    "text/javascript; charset=utf-8", "application/json", "application/xml; charset=utf-8", "text/plain; charset=utf-8",
    "image/svg+xml", "image/png", "image/jpeg", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/x-icon",
    "font/woff", "font/woff2", "application/wasm", "application/pdf", "video/mp4", "video/webm"];

function kindOf(ending: string): string {
    for (let i: uint32 = 0; i < 21; i += 1) {
        if (endings[i] === ending) return kinds[i];
    }
    return "application/octet-stream";
}

function addBytes(bytes: mut<uint8[]>, more: uint8[]): void {
    for (const byte of more) bytes.add(byte);
}

// The path in an address, without its question and with its escapes read. Null if it is no path.
function pathOf(address: string): string | null {
    const end = address.find("?") ?? address.find("#") ?? address.end;
    let bytes: uint8[] = [];
    let at = address.start;
    while (at < end) {
        const next = at.next() ?? end;
        if ((at.code ?? 0) !== "%".code) {
            addBytes(bytes, address.slice(at, next).toBytes());
            at = next;
            continue;
        }
        const last = next.next();
        if (last === null || last >= end) return null;
        const after = last.next() ?? end;
        try {
            addBytes(bytes, bytesOfHex(address.slice(next, after)));
        } catch (error) {
            return null;
        }
        at = after;
    }
    return string.fromBytes(bytes);
}

// A file of the site. A folder means its index.html.
function fileFor(root: string, address: string): string | null {
    const path = pathOf(address);
    if (path === null || path.contains("\0")) return null;
    const file = resolve(join(root, path));
    if (!inside(file, root) || !existsSync(file)) return null;
    if (!statSync(file).isDirectory()) return file;
    const index = join(file, "index.html");
    return existsSync(index) ? index : null;
}

class Preview {
    readonly request: Request;
    readonly watch: boolean;
    readonly reload: Reload;
    private readonly base: string;      // the path of the home page
    private readonly own: string;       // the destination below the source

    constructor(request: owned<Request>, watch: boolean) {
        this.base = basePath(request.base);
        this.own = relative(request.source, request.target).split(sep()).join("/");
        this.watch = watch;
        this.reload = new Reload();
        this.request = move(request);
    }

    answer(input: IncomingMessage, output: owned<ServerResponse>): Task<void> {
        const method = input.method ?? "";
        const address = input.url ?? "";
        if (method !== "GET" && method !== "HEAD") return sendText(output, 405, plain, "");
        if (address === "/__tsumo/changes") {
            if (method === "HEAD") return sendText(output, 200, "text/event-stream", "");
            return this.reload.subscribe(move(output));
        }
        const rest = address.start.after(this.base);
        const found = rest === null ? null : fileFor(this.request.target, "/" + address.slice(rest));
        const file = found ?? fileFor(this.request.target, "/404.html");
        if (file === null) {
            return sendText(output, 404, plain, method === "HEAD" ? "" : "There is no such page.\n");
        }
        const status: uint32 = found === null ? 404 : 200;
        const ending = extname(file).lower();
        if (method === "HEAD") return sendText(output, status, kindOf(ending), "");
        if (ending !== ".html" || !this.watch) return sendFile(move(output), status, kindOf(ending), file);
        const text = readText(file);
        const end = text.findLast("</body>") ?? text.end;
        return sendText(output, status, kindOf(ending), text.slice(text.start, end) + reload + text.slice(end));
    }

    // A mistake is shown, and the last good site stays.
    rebuild(): void {
        try {
            stdout().write(buildInto(this.request, true) + "\n");
            this.reload.announce();
        } catch (error) {
            report(error.message);
        }
    }

    concerns(path: string): boolean {
        return path !== this.own && !path.startsWith(this.own + "/") && !path.startsWith(".tsumo-") && !path.startsWith(".git/");
    }
}

function followFolder(preview: Shared<Preview>, folder: string, watchers: mut<FSWatcher[]>): void {
    const owner = preview.weak();
    const watcher = follow(folder, move((path: string): void => {
        const live = owner.upgrade();
        if (live === null || !live.value.concerns(path)) return;
        const next = copy(owner);
        live.value.reload.later(move((): void => {
            const current = next.upgrade();
            if (current !== null) current.value.rebuild();
        }));
    }));
    if (watcher !== null) watchers.add(move(watcher));
}

// Mounts can be outside of the source.
function followMounts(preview: Shared<Preview>, watchers: mut<FSWatcher[]>): void {
    const source = preview.value.request.source;
    const file = join(source, documentsFile);
    if (!isFile(file)) return;
    const settings = folded(readData(file, "json"));
    if (!is<Shared<Table>>(settings)) return;
    const mounts = settings.value.get("mounts");
    if (!is<Shared<Items>>(mounts)) return;
    for (let i: uint32 = 0; i < mounts.value.values.count; i += 1) {
        const mount = copy(mounts.value.values[i]);
        if (!is<Shared<Table>>(mount)) continue;
        const folder = resolve(source, textIn(mount.value, "source"));
        if (relative(source, folder).startsWith("..") && existsSync(folder)) followFolder(preview, folder, watchers);
    }
}

function start(preview: Shared<Preview>, watchers: mut<FSWatcher[]>): void {
    preview.value.rebuild();
    const request: borrow<Request> = preview.value.request;
    stdout().write(`Serving ${request.base} from ${request.source}. Stop with Ctrl+C.\n`);
    if (!preview.value.watch) return;
    followFolder(preview, request.source, watchers);
    try {
        followMounts(preview, watchers);
    } catch (error) {
        report(error.message);
    }
}

export async function serve(request: owned<Request>, bind: owned<string>, port: uint32, watch: boolean): Task<void> {
    const preview = new Shared<Preview>(new Preview(move(request), watch));
    const answering = copy(preview);
    const server = createServer(move((input: owned<IncomingMessage>, output: owned<ServerResponse>): Task<void> => {
        return answering.value.answer(input, move(output));
    }));
    await server.listen(port, bind);
    let watchers: FSWatcher[] = [];
    try {
        start(preview, watchers);
        await server.closed();
    } finally {
        for (const watcher of watchers) watcher.close();
        preview.value.reload.close();
    }
}
