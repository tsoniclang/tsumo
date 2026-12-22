import { isDigit } from "./characters.js";
import { type Builder, builder, codeAt, finish, integerText, length, lower, put, slice, startsAt } from "./native/text.js";

const daySeconds: int64 = 86400;

function divideDown(value: int64, by: int64): int64 {
    const quotient = value / by;
    return value % by < 0 ? quotient - 1 : quotient;
}

// Days since 1970-01-01 in the Gregorian calendar, counted from March so
// that a leap day is the last day of its year.
export function dayNumber(year: int64, month: int64, day: int64): int64 {
    const shifted = month > 2 ? year : year - 1;
    const era = divideDown(shifted, 400);
    const yearOfEra = shifted - era * 400;
    const dayOfYear = (153 * (month > 2 ? month - 3 : month + 9) + 2) / 5 + day - 1;
    return era * 146097 + yearOfEra * 365 + yearOfEra / 4 - yearOfEra / 100 + dayOfYear - 719468;
}

function nameOf(names: string, position: int64): string {
    let start: uint32 = 0;
    let left = position;
    for (let i: uint32 = 0; i < length(names); i += 1) {
        if (codeAt(names, i) !== 32) continue;
        if (left === 0) return slice(names, start, i);
        left -= 1;
        start = i + 1;
    }
    return slice(names, start, length(names));
}

const monthNames: string = "January February March April May June July August September October November December";
const dayNames: string = "Sunday Monday Tuesday Wednesday Thursday Friday Saturday";

export function monthName(month: int64): string { return nameOf(monthNames, month - 1); }
export function dayName(weekday: int64): string { return nameOf(dayNames, weekday); }

function putPadded(output: mut<Builder>, value: int64, width: uint32, fill: string): void {
    const digits = integerText(value);
    for (let i = length(digits); i < width; i += 1) put(output, fill);
    put(output, digits);
}

function putOffset(output: mut<Builder>, offset: int64, separator: string, seconds: boolean): void {
    const size = offset < 0 ? -offset : offset;
    put(output, offset < 0 ? "-" : "+");
    putPadded(output, size / 3600, 2, "0");
    if (!seconds) return;
    put(output, separator);
    putPadded(output, size / 60 % 60, 2, "0");
}

export class Moment implements ImplicitlyCopyable {
    readonly seconds: int64;     // since 1970-01-01 in UTC
    readonly nanoseconds: int64;
    readonly offset: int64;      // of the local time, in seconds

    constructor(seconds: int64, nanoseconds: int64, offset: int64) {
        this.seconds = seconds;
        this.nanoseconds = nanoseconds;
        this.offset = offset;
    }

    zero(): boolean { return this.seconds === dayNumber(1, 1, 1) * daySeconds && this.nanoseconds === 0; }
    days(): int64 { return divideDown(this.seconds + this.offset, daySeconds); }
    clock(): int64 { return this.seconds + this.offset - this.days() * daySeconds; }
    weekday(): int64 { return (this.days() + 4) - divideDown(this.days() + 4, 7) * 7; }
    before(other: Moment): boolean {
        return this.seconds < other.seconds || (this.seconds === other.seconds && this.nanoseconds < other.nanoseconds);
    }

    date(): CalendarDate {
        const shifted = this.days() + 719468;
        const era = divideDown(shifted, 146097);
        const day = shifted - era * 146097;
        const year = (day - day / 1460 + day / 36524 - day / 146096) / 365;
        const dayOfYear = day - (365 * year + year / 4 - year / 100);
        const month = (5 * dayOfYear + 2) / 153;
        const civilMonth = month < 10 ? month + 3 : month - 9;
        return new CalendarDate(year + era * 400 + (civilMonth <= 2 ? int64(1) : int64(0)), civilMonth, dayOfYear - (153 * month + 2) / 5 + 1);
    }

    dayOfYear(): int64 { return this.days() - dayNumber(this.date().year, 1, 1) + 1; }

    add(years: int64, months: int64, days: int64): Moment {
        const date = this.date();
        const month = date.month - 1 + months;
        const year = date.year + years + divideDown(month, 12);
        const day = dayNumber(year, month - divideDown(month, 12) * 12 + 1, 1) + date.day - 1 + days;
        return new Moment(day * daySeconds + this.clock() - this.offset, this.nanoseconds, this.offset);
    }

