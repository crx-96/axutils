import assert from "node:assert/strict";
import { fr } from "date-fns/locale/fr";
import { fromZonedTime } from "date-fns-tz";
import {
  DATE_FORMAT,
  Instant,
  Now,
  PlainDate,
  PlainDateTime,
  ZonedDateTime,
} from "../../../src/date/index.js";

/** 在回调期间将宿主当前时钟固定到指定时刻，结束后恢复原始 Date 构造器。 */
function withSystemTime(fixedDate: Date, run: () => void): void {
  const OriginalDate = globalThis.Date;
  const fixedMs = fixedDate.getTime();
  class MockDate extends OriginalDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) {
        super(fixedMs);
      } else if (args.length === 1) {
        super(args[0] as string | number | Date);
      } else {
        super(
          args[0] as number,
          args[1] as number,
          (args[2] as number | undefined) ?? 1,
          (args[3] as number | undefined) ?? 0,
          (args[4] as number | undefined) ?? 0,
          (args[5] as number | undefined) ?? 0,
          (args[6] as number | undefined) ?? 0,
        );
      }
    }

    static override now(): number {
      return fixedMs;
    }
  }
  globalThis.Date = MockDate as DateConstructor;
  try {
    run();
  } finally {
    globalThis.Date = OriginalDate;
  }
}

/** 执行单个时区回归断言组并在失败时附带用例名称。 */
function runCase(name: string, fn: () => void): void {
  try {
    fn();
  } catch (error) {
    const detail = error instanceof Error ? error.stack || error.message : String(error);
    throw new Error(`[TZ=${process.env.TZ ?? ""}] ${name}\n${detail}`);
  }
}

runCase("进程启动时已经应用请求的宿主时区", () => {
  assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone, process.env.TZ);
});

for (const wallTime of ["2024-03-10T02:30:00", "2011-12-30T02:30:00"]) {
  runCase(`${wallTime} 的墙上字段不被宿主 DST 或跳日提前改写`, () => {
    const expected = Date.parse(`${wallTime}Z`);
    assert.equal(PlainDateTime.toZonedDateTime(wallTime, "UTC").epochMs, expected);
    assert.equal(ZonedDateTime.from(`${wallTime}[UTC]`).epochMs, expected);
    assert.equal(ZonedDateTime.from(wallTime, { timezone: "UTC" }).epochMs, expected);
    const date = wallTime.slice(0, 10);
    assert.equal(PlainDate.toZonedDateTime(date, "UTC").epochMs, Date.parse(`${date}T00:00:00Z`));
  });
}

for (const [wall, shanghaiInstant] of [
  ["2024-03-10T02:30:00.123", "2024-03-09T18:30:00.123Z"],
  ["2011-12-30T02:30:00.123", "2011-12-29T18:30:00.123Z"],
] as const) {
  runCase(`格式化和反向读取 ${wall} 的 UTC 与上海墙上字段`, () => {
    for (const [timezone, instant] of [
      ["UTC", `${wall}Z`],
      ["Asia/Shanghai", shanghaiInstant],
    ] as const) {
      const date = new Date(instant);
      const zdt = Instant.toZonedDateTime(date.getTime(), timezone);
      const offset = timezone === "UTC" ? "Z" : "+08:00";
      assert.equal(ZonedDateTime.toString(zdt), wall + offset);
      assert.equal(ZonedDateTime.format(zdt, "yyyy-MM-dd'T'HH:mm:ss.SSSXXX"), wall + offset);
      assert.equal(
        PlainDateTime.format(date, DATE_FORMAT.DATE_TIME_MS, { timezone }),
        wall.replace("T", " "),
      );
      assert.equal(PlainDate.format(wall.slice(0, 10), DATE_FORMAT.DATE), wall.slice(0, 10));
      assert.equal(ZonedDateTime.toPlainDateTime(zdt).toISOString(), `${wall}Z`);
      assert.equal(
        ZonedDateTime.toPlainDate(zdt).toISOString(),
        `${wall.slice(0, 10)}T00:00:00.000Z`,
      );
      assert.equal(ZonedDateTime.toPlainTime(zdt).toISOString(), "1970-01-01T02:30:00.123Z");
      withSystemTime(date, () => {
        assert.equal(Now.plainDateTimeISO(timezone).toISOString(), `${wall}Z`);
        assert.equal(
          Now.plainDateISO(timezone).toISOString(),
          `${wall.slice(0, 10)}T00:00:00.000Z`,
        );
        assert.equal(Now.plainTimeISO(timezone).toISOString(), "1970-01-01T02:30:00.123Z");
      });
    }
  });
}

