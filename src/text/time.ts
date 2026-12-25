// Moments, calendar dates and the reading and writing of times.
import { isDigit } from "./characters";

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
    let at = names.start;
    let left = position;
    while (at < names.end) {
        const space = names.find(' ', at);
        if (space === null) break;
        const next = space.next();
        if (next === null) break;
        if (left === 0) return names.slice(at, space);
        left -= 1;
        at = next;
    }
    return names.slice(at);
}

const monthNames: string =
    'January February March April May June July August September October November December';
const dayNames: string = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday';

export function monthName(month: int64): string { return nameOf(monthNames, month - 1); }
export function dayName(weekday: int64): string { return nameOf(dayNames, weekday); }

function putPadded(parts: mut<string[]>, value: int64, width: uint32, fill: string): void {
    const digits = `${value}`;
    for (let i: uint32 = digits.characterCount; i < width; i += 1) parts.add(fill);
    parts.add(digits);
}

function putOffset(parts: mut<string[]>, offset: int64, separator: string, seconds: boolean): void {
    const size = offset < 0 ? -offset : offset;
    parts.add(offset < 0 ? '-' : '+');
    putPadded(parts, size / 3600, 2, '0');
    if (!seconds) return;
    parts.add(separator);
    putPadded(parts, size / 60 % 60, 2, '0');
}

