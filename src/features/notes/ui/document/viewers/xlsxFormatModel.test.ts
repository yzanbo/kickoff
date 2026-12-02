import assert from "node:assert/strict";
import { test } from "vitest";
import { excelSerialToDate, formatXlsxDate, formatXlsxNumber, generalNumber, isDateFormat } from "./xlsxFormatModel";

test("generalNumber: 有効 15 桁で丸め、計算の誤差の桁を出さない", () => {
  assert.equal(generalNumber(0.1 + 0.2), "0.3");
  assert.equal(generalNumber(1234.5), "1234.5");
  assert.equal(generalNumber(-3), "-3");
  assert.equal(generalNumber(1e21), "1e+21");
});

test("formatXlsxNumber: 桁区切り・小数の桁・# の省略・百分率・前後の文字・指数", () => {
  assert.equal(formatXlsxNumber(1234.5, "#,##0.00"), "1,234.50");
  assert.equal(formatXlsxNumber(1234567, "#,##0"), "1,234,567");
  assert.equal(formatXlsxNumber(1234.5, "0"), "1235");
  assert.equal(formatXlsxNumber(0.5, "#.##"), ".5");
  assert.equal(formatXlsxNumber(2, "0.0#"), "2.0");
  assert.equal(formatXlsxNumber(7, "000"), "007");
  assert.equal(formatXlsxNumber(0.125, "0.0%"), "12.5%");
  assert.equal(formatXlsxNumber(0.5, "0%"), "50%");
  assert.equal(formatXlsxNumber(1500, '"¥"#,##0'), "¥1,500");
  assert.equal(formatXlsxNumber(1500, "\\¥#,##0"), "¥1,500");
  assert.equal(formatXlsxNumber(3, '0"個"'), "3個");
  assert.equal(formatXlsxNumber(12345, "0.00E+00"), "1.23E+04");
  assert.equal(formatXlsxNumber(0.00012, "0.0E+0"), "1.2E-4");
  // 表示形式なし・文字の形・読めない形（分数）は標準と同じ
  assert.equal(formatXlsxNumber(0.1 + 0.2, undefined), "0.3");
  assert.equal(formatXlsxNumber(5, "General"), "5");
  assert.equal(formatXlsxNumber(5, "@"), "5");
  assert.equal(formatXlsxNumber(1.5, "# ?/?"), "1.5");
});

test("formatXlsxNumber: 節（正・負・ゼロ）。負の節があれば符号は節に任せ、なければ - を付ける。色・地域・幅の印は出さない", () => {
  assert.equal(formatXlsxNumber(-1234, "#,##0"), "-1,234");
  assert.equal(formatXlsxNumber(-1234, "#,##0;(#,##0)"), "(1,234)");
  assert.equal(formatXlsxNumber(-5, "0;[Red]-0"), "-5");
  assert.equal(formatXlsxNumber(0, '0;-0;"-"'), "-");
  assert.equal(formatXlsxNumber(-0.001, "0"), "0");
  assert.equal(formatXlsxNumber(1234, "[$-411]#,##0_);[Red]\\(#,##0\\)"), "1,234");
  assert.equal(formatXlsxNumber(-1234, "[$-411]#,##0_);[Red]\\(#,##0\\)"), "(1,234)");
  assert.equal(formatXlsxNumber(1234, '_-* #,##0_-;-* #,##0_-;_-* "-"_-;_-@_-'), "1,234");
});

test("isDateFormat: 日付・時刻の形だけ（数の形・標準・指数は日付でない）", () => {
  for (const fmt of ["yyyy/mm/dd", "m/d/yy", "h:mm", "[h]:mm:ss", 'yyyy"年"m"月"d"日"', "mmm-yy", "hh:mm AM/PM", "aaa"]) assert.ok(isDateFormat(fmt), fmt);
  for (const fmt of ["General", "0.00", "#,##0", "0.00E+00", '"日"0', "@", null, undefined]) assert.ok(!isDateFormat(fmt), String(fmt));
});

test("formatXlsxDate: 年・月・日・曜日・時・分（m は時のあと・秒の前なら分）・秒・午前午後・経過時間。形がなければ 年/月/日", () => {
  const date = new Date(Date.UTC(2026, 11, 3, 14, 5, 9));
  assert.equal(formatXlsxDate(date, "yyyy/mm/dd"), "2026/12/03");
  assert.equal(formatXlsxDate(date, 'yyyy"年"m"月"d"日"'), "2026年12月3日");
  assert.equal(formatXlsxDate(date, "yy-m-d h:mm:ss"), "26-12-3 14:05:09");
  assert.equal(formatXlsxDate(date, "mm:ss"), "05:09");
  assert.equal(formatXlsxDate(date, "h:mm AM/PM"), "2:05 PM");
  assert.equal(formatXlsxDate(date, "d-mmm-yy"), "3-Dec-26");
  assert.equal(formatXlsxDate(date, "dddd"), "Thursday");
  assert.equal(formatXlsxDate(date, "m/d(aaa)"), "12/3(木)");
  assert.equal(formatXlsxDate(date, "aaaa"), "木曜日");
  assert.equal(formatXlsxDate(new Date(Date.UTC(1899, 11, 31, 2, 30)), "[h]:mm"), "26:30");
  assert.equal(formatXlsxDate(new Date(Date.UTC(2026, 0, 2)), null), "2026/1/2");
  assert.equal(formatXlsxDate(date, null), "2026/12/3 14:05");
  assert.equal(formatXlsxDate(new Date(Number.NaN), "yyyy"), "");
});

test("excelSerialToDate・formatXlsxNumber: 日付の形の数は Excel の日付の数として読む（1899-12-30 が 0）", () => {
  assert.equal(excelSerialToDate(46_359).toISOString(), "2026-12-03T00:00:00.000Z");
  assert.equal(formatXlsxNumber(46_359.5, "yyyy/m/d h:mm"), "2026/12/3 12:00");
});