runCase("回拨两次 01:30 的偏移、时区名称与时间戳对应各自瞬间", () => {
  for (const [offset, utc] of [
    ["-04:00", "05:30"],
    ["-05:00", "06:30"],
  ] as const) {
    const timezone = "America/New_York";
    const iso = `2024-11-03T01:30:00.007${offset}`;
    const epoch = Date.parse(`2024-11-03T${utc}:00.007Z`);
    const zdt = ZonedDateTime.from(`${iso}[${timezone}]`, { timezone: "UTC" });
    assert.deepStrictEqual(zdt, { epochMs: epoch, timezone });
    assert.equal(ZonedDateTime.toString(zdt), iso);
    assert.equal(
      ZonedDateTime.format(zdt, "PPPP 'à' p", { locale: fr }),
      "dimanche 3 novembre 2024 à 01:30",
    );
    const name = new Intl.DateTimeFormat("fr", { timeZone: timezone, timeZoneName: "long" })
      .formatToParts(epoch)
      .find((p) => p.type === "timeZoneName")?.value;
    assert.equal(
      ZonedDateTime.format(zdt, "EEEE d MMMM yyyy HH:mm xxx OOOO zzzz RRRR-II-i 'X''z' t T", {
        locale: fr,
      }),
      `dimanche 3 novembre 2024 01:30 ${offset} GMT${offset} ${name} 2024-44-7 X'z ${Math.floor(epoch / 1000)} ${epoch}`,
    );
  }
});

runCase("偏移分钟独立校验，同时保留正负 14:00 边界", () => {
  for (const offset of ["+00:60", "-00:60", "+13:99", "-13:99", "+14:01", "-14:01"]) {
    const input = `2024-06-15T10:00:00${offset}`;
    assert.throws(() => Instant.from(input), RangeError);
    assert.throws(() => PlainDateTime.from(input), RangeError);
    assert.throws(() => ZonedDateTime.from(input), RangeError);
  }
  for (const offset of ["+00:59", "-00:59", "+13:59", "-13:59", "+14:00", "-14:00"]) {
    const input = `2024-06-15T10:00:00${offset}`;
    assert.equal(Instant.from(input), Date.parse(input));
    assert.equal(PlainDateTime.from(input).getTime(), Date.parse(input));
    assert.equal(ZonedDateTime.from(input).epochMs, Date.parse(input));
  }
});

runCase("epoch 附近的正负毫秒不会在目标时区转换中损失精度", () => {
  for (const epochMs of [-1007, -1001, -1, 0, 1, 1001, 1003, 1005, 1007, 1011]) {
    const date = new Date(epochMs);
    assert.equal(PlainDateTime.toZonedDateTime(date, "UTC").epochMs, epochMs);
    const wallTime = date.toISOString().slice(0, -1);
    assert.equal(ZonedDateTime.from(wallTime, { timezone: "UTC" }).epochMs, epochMs);
  }
});

for (const wallTime of ["2024-03-10T02:30:00", "2024-11-03T01:30:00"]) {
  runCase(`目标纽约的 ${wallTime} 保留公开 peer 的 DST 消歧策略`, () => {
    // 此契约不假设 peer 对重复时刻跨宿主一致，只约束库继续采用其公开转换语义。
    const expected = fromZonedTime(wallTime, "America/New_York").getTime();
    assert.equal(PlainDateTime.toZonedDateTime(wallTime, "America/New_York").epochMs, expected);
    assert.equal(ZonedDateTime.from(`${wallTime}[America/New_York]`).epochMs, expected);
  });
}

for (const [year, expected] of [
  [0, -62_373_763_799_877],
  [1, -62_121_302_999_877],
  [99, -59_028_701_399_877],
  [-1, -62_847_149_399_877],
  [10000, 253_416_681_000_123],
] as const) {
  runCase(`年份 ${year} 保持本次重构前的 UTC 转换结果`, () => {
    // 0/BCE 数值是既有 peer 的兼容性基线，不表示其符合 ISO 历史年份；更换策略需单独审查。
    const date = PlainDateTime.from({
      day: 15,
      hour: 10,
      millisecond: 123,
      minute: 30,
      month: 6,
      year,
    });
    assert.equal(date.getUTCFullYear(), year);
    assert.equal(PlainDateTime.toZonedDateTime(date, "UTC").epochMs, expected);
  });
}
