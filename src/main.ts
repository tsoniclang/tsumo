// Runs the command and reports a mistake.
import { argv, exit, stderr, stdout } from "node:process";
import { join, resolve } from "node:path";
import { Arguments, help, readArguments, version } from "./command/arguments";
import { buildInto, requestFrom } from "./command/build";
import { newPage, newSite } from "./command/create";
import { serve } from "./command/serve";

export async function main(): Task<void> {
    try {
        await run();
    } catch (error) {
        stderr().write(error.message + "\n");
        exit(1);
    }
}

async function run(): Task<void> {
    let args = readArguments(argv(), 2);
    const command = args.words.count === 0 ? "build" : args.words[0];
    if (args.help || command === "help") {
        printLine(help);
        return;
    }
    if (command === "version") {
        printLine(version);
        return;
    }
    if (command === "new") {
        if (args.words.count === 3 && args.words[1] === "site") {
            printLine(newSite(args.words[2]));
            return;
        }
        if (args.words.count === 2 && args.words[1] !== "site") {
            printLine(newPage(args.source, args.words[1]));
            return;
        }
    }
    if (args.words.count > 1 || (command !== "build" && command !== "server")) throw new Error(help);
    if (command === "build") {
        printLine(buildInto(requestFrom(args, false), args.clean));
        return;
    }
    await runServer(args);
}

function runServer(args: mut<Arguments>): Task<void> {
    const port = readPort(args.port);
    const bind = args.bind === "" ? "127.0.0.1" : args.bind;
    if (args.destination === "") {
        const source = args.source === "" ? "." : args.source;
        args.destination = join(resolve(source), ".tsumo-server");
    }
    if (args.base === "") {
        const host = bind.find(":") !== null ? `[${bind}]` : bind;
        args.base = `http://${host}:${port}/`;
    }
    const request = requestFrom(args, true);
    return serve(move(request), copy(bind), port, args.watch);
}

function readPort(text: string): uint32 {
    if (text === "") return 1313;
    const port = uint32.parse(text);
    if (port === null) throw new Error("The port has to be a number up to 65535");
    if (port > 65535) throw new Error("The port has to be a number up to 65535");
    return port;
}

function printLine(text: string): void {
    stdout().write(text + "\n");
}
