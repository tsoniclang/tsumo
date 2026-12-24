// Which languages are known, and how each one is highlighted.
import { Code, Elements } from "./code";
import { Difference, Settings } from "./settings";

export type Language = Code | Elements | Settings | Difference;

const script: string =
    " abstract any as async await break case catch class const continue debugger declare " +
    "default delete do else enum export extends finally for from function get if " +
    "implements import in infer instanceof interface is keyof let namespace new of override " +
    "private protected public readonly return satisfies set static super switch this throw " +
    "try type typeof using var void while with yield ";
const scriptTypes: string =
    " boolean number string object symbol bigint unknown never int8 int16 int32 int64 " +
    "uint8 uint16 uint32 uint64 float32 float64 owned mut borrow shared origins comptime ";
const rust: string =
    " as async await break const continue crate dyn else enum extern fn for if impl in let loop " +
    "match mod move mut pub ref return self Self static struct super trait type unsafe use where while ";
const sharp: string =
    " abstract as async await base break case catch checked class const continue default delegate " +
    "do else enum event explicit extern finally fixed for foreach get if implicit in init interface " +
    "internal is lock namespace new operator out override params partial private protected public " +
    "readonly record ref required return sealed set sizeof stackalloc static struct switch this " +
    "throw try typeof unchecked unsafe using var virtual void volatile when where while with yield ";
const python: string =
    " alias and as assert async await break capturing class comptime continue def del elif else " +
    "except finally fn for from global if import in inout is lambda let mut nonlocal not or out " +
    "owned parameter pass raise read ref return struct trait try var while where with yield ";
const go: string =
    " break case chan const continue default defer else fallthrough for func go goto if import " +
    "interface map package range return select struct switch type var ";
const shell: string =
    " case do done elif else esac export fi for function if in local return set then unset " +
    "until while ";
const commands: string =
    " alias cat cd chmod cp curl cut echo exit find git grep head kill ls mkdir mv node npm npx " +
    "printf pwd read rm sed sh sleep sort source sudo tail tar test touch tsonic tsumo wc xargs ";
const query: string =
    " add all alter and as asc between by case constraint create default delete desc distinct drop " +
    "else end exists foreign from group having if in index inner insert into is join key left like " +
    "limit not on or order outer primary references returning right select set table then union unique " +
    "update values view when where with ";

function codeLanguage(name: string): Language | null {
    if (" ts typescript ets js javascript mjs cjs jsx tsx tsonic ".contains(` ${name} `)) return new Code(
        "//", "/*", "*/", "\"'`", "`", script, scriptTypes,
        " true false null undefined NaN Infinity ", " console process globalThis ", true, false);
    if (" rust rs ".contains(` ${name} `)) return new Code(
        "//", "/*", "*/", "\"", "\"", rust,
        " bool char f32 f64 i8 i16 i32 i64 i128 isize str u8 u16 u32 u64 u128 usize ",
        " true false None Some Ok Err ", "", true, false);
    if (" csharp cs c# ".contains(` ${name} `)) return new Code(
        "//", "/*", "*/", "\"'", "", sharp,
        " bool byte char decimal double float int long nint nuint object sbyte short string uint ulong ushort ",
        " true false null ", "", true, false);
    if (" python py mojo ".contains(` ${name} `)) return new Code(
        "#", "", "", "\"'", "", python,
        " bool float int str Int UInt Float64 Bool String Int8 Int16 Int32 Int64 UInt8 UInt16 UInt32 UInt64 ",
        " True False None self ", " print len range ", true, false);
    if (" go golang ".contains(` ${name} `)) return new Code(
        "//", "/*", "*/", "\"'`", "`", go,
        " bool byte error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 any ",
        " true false nil iota ", " append cap copy delete len make new panic ", false, false);
    if (" c h cpp c++ java kotlin swift ".contains(` ${name} `)) return new Code(
        "//", "/*", "*/", "\"'", "", sharp,
        " bool boolean char double float int long short signed size_t unsigned ",
        " true false null NULL nullptr ", "", true, false);
    if (" sh bash shell zsh console ".contains(` ${name} `)) return new Code(
        "#", "", "", "\"'`", "\"'", shell, "",
        " true false ", commands, false, false);
    if (" css scss less ".contains(` ${name} `)) return new Code(
        "", "/*", "*/", "\"'", "", "", "", " auto inherit initial none unset ", "", false, false);
    if (" sql ".contains(` ${name} `)) return new Code(
        "--", "/*", "*/", "'\"", "'", query,
        " bigint boolean char date decimal int integer numeric text timestamp varchar ",
        " true false null ", "", false, true);
    if (" dockerfile docker make makefile ".contains(` ${name} `)) return new Code(
        "#", "", "", "\"'", "", " FROM RUN CMD COPY ADD ENV ARG WORKDIR EXPOSE ENTRYPOINT USER LABEL ",
        "", "", "", false, false);
    return null;
}

function documentLanguage(name: string): Language | null {
    if (" html xml svg vue xhtml ".contains(` ${name} `)) return new Elements();
    if (" json jsonc yaml yml ".contains(` ${name} `)) return new Settings(":");
    if (" toml ini conf properties ".contains(` ${name} `)) return new Settings("=");
    if (" diff patch ".contains(` ${name} `)) return new Difference();
    return null;
}

export function languageOf(given: string): Language | null {
    const name = given.lower();
    const code = codeLanguage(name);
    if (code !== null) return move(code);
    return documentLanguage(name);
}
