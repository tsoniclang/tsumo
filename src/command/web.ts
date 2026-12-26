// The preview's HTTP replies, live reload stream, watches and timer.
import { EventEmitter, EventSubscription, on } from "node:events";
import { createReadStream, FSWatcher, watch, WatchEvent, WatchOptions } from "node:fs";
import { ServerResponse } from "node:http";
import { sep } from "node:path";
import { pipeline } from "node:stream";
import { setTimeout, Timeout } from "node:timers";
import { report } from "../files/files";

function begin(output: ServerResponse, status: uint32, kind: string): void {
    output.setHeader("content-type", kind);
    output.setHeader("cache-control", "no-store");
    if (status === 405) output.setHeader("allow", "GET, HEAD");
    output.writeHead(status);
}

export function sendText(output: ServerResponse, status: uint32, kind: string, text: string): Task<void> {
    begin(output, status, kind);
    return text.isEmpty ? output.end() : output.end(text);
}

export function sendFile(output: owned<ServerResponse>, status: uint32, kind: string, path: string): Task<void> {
    begin(output, status, kind);
    return pipeline(createReadStream(path), move(output));
}

// Each connection waits for a successful build or its own close, including
// events that arrive while a write is suspended.
async function changes(
    output: owned<ServerResponse>, events: owned<AsyncSequence<boolean>>,
    built: owned<EventSubscription>, closed: owned<EventSubscription>
): Task<void> {
    try {
        begin(output, 200, "text/event-stream");
        await output.write("\n");
        for await (const ready of move(events)) {
            if (!ready || output.writableEnded()) return;
            await output.write("data: new\n\n");
        }
    } catch {
        output.close();
    } finally {
        built.close();
        closed.close();
    }
}

export class Reload {
    private readonly pages: EventEmitter<boolean>;
    private readonly timeout: Mutex<Timeout | null>;

    constructor() {
        this.pages = new EventEmitter<boolean>();
        this.timeout = new Mutex<Timeout | null>(null);
        this.pages.setMaxListeners(0);
    }

    subscribe(output: owned<ServerResponse>): Task<void> {
        const reader = new Shared<EventEmitter<boolean>>(new EventEmitter<boolean>());
        const events = on(reader.value, "notice");
        const next = copy(reader);
        const built = this.pages.on("built", move((ready: boolean): void => {
            next.value.emit("notice", ready);
        }));
        const closed = output.onClose(move((): void => { reader.value.emit("notice", false); }));
        return changes(move(output), move(events), move(built), move(closed));
    }

    announce(): void {
        this.pages.emit("built", true);
    }

    later(action: owned<() => void>): void {
        using guard = this.timeout.lock();
        if (guard.value !== null && !guard.value.isClosed()) {
            guard.value.refresh();
            return;
        }
        guard.value = setTimeout(move(action), 60);
    }

    close(): void {
        using guard = this.timeout.lock();
        if (guard.value !== null) guard.value.close();
    }
}

export function follow(folder: string, changed: owned<(path: string) => void>): FSWatcher | null {
    let options = new WatchOptions();
    options.recursive = true;
    try {
        const watcher = watch(folder, options, move((event: WatchEvent): void => {
            if (event.filename === null) return;
            try { changed(event.filename.split(sep()).join("/")); }
            catch (error) { report(error.message); }
        }));
        watcher.onError((error: Error): void => { report(error.message); });
        return move(watcher);
    } catch (error) {
        report(error.message);
        return null;
    }
}
