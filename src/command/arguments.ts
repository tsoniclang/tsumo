// The options of the command and the text of the help.
export const version = "0.1.0";

export const help = `Usage: tsumo [build] [options]      make the site
       tsumo server [options]       make it, serve it and follow changes
       tsumo new site FOLDER        start a site
       tsumo new PATH.md            start a page below content/
       tsumo version

  -s, --source FOLDER        the folder of the site (.)
  -d, --destination FOLDER   where the site is written (public)
  -b, --baseURL ADDRESS      the address of the home page
      --themesDir FOLDER     the folder of the themes
  -e, --environment NAME     production, or development for the server
  -D, --buildDrafts          include drafts
  -F, --buildFuture          include pages with a later date
      --no-clean             keep files that this build did not make
      --bind ADDRESS         the address the server listens to (127.0.0.1)
  -p, --port NUMBER          and its port (1313)
      --no-watch             do not follow changes
`;

export class Arguments {
    words: string[];
    source: string;
    destination: string;
    base: string;
    themes: string;
    environment: string;
    bind: string;
    port: string;
    drafts: boolean;
    future: boolean;
    clean: boolean;
    watch: boolean;
    help: boolean;

    constructor() {
        this.words = [];
        this.source = "";
        this.destination = "";
        this.base = "";
        this.themes = "";
        this.environment = "";
        this.bind = "";
        this.port = "";
        this.drafts = false;
        this.future = false;
        this.clean = true;
        this.watch = true;
        this.help = false;
    }
}

function refuse(message: string): never {
    throw new Error(message + "\n\n" + help);
}

function isFlagName(name: string): boolean {
    return name === "buildDrafts" || name === "buildFuture" || name === "clean" ||
        name === "watch" || name === "help";
}

function isTextName(name: string): boolean {
    return name === "source" || name === "destination" || name === "baseURL" ||
        name === "themesDir" || name === "environment" || name === "bind" || name === "port";
}

function setFlag(name: string, on: boolean, args: mut<Arguments>): void {
    if (name === "buildDrafts") args.drafts = on;
    else if (name === "buildFuture") args.future = on;
    else if (name === "clean") args.clean = on;
    else if (name === "watch") args.watch = on;
    else if (name === "help") args.help = on;
    else refuse(`Unknown option --${name}`);
}

function setText(name: string, value: string, args: mut<Arguments>): void {
    if (name === "source") args.source = value;
    else if (name === "destination") args.destination = value;
    else if (name === "baseURL") args.base = value;
    else if (name === "themesDir") args.themes = value;
    else if (name === "environment") args.environment = value;
    else if (name === "bind") args.bind = value;
    else if (name === "port") args.port = value;
    else refuse(`Unknown option --${name}`);
}

function shortText(code: uint32): string | null {
    if (code === "s".code) return "source";
    if (code === "d".code) return "destination";
    if (code === "b".code) return "baseURL";
    if (code === "e".code) return "environment";
    if (code === "p".code) return "port";
    return null;
}

function valueAt(list: string[], next: uint32, option: string): string {
    if (next >= list.count) refuse(`The option ${option} needs a value`);
    const value = list[next];
    if (value.startsWith("-") && value !== "-") refuse(`The option ${option} needs a value`);
    return value;
}

function readLong(token: string, list: string[], next: uint32, args: mut<Arguments>): uint32 {
    const bodyPos = token.start.after("--");
    if (bodyPos === null) refuse(`Unknown option ${token}`);
    const body = token.slice(bodyPos);
    const mark = body.find("=");
    const name = mark === null ? body : body.slice(body.start, mark);
    const hasValue = mark !== null;
    const value = mark === null ? "" : body.slice(mark.after("=") ?? body.end);
    let flag = name;
    let on = true;
    const bare = name.start.after("no-");
    if (bare !== null) {
        flag = name.slice(bare);
        on = false;
    }
    if (isFlagName(flag)) {
        if (hasValue) refuse(`The option --${name} does not take a value`);
        setFlag(flag, on, args);
        return next;
    }
    if (isTextName(name)) {
        if (hasValue) {
            setText(name, value, args);
            return next;
        }
        const got = valueAt(list, next, `--${name}`);
        setText(name, got, args);
        return next + 1;
    }
    refuse(`Unknown option --${name}`);
}

function readShort(token: string, list: string[], next: uint32, args: mut<Arguments>): uint32 {
    const bodyPos = token.start.after("-");
    if (bodyPos === null) refuse(`Unknown option ${token}`);
    const body = token.slice(bodyPos);
    let at = body.start;
    while (at < body.end) {
        const code = at.code;
        if (code === null) break;
        if (code === "D".code) {
            args.drafts = true;
        } else if (code === "F".code) {
            args.future = true;
        } else if (code === "h".code) {
            args.help = true;
        } else {
            const name = shortText(code);
            if (name === null) refuse("Unknown option -" + (string.fromCode(code) ?? ""));
            const after = at.next();
            if (after !== null && after < body.end) {
                setText(name, body.slice(after), args);
                return next;
            }
            const option = "-" + (string.fromCode(code) ?? "");
            const value = valueAt(list, next, option);
            setText(name, value, args);
            return next + 1;
        }
        const following = at.next();
        if (following === null) break;
        at = following;
    }
    return next;
}

export function readArguments(list: string[], from: uint32): Arguments {
    let args = new Arguments();
    let at = from;
    let options = true;
    while (at < list.count) {
        const word = list[at];
        if (options && word === "--") {
            options = false;
            at += 1;
            continue;
        }
        if (options && word.startsWith("-") && word !== "-") {
            if (word.startsWith("--")) at = readLong(word, list, at + 1, args);
            else at = readShort(word, list, at + 1, args);
            continue;
        }
        args.words.add(word);
        at += 1;
    }
    return move(args);
}
