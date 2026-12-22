import { createReadStream, existsSync, readFileSync, statSync, watch } from "node:fs";
import { createServer } from "node:http";
import { extname, join, relative, resolve, sep } from "node:path";
import { pipeline } from "node:stream";

const types = {
    ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8", ".json": "application/json", ".xml": "application/xml; charset=utf-8",
    ".txt": "text/plain; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
    ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".ico": "image/x-icon", ".woff": "font/woff",
    ".woff2": "font/woff2", ".wasm": "application/wasm", ".pdf": "application/pdf", ".mp4": "video/mp4", ".webm": "video/webm",
};

const events = "/__tsumo/changes";
const reload = `<script>new EventSource("${events}").onmessage = () => location.reload();</script>`;

function fileFor(root, address) {
    let path;
    try {
        path = decodeURIComponent(new URL(address, "http://local").pathname);
    } catch {
        return null;
    }
    const file = resolve(join(root, path));
    if (path.includes("\0") || (file !== root && !file.startsWith(root + sep)) || !existsSync(file)) return null;
    if (!statSync(file).isDirectory()) return file;
    const index = join(file, "index.html");
    return existsSync(index) ? index : null;
}

export async function serve({ request, bind, port, watch: follows, build }) {
    const readers = new Set();
    const make = async () => {
        try {
            console.log(await build());
            for (const reader of readers) reader.write("data: new\n\n");
        } catch (error) {
            console.error(error.message);
        }
    };
    const base = new URL(request.base).pathname;

    const server = createServer((input, output) => {
        if (input.url === events) {
            output.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
            output.write("\n");
            readers.add(output);
            output.on("close", () => readers.delete(output));
            return;
        }
        if (input.method !== "GET" && input.method !== "HEAD") return output.writeHead(405, { allow: "GET, HEAD" }).end();
        const address = input.url.startsWith(base) ? "/" + input.url.slice(base.length) : null;
        let file = address === null ? null : fileFor(request.target, address);
        const missing = file === null;
        if (missing) file = fileFor(request.target, "/404.html");
        if (file === null) return output.writeHead(404, { "content-type": types[".txt"] }).end("There is no such page.\n");
        const ending = extname(file).toLowerCase();
        const headers = { "content-type": types[ending] ?? "application/octet-stream", "cache-control": "no-store" };
        output.writeHead(missing ? 404 : 200, headers);
        if (input.method === "HEAD") return output.end();
        if (ending !== ".html" || !follows) return pipeline(createReadStream(file), output, () => {});
        const text = readFileSync(file, "utf8");
        const end = text.lastIndexOf("</body>");
        output.end(end < 0 ? text + reload : text.slice(0, end) + reload + text.slice(end));
    });
    await new Promise((done, fail) => server.once("error", fail).listen(port, bind, done));
    await make();
    console.log(`Serving ${request.base} from ${request.source}. Stop with Ctrl+C.`);
    if (!follows) return;

    let timer = null;
    let running = Promise.resolve();
    const own = relative(request.source, request.target);
    const changed = (event, name) => {
        if (name === null || name === own || name.startsWith(own + sep) || name.startsWith(".tsumo-") || name.startsWith(".git" + sep)) return;
        clearTimeout(timer);
        timer = setTimeout(() => { running = running.then(make); }, 60);
    };
    watch(request.source, { recursive: true }, changed);
    const mounts = join(request.source, "tsumo.docs.json");
    if (!existsSync(mounts)) return;
    for (const { source } of JSON.parse(readFileSync(mounts, "utf8")).mounts ?? []) {
        const folder = resolve(request.source, source);
        if (relative(request.source, folder).startsWith("..") && existsSync(folder)) watch(folder, { recursive: true }, changed);
    }
}