    toText(): string {
        return this.format(this.nanoseconds === 0 ? "2006-01-02 15:04:05 -0700 MST" : "2006-01-02 15:04:05.999999999 -0700 MST");
    }

    // The layout is an example: how 2006-01-02 15:04:05 UTC-7 would be written.
    format(layout: string): string {
        const date = this.date();
        const hour = this.clock() / 3600;
        const minute = this.clock() / 60 % 60;
        const second = this.clock() % 60;
        const half = hour % 12 === 0 ? int64(12) : hour % 12;
        let output = builder();
        let i: uint32 = 0;
        while (i < length(layout)) {
            const rest = i;
            if (startsAt(layout, "January", i)) { put(output, monthName(date.month)); i += 7; }
            else if (startsAt(layout, "Jan", i)) { put(output, slice(monthName(date.month), 0, 3)); i += 3; }
            else if (startsAt(layout, "Monday", i)) { put(output, dayName(this.weekday())); i += 6; }
            else if (startsAt(layout, "Mon", i)) { put(output, slice(dayName(this.weekday()), 0, 3)); i += 3; }
            else if (startsAt(layout, "MST", i)) {
                if (this.offset === 0) put(output, "UTC");
                else putOffset(output, this.offset, "", this.offset % 3600 !== 0);
                i += 3;
            }
            else if (startsAt(layout, "2006", i)) { putPadded(output, date.year, 4, "0"); i += 4; }
            else if (startsAt(layout, "002", i)) { putPadded(output, this.dayOfYear(), 3, "0"); i += 3; }
            else if (startsAt(layout, "01", i)) { putPadded(output, date.month, 2, "0"); i += 2; }
            else if (startsAt(layout, "02", i)) { putPadded(output, date.day, 2, "0"); i += 2; }
            else if (startsAt(layout, "03", i)) { putPadded(output, half, 2, "0"); i += 2; }
            else if (startsAt(layout, "04", i)) { putPadded(output, minute, 2, "0"); i += 2; }
            else if (startsAt(layout, "05", i)) { putPadded(output, second, 2, "0"); i += 2; }
            else if (startsAt(layout, "06", i)) { putPadded(output, date.year % 100, 2, "0"); i += 2; }
            else if (startsAt(layout, "15", i)) { putPadded(output, hour, 2, "0"); i += 2; }
            else if (startsAt(layout, "PM", i)) { put(output, hour >= 12 ? "PM" : "AM"); i += 2; }
            else if (startsAt(layout, "pm", i)) { put(output, hour >= 12 ? "pm" : "am"); i += 2; }
            else if (startsAt(layout, "Z07:00", i)) {
                if (this.offset === 0) put(output, "Z");
                else putOffset(output, this.offset, ":", true);
                i += 6;
            }
            else if (startsAt(layout, "Z0700", i)) {
                if (this.offset === 0) put(output, "Z");
                else putOffset(output, this.offset, "", true);
                i += 5;
            }
            else if (startsAt(layout, "-07:00", i)) { putOffset(output, this.offset, ":", true); i += 6; }
            else if (startsAt(layout, "-0700", i)) { putOffset(output, this.offset, "", true); i += 5; }
            else if (startsAt(layout, "-07", i)) { putOffset(output, this.offset, "", false); i += 3; }
            else if (startsAt(layout, "_2", i)) { putPadded(output, date.day, 2, " "); i += 2; }
            else if (startsAt(layout, "1", i)) { putPadded(output, date.month, 1, "0"); i += 1; }
            else if (startsAt(layout, "2", i)) { putPadded(output, date.day, 1, "0"); i += 1; }
            else if (startsAt(layout, "3", i)) { putPadded(output, half, 1, "0"); i += 1; }
            else if (startsAt(layout, "4", i)) { putPadded(output, minute, 1, "0"); i += 1; }
            else if (startsAt(layout, "5", i)) { putPadded(output, second, 1, "0"); i += 1; }
            else if ((codeAt(layout, i) === 46 || codeAt(layout, i) === 44) && (codeAt(layout, i + 1) === 48 || codeAt(layout, i + 1) === 57)) {
                i = this.fraction(output, layout, i);
            }
            if (i !== rest) continue;
            put(output, slice(layout, i, i + 1));
            i += 1;
        }
        return finish(output);
    }