function prefix(text: string, count: uint32): string {
    let at = text.start;
    for (let i: uint32 = 0; i < count; i += 1) {
        const next = at.next();
        if (next === null) break;
        at = next;
    }
    return text.slice(text.start, at);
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

    zero(): boolean {
        return this.seconds === dayNumber(1, 1, 1) * daySeconds && this.nanoseconds === 0;
    }

    days(): int64 { return divideDown(this.seconds + this.offset, daySeconds); }
    clock(): int64 { return this.seconds + this.offset - this.days() * daySeconds; }
    weekday(): int64 { return (this.days() + 4) - divideDown(this.days() + 4, 7) * 7; }

    before(other: Moment): boolean {
        if (this.seconds !== other.seconds) return this.seconds < other.seconds;
        return this.nanoseconds < other.nanoseconds;
    }

    date(): CalendarDate {
        const shifted = this.days() + 719468;
        const era = divideDown(shifted, 146097);
        const day = shifted - era * 146097;
        const year = (day - day / 1460 + day / 36524 - day / 146096) / 365;
        const dayOfYear = day - (365 * year + year / 4 - year / 100);
        const month = (5 * dayOfYear + 2) / 153;
        const civilMonth = month < 10 ? month + 3 : month - 9;
        const extra = civilMonth <= 2 ? int64(1) : int64(0);
        return new CalendarDate(year + era * 400 + extra, civilMonth,
            dayOfYear - (153 * month + 2) / 5 + 1);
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
        const layout = this.nanoseconds === 0
            ? '2006-01-02 15:04:05 -0700 MST'
            : '2006-01-02 15:04:05.999999999 -0700 MST';
        return this.format(layout);
    }

    // The layout is an example: how 2006-01-02 15:04:05 UTC-7 would be written.
    format(layout: string): string {
        let parts: string[] = [];
        let at = layout.start;
        while (at < layout.end) {
            const moved = this.nameToken(parts, at);
            if (moved !== null) {
                at = moved;
                continue;
            }
            const dated = this.dateToken(parts, at);
            if (dated !== null) {
                at = dated;
                continue;
            }
            const clocked = this.clockToken(parts, at);
            if (clocked !== null) {
                at = clocked;
                continue;
            }
            const zoned = this.zoneToken(parts, at);
            if (zoned !== null) {
                at = zoned;
                continue;
            }
            const single = this.singleToken(parts, layout, at);
            if (single !== null) {
                at = single;
                continue;
            }
            const next = at.next();
            if (next === null) break;
            parts.add(layout.slice(at, next));
            at = next;
        }
        return parts.join('');
    }

    private nameToken(parts: mut<string[]>, at: Position): Position | null {
        const january = at.after('January');
        if (january !== null) {
            parts.add(monthName(this.date().month));
            return january;
        }
        const jan = at.after('Jan');
        if (jan !== null) {
            parts.add(prefix(monthName(this.date().month), 3));
            return jan;
        }
        const monday = at.after('Monday');
        if (monday !== null) {
            parts.add(dayName(this.weekday()));
            return monday;
        }
        const mon = at.after('Mon');
        if (mon !== null) {
            parts.add(prefix(dayName(this.weekday()), 3));
            return mon;
        }
        const mst = at.after('MST');
        if (mst !== null) {
            if (this.offset === 0) parts.add('UTC');
            else putOffset(parts, this.offset, '', this.offset % 3600 !== 0);
            return mst;
        }
        return null;
    }

    private dateToken(parts: mut<string[]>, at: Position): Position | null {
        const date = this.date();
        const year = at.after('2006');
        if (year !== null) {
            putPadded(parts, date.year, 4, '0');
            return year;
        }
        const ordinal = at.after('002');
        if (ordinal !== null) {
            putPadded(parts, this.dayOfYear(), 3, '0');
            return ordinal;
        }
        const month = at.after('01');
        if (month !== null) {
            putPadded(parts, date.month, 2, '0');
            return month;
        }
        const day = at.after('02');
        if (day !== null) {
            putPadded(parts, date.day, 2, '0');
            return day;
        }
        const shortYear = at.after('06');
        if (shortYear !== null) {
            putPadded(parts, date.year % 100, 2, '0');
            return shortYear;
        }
        return null;
    }

    private clockToken(parts: mut<string[]>, at: Position): Position | null {
        const clock = this.clock();
        const hour = clock / 3600;
        const minute = clock / 60 % 60;
        const second = clock % 60;
        const half = hour % 12 === 0 ? int64(12) : hour % 12;
        const h03 = at.after('03');
        if (h03 !== null) {
            putPadded(parts, half, 2, '0');
            return h03;
        }
        const h04 = at.after('04');
        if (h04 !== null) {
            putPadded(parts, minute, 2, '0');
            return h04;
        }
        const h05 = at.after('05');
        if (h05 !== null) {
            putPadded(parts, second, 2, '0');
            return h05;
        }
        const h15 = at.after('15');
        if (h15 !== null) {
            putPadded(parts, hour, 2, '0');
            return h15;
        }
        const upper = at.after('PM');
        if (upper !== null) {
            parts.add(hour >= 12 ? 'PM' : 'AM');
            return upper;
        }
        const lower = at.after('pm');
        if (lower !== null) {
            parts.add(hour >= 12 ? 'pm' : 'am');
            return lower;
        }
        return null;
    }

    private zoneToken(parts: mut<string[]>, at: Position): Position | null {
        const colon = at.after('Z07:00');
        if (colon !== null) {
            this.putZone(parts, ':', true);
            return colon;
        }
        const plain = at.after('Z0700');
        if (plain !== null) {
            this.putZone(parts, '', true);
            return plain;
        }
        const minusColon = at.after('-07:00');
        if (minusColon !== null) {
            putOffset(parts, this.offset, ':', true);
            return minusColon;
        }
        const minusPlain = at.after('-0700');
        if (minusPlain !== null) {
            putOffset(parts, this.offset, '', true);
            return minusPlain;
        }
        const minus = at.after('-07');
        if (minus !== null) {
            putOffset(parts, this.offset, '', false);
            return minus;
        }
        const day = at.after('_2');
        if (day !== null) {
            putPadded(parts, this.date().day, 2, ' ');
            return day;
        }
        return null;
    }

    private putZone(parts: mut<string[]>, separator: string, seconds: boolean): void {
        if (this.offset === 0) parts.add('Z');
        else putOffset(parts, this.offset, separator, seconds);
    }

    private singleToken(parts: mut<string[]>, layout: string, at: Position): Position | null {
        const date = this.date();
        const clock = this.clock();
        const hour = clock / 3600;
        const minute = clock / 60 % 60;
        const second = clock % 60;
        const half = hour % 12 === 0 ? int64(12) : hour % 12;
        const month = at.after('1');
        if (month !== null) {
            putPadded(parts, date.month, 1, '0');
            return month;
        }
        const day = at.after('2');
        if (day !== null) {
            putPadded(parts, date.day, 1, '0');
            return day;
        }
        const h12 = at.after('3');
        if (h12 !== null) {
            putPadded(parts, half, 1, '0');
            return h12;
        }
        const min = at.after('4');
        if (min !== null) {
            putPadded(parts, minute, 1, '0');
            return min;
        }
        const sec = at.after('5');
        if (sec !== null) {
            putPadded(parts, second, 1, '0');
            return sec;
        }
        return this.fractionToken(parts, layout, at);
    }

    private fractionToken(parts: mut<string[]>, layout: string, at: Position): Position | null {
        const next = at.next();
        if (next === null) return null;
        const code = at.code;
        if (code === null) return null;
        const nextCode = next.code;
        if (nextCode === null) return null;
        if ((code === '.'.code || code === ','.code) &&
            (nextCode === '0'.code || nextCode === '9'.code)) {
            return this.fraction(parts, layout, at);
        }
        return null;
    }

    private fraction(parts: mut<string[]>, layout: string, start: Position): Position {
        const second = start.next();
        if (second === null) return start;
        const kind = second.code;
        if (kind === null) return start;
        let end = second;
        let count: uint32 = 0;
        while (true) {
            const code = end.code;
            if (code === null || code !== kind) break;
            count += 1;
            const next = end.next();
            if (next === null) break;
            end = next;
        }
        const following = end.code;
        if (following !== null && isDigit(following)) {
            parts.add(layout.slice(start, end));
            return end;
        }
        const size: uint32 = count > 9 ? 9 : count;
        const digits = this.fractionDigits(size, kind === '9'.code);
        if (digits.isEmpty) return end;
        parts.add(layout.slice(start, second));
        parts.add(digits);
        return end;
    }

    private fractionDigits(size: uint32, trimZeros: boolean): string {
        let parts: string[] = [];
        putPadded(parts, this.nanoseconds, 9, '0');
        const digits = parts.join('');
        let remaining = size;
        let mark = digits.start;
        for (let i: uint32 = 0; i < size; i += 1) {
            const next = mark.next();
            if (next === null) break;
            mark = next;
        }
        if (trimZeros) {
            while (remaining > 0) {
                const before = mark.previous();
                if (before === null) break;
                const code = before.code;
                if (code === null || code !== '0'.code) break;
                mark = before;
                remaining -= 1;
            }
        }
        if (remaining === 0) return '';
        return digits.slice(digits.start, mark);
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
    position: Position;

    constructor(text: string) {
        this.text = text;
        this.position = text.start;
    }

    code(): uint32 | null { return this.position.code; }

    step(this: mut<TimeReader>): void {
        const next = this.position.next();
        if (next !== null) this.position = next;
    }

    take(this: mut<TimeReader>, code: uint32): boolean {
        const current = this.code();
        if (current === null || current !== code) return false;
        this.step();
        return true;
    }

    number(this: mut<TimeReader>, least: uint32, most: uint32): int64 | null {
        let value: int64 = 0;
        let count: uint32 = 0;
        while (count < most) {
            const code = this.code();
            if (code === null || !isDigit(code)) break;
            value = value * 10 + int64(code - '0'.code);
            this.step();
            count += 1;
        }
        if (count < least) return null;
        return value;
    }
}

function monthLength(year: int64, month: int64): int64 {
    const first = dayNumber(year, month, 1);
    const next = month === 12 ? dayNumber(year + 1, 1, 1) : dayNumber(year, month + 1, 1);
    return next - first;
}

function span(from: Position, to: Position): uint32 {
    let count: uint32 = 0;
    let at = from;
    while (at < to) {
        const next = at.next();
        if (next === null) break;
        at = next;
        count += 1;
    }
    return count;
}

function readFraction(reader: mut<TimeReader>): int64 | null {
    const start = reader.position;
    const fraction = reader.number(1, 9);
    if (fraction === null) return null;
    let value = fraction;
    const size = span(start, reader.position);
    for (let i: uint32 = size; i < 9; i += 1) value = value * 10;
    return value;
}

function readOffset(reader: mut<TimeReader>): int64 | null {
    while (reader.take(' '.code)) {}
    if (reader.take('Z'.code) || reader.take('z'.code)) {
        while (reader.take(' '.code)) {}
        return 0;
    }
    const sign = reader.code();
    let offset: int64 = 0;
    if (sign !== null && (sign === '+'.code || sign === '-'.code)) {
        const west = sign === '-'.code;
        reader.step();
        const hours = reader.number(2, 2);
        if (hours === null) return null;
        reader.take(':'.code);
        const minutes = reader.number(2, 2) ?? 0;
        offset = hours * 3600 + minutes * 60;
        if (west) offset = -offset;
    }
    while (reader.take(' '.code)) {}
    return offset;
}

class Clock implements ImplicitlyCopyable {
    readonly seconds: int64;
    readonly nanoseconds: int64;

    constructor(seconds: int64, nanoseconds: int64) {
        this.seconds = seconds;
        this.nanoseconds = nanoseconds;
    }
}

// Reads hours and minutes, and seconds with a fraction if there are any.
function readClock(reader: mut<TimeReader>, hourDigits: uint32): Clock | null {
    const hour = reader.number(hourDigits, 2);
    if (hour === null || hour > 23 || !reader.take(':'.code)) return null;
    const minute = reader.number(2, 2);
    if (minute === null || minute > 59) return null;
    const seconds = hour * 3600 + minute * 60;
    if (!reader.take(':'.code)) return new Clock(seconds, 0);
    const second = reader.number(2, 2);
    if (second === null || second > 60) return null;
    if (!reader.take('.'.code)) return new Clock(seconds + second, 0);
    const fraction = readFraction(reader);
    return fraction === null ? null : new Clock(seconds + second, fraction);
}

// A time of a day without a date, written with its seconds, or null.
export function parseClock(text: string): string | null {
    let reader = new TimeReader(text);
    if (readClock(reader, 2) === null || reader.position !== text.end) return null;
    return text.characterCount === 5 ? text + ':00' : text;
}

export function parseTime(text: string): Moment | null {
    let reader = new TimeReader(text);
    const year = reader.number(4, 4);
    if (year === null || !reader.take('-'.code)) return null;
    const month = reader.number(1, 2);
    if (month === null || !reader.take('-'.code)) return null;
    const day = reader.number(1, 2);
    if (day === null || month < 1 || month > 12 || day < 1 || day > monthLength(year, month)) {
        return null;
    }
    const midnight = dayNumber(year, month, day) * daySeconds;
    if (reader.position === text.end) return new Moment(midnight, 0, 0);
    if (!reader.take('T'.code) && !reader.take('t'.code) && !reader.take(' '.code)) return null;
    const clock = readClock(reader, 1);
    if (clock === null) return null;
    const offset = readOffset(reader);
    if (offset === null) return null;
    if (reader.position !== text.end && text.slice(reader.position).lower() !== 'utc') return null;
    return new Moment(midnight + clock.seconds - offset, clock.nanoseconds, offset);
}
