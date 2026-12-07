import { assertInteger, assertSafeInteger, invalid } from "./validation.js";

/** UTC 对齐日期的完整字段；用于在纯值转换和日历运算间传递已校验的值。 */
export interface UtcDateFields {
  /** ISO 年份，保留公元 0 年及负年份。 */
  year: number;
  /** 月份，范围 1–12。 */
  month: number;
  /** 月内日期，范围由对应年月决定。 */
  day: number;
  /** 小时，范围 0–23。 */
  hour: number;
  /** 分钟，范围 0–59。 */
  minute: number;
  /** 秒，范围 0–59，不支持闰秒。 */
  second: number;
  /** 毫秒，范围 0–999。 */
  millisecond: number;
}

/** 按已校验的 UTC 字段直接构造 Date；Date.UTC 对 0-99 年会加 1900，因此统一用 setUTCFullYear。 */
export function buildUtcDate(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  millisecond = 0,
): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, millisecond);
  return date;
}

/** 构造 UTC 对齐 Date；拒绝字段溢出而不是采用 Date 的自动进位，缺省时间为午夜。 */
export function createUtcDate(
  year: number,
  month: number,
  day: number,
  ...time:
    | []
    | [hour: number, minute: number, second?: number | undefined, millisecond?: number | undefined]
): Date {
  // 只有纯日期调用可省略整段时间。字段对象必须提供 hour、minute，传 undefined 也需校验。
  const [hour, minute, second = 0, millisecond = 0] = time.length ? time : [0, 0];
  // 先检查整数及时间范围，再借助 Date 验证不同月份的实际日数和可表示年份。
  assertInteger(year, "year");
  assertInteger(month, "month");
  assertInteger(day, "day");
  assertInteger(hour, "hour");
  assertInteger(minute, "minute");
  assertInteger(second, "second");
  assertInteger(millisecond, "millisecond");
  if (month < 1 || month > 12 || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    invalid("日期或时间字段超出范围");
  }
  if (second < 0 || second > 59 || millisecond < 0 || millisecond > 999) {
    invalid("日期或时间字段超出范围");
  }

  const date = buildUtcDate(year, month, day, hour, minute, second, millisecond);
  if (
    !isValidDate(date) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    invalid("日期字段超出范围");
  }
  return date;
}

/** 序列化 UTC 对齐的 ISO 字段，保留扩展年份和非零毫秒，后缀由字段所代表的时区决定。 */
export function isoDateTimeString(date: Date, suffix = ""): string {
  const iso = date.toISOString();
  return iso.slice(0, iso.endsWith(".000Z") ? -5 : -1) + suffix;
}

/** 通过 Date 内部槽识别跨 Realm 实例，普通字段对象继续走各自的构造校验。 */
export function isDateObject(value: unknown): value is Date {
  if (value === null || typeof value !== "object") return false;
  try {
    Date.prototype.getTime.call(value);
    return true;
  } catch {
    return false;
  }
}

/** 检查已识别的 Date 的内部时间值，包括其他 Realm 创建的 Date。 */
export function isValidDate(value: Date): boolean {
  return Number.isFinite(Date.prototype.getTime.call(value));
}

/** 校验 Date 并按年到毫秒的稳定顺序读取 UTC 字段；不读取宿主本地时间。 */
export function dateToUtcFields(date: Date): UtcDateFields {
  if (!isValidDate(date)) {
    invalid("Date 必须是有效日期");
  }
  // biome-ignore assist/source/useSortedKeys: Date 的 UTC getter 可被覆写，保留从年到毫秒的调用顺序。
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
    second: date.getUTCSeconds(),
    millisecond: date.getUTCMilliseconds(),
  };
}

/** 按前推公历计算月长，不构造下一月的 Date，避免 0–99 年重映射及时间值极限；调用方需保证 year 为整数且 month 在 1–12。 */
export function daysInGregorianMonth(year: number, month: number): number {
  // 闰年规则直接用于 ISO 年份，因此 0 年按 400 年周期保留 2 月 29 日。
  if (month === 2) {
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  }
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

/** 合并年月偏移后计算目标月份；用 BigInt 避免大安全整数中间态丢位，月末夹紧到目标月最后一天。 */
export function addYearMonths(date: Date, years: number, months: number): Date {
  assertSafeInteger(years, "years");
  assertSafeInteger(months, "months");
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  // 以连续月份索引在 BigInt 下处理跨年、负偏移与大数抵消，再按欧几里得除法还原为一基月份。
  const monthIndex = BigInt(year) * 12n + BigInt(month - 1) + BigInt(years) * 12n + BigInt(months);
  const remainder = ((monthIndex % 12n) + 12n) % 12n;
  const targetYear = Number((monthIndex - remainder) / 12n);
  if (!Number.isSafeInteger(targetYear)) {
    invalid("日期字段超出范围");
  }
  const targetMonth = Number(remainder) + 1;
  const lastDay = daysInGregorianMonth(targetYear, targetMonth);
  const result = buildUtcDate(
    targetYear,
    targetMonth,
    Math.min(day, lastDay),
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
    date.getUTCMilliseconds(),
  );
  if (!isValidDate(result)) {
    invalid("日期字段超出范围");
  }
  return result;
}