    private fraction(output: mut<Builder>, layout: string, start: uint32): uint32 {
        const kind = codeAt(layout, start + 1);
        let end = start + 1;
        while (codeAt(layout, end) === kind) end += 1;
        if (isDigit(codeAt(layout, end))) {
            put(output, slice(layout, start, end));
            return end;
        }
        let padded = builder();
        putPadded(padded, this.nanoseconds, 9, "0");
        const digits = finish(padded);
        let size = end - start - 1 > 9 ? uint32(9) : end - start - 1;
        if (kind === 57) while (size > 0 && codeAt(digits, size - 1) === 48) size -= 1;
        if (size === 0) return end;
        put(output, slice(layout, start, start + 1));
        put(output, slice(digits, 0, size));
        return end;
    }
}

// The first moment of the year 1, which stands for no time at all.
export function noTime(): Moment { return new Moment(dayNumber(1, 1, 1) * daySeconds, 0, 0); }

export class CalendarDate implements ImplicitlyCopyable {
    readonly year: int64;
    readonly month: int64;
    readonly day: int64;

    constructor(year: int64, month: int64, day: int64) {
        this.year = year;
        this.month = month;
        this.day = day;
    }
}

// Reads the forms of a date: a day, a day and a time, and an optional offset.
class TimeReader {
    readonly text: string;
    position: uint32;

    constructor(text: string) {
        this.text = text;
        this.position = 0;
    }

    code(): uint32 { return codeAt(this.text, this.position); }

    take(this: mut<TimeReader>, code: uint32): boolean {
        if (this.code() !== code) return false;
        this.position += 1;
        return true;
    }

    number(this: mut<TimeReader>, least: uint32, most: uint32): int64 | null {
        let value: int64 = 0;
        const start = this.position;
        while (this.position - start < most && isDigit(this.code())) {
            value = value * 10 + int64(this.code() - 48);
            this.position += 1;
        }
        if (this.position - start < least) return null;
        return value;
    }
}

function monthLength(year: int64, month: int64): int64 {
    return (month === 12 ? dayNumber(year + 1, 1, 1) : dayNumber(year, month + 1, 1)) - dayNumber(year, month, 1);
}

export function parseTime(text: string): Moment | null {
    let reader = new TimeReader(text);
    const year = reader.number(4, 4);
    if (year === null || !reader.take(45)) return null;
    const month = reader.number(1, 2);
    if (month === null || !reader.take(45)) return null;
    const day = reader.number(1, 2);
    if (day === null || month < 1 || month > 12 || day < 1 || day > monthLength(year, month)) return null;
    let seconds = dayNumber(year, month, day) * daySeconds;
    if (reader.position === length(text)) return new Moment(seconds, 0, 0);
    if (!reader.take(84) && !reader.take(116) && !reader.take(32)) return null;
    const hour = reader.number(1, 2);
    if (hour === null || hour > 23 || !reader.take(58)) return null;
    const minute = reader.number(2, 2);
    if (minute === null || minute > 59) return null;
    seconds += hour * 3600 + minute * 60;
    let nanoseconds: int64 = 0;
    if (reader.take(58)) {
        const second = reader.number(2, 2);
        if (second === null || second > 60) return null;
        seconds += second;
        if (reader.take(46)) {
            const start = reader.position;
            const fraction = reader.number(1, 9);
            if (fraction === null) return null;
            nanoseconds = fraction;
            for (let size = reader.position - start; size < 9; size += 1) nanoseconds = nanoseconds * 10;
        }
    }
    while (reader.take(32)) {}
    let offset: int64 = 0;
    if (!reader.take(90) && !reader.take(122) && (reader.code() === 43 || reader.code() === 45)) {
        const west = reader.code() === 45;
        reader.position += 1;
        const hours = reader.number(2, 2);
        if (hours === null) return null;
        reader.take(58);
        const minutes = reader.number(2, 2) ?? 0;
        offset = hours * 3600 + minutes * 60;
        if (west) offset = -offset;
    }
    while (reader.take(32)) {}
    if (reader.position !== length(text) && lower(slice(text, reader.position, length(text))) !== "utc") return null;
    return new Moment(seconds - offset, nanoseconds, offset);
}
