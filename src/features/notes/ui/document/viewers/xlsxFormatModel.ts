// Excel のセルの数・日付を、セルの表示形式（numFmt）に合わせて文字にする（純粋な関数）。よく使う形だけを読む
// （桁区切り・小数の桁・百分率・指数・通貨などの前後の文字・日付と時刻）。読めない形（分数など）は表示形式なし（標準）と同じに出す

/** 表示形式の部品: 文字（そのまま出す）・数の絵（0 # ? . , と E+）・日付と時刻の印 */
type Token = { kind: "text"; text: string } | { kind: "digit"; char: string } | { kind: "exp"; sign: string } | { kind: "date"; code: string };

/** 日付と時刻の印に使う文字（同じ文字が続く分を 1 つの印にする。a は日本語の曜日 aaa、e は年、g は元号） */
const DATE_LETTERS = new Set(["y", "m", "d", "h", "s", "a", "e", "g"]);
const DIGIT_CHARS = new Set(["0", "#", "?", ".", ","]);
const WEEKDAYS_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEKDAYS_JA = ["日", "月", "火", "水", "木", "金", "土"];
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Excel の日付の数（1900 年の数え方。1899-12-30 が 0）と JavaScript の時刻（1970-01-01 が 0）の差（日） */
const EXCEL_EPOCH_DAYS = 25_569;
const DAY_MS = 86_400_000;

/** 表示形式なし（Excel の「標準」と同じく有効 15 桁で丸め、0.1 + 0.2 のような誤差の桁を出さない） */
export function generalNumber(n: number): string {
  return Number.isFinite(n) ? String(Number(n.toPrecision(15))) : String(n);
}

/** 節（; で区切る。"…" の中・\ のあとの ; は区切りにしない） */
function sections(fmt: string): string[] {
  const out: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < fmt.length; i++) {
    const ch = fmt[i];
    if (ch === "\\" && !quoted) {
      current += ch + (fmt[i + 1] ?? "");
      i++;
      continue;
    }
    if (ch === '"') quoted = !quoted;
    if (ch === ";" && !quoted) {
      out.push(current);
      current = "";
    } else current += ch;
  }
  out.push(current);
  return out;
}

/** 節を部品に分ける（"…"・\x は文字、_x は幅をそろえる空き（出さない）、*x は埋める文字（出さない）、[…] は色・地域・条件（出さない。[h] などの経過時間だけ印）） */
function tokens(section: string): Token[] {
  const out: Token[] = [];
  const text = (t: string) => {
    const last = out.at(-1);
    if (last?.kind === "text") last.text += t;
    else out.push({ kind: "text", text: t });
  };
  for (let i = 0; i < section.length; i++) {
    const ch = section[i];
    const lower = ch.toLowerCase();
    if (ch === '"') {
      const end = section.indexOf('"', i + 1);
      text(section.slice(i + 1, end === -1 ? undefined : end));
      i = end === -1 ? section.length : end;
    } else if (ch === "\\") text(section[++i] ?? "");
    else if (ch === "_" || ch === "*") i++;
    else if (ch === "[") {
      const end = section.indexOf("]", i);
      const inner = section.slice(i + 1, end === -1 ? undefined : end);
      if (/^(h+|m+|s+)$/i.test(inner)) out.push({ kind: "date", code: `[${inner.toLowerCase()}]` });
      i = end === -1 ? section.length : end;
    } else if (/^(am\/pm|a\/p)/i.test(section.slice(i))) {
      const code = section.slice(i, i + (section[i + 1] === "/" ? 3 : 5));
      out.push({ kind: "date", code: code.toLowerCase().startsWith("am") ? "am/pm" : "a/p" });
      i += code.length - 1;
    } else if (lower === "e" && /^e[+-]/i.test(section.slice(i))) {
      out.push({ kind: "exp", sign: section[i + 1] });
      i++;
    } else if (DATE_LETTERS.has(lower)) {
      let end = i;
      while (section[end + 1]?.toLowerCase() === lower) end++;
      out.push({ kind: "date", code: section.slice(i, end + 1).toLowerCase() });
      i = end;
    } else if (DIGIT_CHARS.has(ch)) out.push({ kind: "digit", char: ch });
    else text(ch);
  }
  return out;
}

