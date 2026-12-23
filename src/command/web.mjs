// The platform bridge for the preview server: HTTP, files and watching.
import { createReadStream, watch } from 'node:fs';
import { createServer } from 'node:http';
import { sep } from 'node:path';
import { pipeline } from 'node:stream';

const events = '/__tsumo/changes';
const readers = new Set();
const answers = new Map();
let next = 1;
let timer = null;

function begin(request, status, kind) {
    const answer = answers.get(request);
    if (answer === undefined) return null;
    answers.delete(request);
    const headers = { 'content-type': kind, 'cache-control': 'no-store' };
    if (status === 405) headers.allow = 'GET, HEAD';
    answer.output.writeHead(status, headers);
    return answer;
}

export function listen(host, port, ready, failed, asked) {
    const server = createServer((input, output) => {
        if (input.url === events) {
            output.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
            output.write('\n');
            readers.add(output);
            output.on('close', () => readers.delete(output));
            return;
        }
        const id = next;
        next += 1;
        answers.set(id, { output, head: input.method === 'HEAD' });
        asked(id, input.method, input.url);
    });
    server.once('error', error => failed(error.message));
    server.listen(port, host, () => ready());
}

export function sendText(request, status, kind, text) {
    const answer = begin(request, status, kind);
    if (answer === null) return;
    if (answer.head) answer.output.end();
    else answer.output.end(text);
}

export function sendFile(request, status, kind, path) {
    const answer = begin(request, status, kind);
    if (answer === null) return;
    if (answer.head) {
        answer.output.end();
        return;
    }
    pipeline(createReadStream(path), answer.output, () => {});
}

export function announce() {
    for (const reader of readers) {
        if (!reader.destroyed && !reader.writableEnded) reader.write('data: new\n\n');
    }
}

export function follow(folder, changed) {
    let watcher;
    try {
        watcher = watch(folder, { recursive: true });
    } catch (error) {
        process.stderr.write(error.message + '\n');
        return;
    }
    watcher.on('error', error => process.stderr.write(error.message + '\n'));
    watcher.on('change', (event, name) => {
        if (name === null) return;
        try {
            changed(name.split(sep).join('/'));
        } catch (error) {
            process.stderr.write(error.message + '\n');
        }
    });
}

export function later(milliseconds, action) {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
        timer = null;
        action();
    }, milliseconds);
}
