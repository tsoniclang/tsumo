import { argumentText } from "../../format/show";
// The time functions that templates can call.
import { Entry, type Operations } from "../../values/operations";
import type { Arguments } from "../../values/arguments";
import { Named } from "../../values/value";
import type { Value } from "../../values/value";
import { dayName, Moment, monthName, parseTime } from "../../text/time";

function timeAt(input: mut<Arguments>, index: uint32): Moment {
    const value = input.at(index);
    if (is<Moment>(value)) return value;
    if (is<int64>(value)) return new Moment(value, 0, 0);
    const time = parseTime(argumentText(input, index));
    if (time === null) input.fail("this is not a date or time");
    return time;
}

// Go's names for common layouts.
function layoutOf(name: string): string {
    if (name === ":date_full") return "Monday, January 2, 2006";
    if (name === ":date_long") return "January 2, 2006";
    if (name === ":date_medium") return "Jan 2, 2006";
    if (name === ":date_short") return "1/2/06";
    if (name === ":time_full" || name === ":time_long") return "3:04:05 pm MST";
    if (name === ":time_medium") return "3:04:05 pm";
    if (name === ":time_short") return "3:04 pm";
    return name;
}

export function momentMember(time: Moment, name: string, input: mut<Arguments>): Value {
    if (name === "Format") return time.format(layoutOf(argumentText(input, 0)));
    if (name === "Year") return time.date().year;
    if (name === "Month") return new Named(time.date().month, monthName(time.date().month));
    if (name === "Day") return time.date().day;
    if (name === "Hour") return time.clock() / 3600;
    if (name === "Minute") return time.clock() / 60 % 60;
    if (name === "Second") return time.clock() % 60;
    if (name === "Weekday") return new Named(time.weekday(), dayName(time.weekday()));
    if (name === "YearDay") return time.dayOfYear();
    if (name === "Unix") return time.seconds;
    if (name === "UnixMilli") return time.seconds * 1000 + time.nanoseconds / 1000000;
    if (name === "UnixNano") return time.seconds * 1000000000 + time.nanoseconds;
    if (name === "UTC") return new Moment(time.seconds, time.nanoseconds, 0);
    if (name === "IsZero") return time.zero();
    if (name === "AddDate") return time.add(input.integer(0), input.integer(1), input.integer(2));
    const other = name === "Before" || name === "After" || name === "Equal" ? timeAt(input, 0) : time;
    if (name === "Before") return time.before(other);
    if (name === "After") return other.before(time);
    if (name === "Equal") return !time.before(other) && !other.before(time);
    input.unknown("time");
}

export function addTime(operations: mut<Operations>): void {
    operations.entries.add(new Entry("now time.Now", 0, 0, (input: mut<Arguments>): Value => new Moment(input.templates.now, 0, 0)));
    operations.entries.add(new Entry("time time.AsTime", 1, 2, (input: mut<Arguments>): Value => timeAt(input, 0)));
    operations.entries.add(new Entry("dateFormat time.Format", 2, 2, (input: mut<Arguments>): Value => {
        const moment = timeAt(input, 1);
        return moment.format(layoutOf(argumentText(input, 0)));
    }));
}