/** 日付と時刻の表示形式か（"標準"・数の形は false） */
export function isDateFormat(fmt: string | null | undefined): boolean {
  if (!fmt || /^general$/i.test(fmt.trim())) return false;
  return tokens(sections(fmt)[0]).some((t) => t.kind === "date" && t.code !== "e");
}

const pad = (n: number, width: number) => String(n).padStart(width, "0");

/** 日付を表示形式で文字にする（日付は UTC の時刻として読む。exceljs が Excel の日付の数を UTC の時刻にするため） */
export function formatXlsxDate(date: Date, fmt: string | null | undefined): string {
  if (Number.isNaN(date.getTime())) return "";
  if (!isDateFormat(fmt)) {
    const time = date.getUTCHours() + date.getUTCMinutes() + date.getUTCSeconds() > 0 ? ` ${pad(date.getUTCHours(), 2)}:${pad(date.getUTCMinutes(), 2)}` : "";
    return `${date.getUTCFullYear()}/${date.getUTCMonth() + 1}/${date.getUTCDate()}${time}`;
  }
  const parts = tokens(sections(fmt ?? "")[0]);
  const ampm = parts.some((t) => t.kind === "date" && (t.code === "am/pm" || t.code === "a/p"));
  const hours = date.getUTCHours();
  const dateCodes = parts.flatMap((t, i) => (t.kind === "date" ? [{ code: t.code, i }] : []));
  // m・mm は、すぐ前の印が時（h・[h]）か、すぐ後ろの印が秒（s・[s]）なら分、ほかは月
  const isMinute = (index: number) => {
    const at = dateCodes.findIndex((d) => d.i === index);
    return /^\[?h/.test(dateCodes[at - 1]?.code ?? "") || /^\[?s/.test(dateCodes[at + 1]?.code ?? "");
  };
  return parts
    .map((t, i) => {
      if (t.kind === "text") return t.text;
      if (t.kind !== "date") return t.kind === "digit" ? t.char : "";
      const c = t.code;
      if (c.startsWith("y") || c.startsWith("e")) return c.length <= 2 && c.startsWith("y") ? pad(date.getUTCFullYear() % 100, 2) : String(date.getUTCFullYear());
      if (c.startsWith("m") && !c.startsWith("[")) {
        if (isMinute(i)) return c.length >= 2 ? pad(date.getUTCMinutes(), 2) : String(date.getUTCMinutes());
        const month = date.getUTCMonth();
        if (c.length >= 4) return MONTHS_EN[month];
        if (c.length === 3) return MONTHS_EN[month].slice(0, 3);
        return c.length === 2 ? pad(month + 1, 2) : String(month + 1);
      }
      if (c.startsWith("d")) {
        if (c.length >= 4) return WEEKDAYS_EN[date.getUTCDay()];
        if (c.length === 3) return WEEKDAYS_EN[date.getUTCDay()].slice(0, 3);
        return c.length === 2 ? pad(date.getUTCDate(), 2) : String(date.getUTCDate());
      }
      if (c.startsWith("h")) {
        const h = ampm ? hours % 12 || 12 : hours;
        return c.length >= 2 ? pad(h, 2) : String(h);
      }
      if (c.startsWith("s")) return c.length >= 2 ? pad(date.getUTCSeconds(), 2) : String(date.getUTCSeconds());
      if (c === "am/pm") return hours < 12 ? "AM" : "PM";
      if (c === "a/p") return hours < 12 ? "A" : "P";
      if (c.startsWith("a") && c.length >= 3) return WEEKDAYS_JA[date.getUTCDay()] + (c.length >= 4 ? "曜日" : "");
      // 経過時間（[h]:mm など）は、日をまたいだ分も時・分・秒に足す
      const total = Math.floor((date.getTime() - Date.UTC(1899, 11, 30)) / 1000);
      if (c.startsWith("[h")) return String(Math.floor(total / 3600));
      if (c.startsWith("[m")) return String(Math.floor(total / 60));
      if (c.startsWith("[s")) return String(total);
      return "";
    })
    .join("");
}

/** Excel の日付の数を時刻にする（1900 年の数え方） */
export const excelSerialToDate = (serial: number): Date => new Date(Math.round((serial - EXCEL_EPOCH_DAYS) * DAY_MS));

/** 数の絵から、小数の桁・整数の最小の桁・桁区切り・指数の桁を読む */
function picture(parts: Token[]) {
  const digits = parts.flatMap((t) => (t.kind === "digit" ? [t.char] : t.kind === "exp" ? ["E"] : []));
  const exp = digits.indexOf("E");
  const mantissa = exp === -1 ? digits : digits.slice(0, exp);
  const dot = mantissa.indexOf(".");
  const int = dot === -1 ? mantissa : mantissa.slice(0, dot);
  const frac = dot === -1 ? [] : mantissa.slice(dot + 1).filter((c) => c !== ",");
  return {
    decimals: frac.length,
    minDecimals: frac.filter((c) => c === "0").length,
    minInt: int.filter((c) => c === "0").length,
    // 桁区切りは、整数の桁の絵の間にある , だけ（後ろの , は 1000 で割る印だが、まれなので読まない）
    grouping: int.some((c, i) => c === "," && int.slice(i + 1).some((d) => d !== ",")),
    expDigits: exp === -1 ? null : Math.max(digits.slice(exp + 1).filter((c) => c === "0").length, 1),
  };
}

/** 絶対値を数の絵の形にする */
function pictureNumber(abs: number, pic: ReturnType<typeof picture>): string {
  if (pic.expDigits !== null) {
    const [m, e] = abs.toExponential(pic.decimals).split("e");
    const power = Number(e);
    return `${m}E${power < 0 ? "-" : "+"}${pad(Math.abs(power), pic.expDigits)}`;
  }
  const [intPart, fracPart = ""] = abs.toFixed(pic.decimals).split(".");
  let frac = fracPart;
  while (frac.length > pic.minDecimals && frac.endsWith("0")) frac = frac.slice(0, -1);
  let int = intPart === "0" && pic.minInt === 0 ? "" : intPart.padStart(pic.minInt, "0");
  if (pic.grouping) int = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac ? `${int}.${frac}` : int;
}

/** 数を表示形式で文字にする（日付の形なら日付にする。読めない形は表示形式なしと同じ） */
export function formatXlsxNumber(value: number, fmt: string | null | undefined): string {
  if (!fmt || /^(general|@)$/i.test(fmt.trim()) || !Number.isFinite(value)) return generalNumber(value);
  if (isDateFormat(fmt)) return formatXlsxDate(excelSerialToDate(value), fmt);
  const all = sections(fmt);
  // 節は 正 ; 負 ; ゼロ ; 文字。負の節があれば、そこでは符号を節の文字（括弧など）に任せる
  const negativeSection = value < 0 && all.length >= 2 && all[1] !== "";
  const section = value === 0 && all.length >= 3 ? all[2] : negativeSection ? all[1] : all[0];
  const parts = tokens(section);
  if (parts.some((t) => t.kind === "date") || parts.some((t) => t.kind === "text" && t.text.includes("/") && parts.some((d) => d.kind === "digit"))) return generalNumber(value);
  const percents = parts.filter((t) => t.kind === "text").reduce((n, t) => n + [...t.text].filter((c) => c === "%").length, 0);
  const pic = picture(parts);
  const hasDigits = parts.some((t) => t.kind === "digit" && t.char !== ",");
  const body = hasDigits ? pictureNumber(Math.abs(value) * 100 ** percents, pic) : "";
  let placed = false;
  const out = parts
    .map((t) => {
      if (t.kind === "text") return t.text;
      if (placed || !hasDigits) return "";
      placed = true;
      return body;
    })
    .join("");
  // 節が 1 つで負なら頭に - を付ける（丸めて 0 になったものには付けない）
  const minus = value < 0 && !negativeSection && /[1-9]/.test(body);
  return minus ? `-${out}` : out;
}
