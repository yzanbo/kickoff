import assert from "node:assert/strict";
import { test } from "vitest";
import { oldPathsOf, type PathPair } from "@shared/folderMove/textPaths";
import { movedNoteText, type TextPlaces } from "./textLinks";

const ROOT = "/n/p q";
const PAIRS: PathPair[] = [
  ["タスク", "_tasks"],
  ["タスク/0001_a", "_tasks/0001_a"],
  ["タスク/0001_a/a.md", "_tasks/0001_a/_spec/a.md"],
  ["タスク/0001_a/図 1.png", "_tasks/0001_a/図 1.png"],
  ["タスク/0001_a/設計", "_tasks/0001_a/_design"],
  ["タスク/0001_a/設計/設計.md", "_tasks/0001_a/_design/design.md"],
  ["タスク/0002_b(c)", "_tasks/0002_b(c)"],
  ["タスク/0002_b(c)/設計", "_tasks/0002_b(c)/_design"],
  ["タスク/0002_b(c)/設計/設計.md", "_tasks/0002_b(c)/_design/design.md"],
];
const now = new Set([ROOT, `${ROOT}/メモ.md`, ...PAIRS.map(([, to]) => `${ROOT}/${to}`)]);
const moved = new Map(PAIRS.map(([from, to]) => [`${ROOT}/${from}`, `${ROOT}/${to}`]));
const own = oldPathsOf(PAIRS);
const places: TextPlaces = { exists: (p) => now.has(p), movedTo: (p) => [moved.get(p) ?? p], own: [own], areaBefore: (before) => (before.endsWith(ROOT) ? own : null) };

const spec = { from: `${ROOT}/タスク/0001_a/a.md`, to: `${ROOT}/_tasks/0001_a/_spec/a.md` };
const memo = { from: `${ROOT}/メモ.md`, to: `${ROOT}/メモ.md` };
const enc = encodeURIComponent;

/** 直した文を確かめ、もう一度当てても変わらないことも見る */
function check(kind: "markdown" | "html", at: typeof spec, text: string, expected: string): void {
  assert.equal(movedNoteText(text, { kind, ...at }, places), expected);
  assert.equal(movedNoteText(expected, { kind, ...at }, places), expected);
}

test("動いたノートの中の相対のリンクと画像は、新しい場所から届く書き方になる", () => {
  check("markdown", spec, "[設計](設計/設計.md#章) ![図](<図 1.png>) [メモ](../../メモ.md)", "[設計](../_design/design.md#章) ![図](<../図 1.png>) [メモ](../../../メモ.md)");
  check("markdown", spec, "[b](../0002_b(c)/設計/設計.md)", "[b](../../0002_b%28c%29/_design/design.md)".replace("0002_b%28c%29", "0002_b(c)"));
});

test("動いていないノートからのリンクは、元の符号化の書き方のまま新しい場所を指す", () => {
  check("markdown", memo, `[a](${enc("タスク")}/0001_a/${enc("設計")}/${enc("設計")}.md)`, "[a](_tasks/0001_a/_design/design.md)");
  check("markdown", memo, `![図](${enc("タスク")}/0001_a/${enc("図 1")}.png)`, `![図](_tasks/0001_a/${enc("図 1")}.png)`);
  check("markdown", memo, "[x](file:///n/p%20q/タスク/0001_a/設計/設計.md) <file:///n/p%20q/タスク/0001_a>", "[x](file:///n/p%20q/_tasks/0001_a/_design/design.md) <file:///n/p%20q/_tasks/0001_a>");
  check("markdown", memo, "[r]: タスク/0001_a/a.md", "[r]: _tasks/0001_a/_spec/a.md");
  check("html", memo, `<img src="${enc("タスク")}/0001_a/a.md?x=1&amp;y=2"><a href='タスク/0001_a/設計'>`, `<img src="_tasks/0001_a/_spec/a.md?x=1&amp;y=2"><a href='_tasks/0001_a/_design'>`);
});

test("HTML の script・style・pre は、開始タグのリンクだけを直し、中身は変えない", () => {
  const inside = 'const a = "タスク/0001_a/a.md"';
  check("html", memo, `<script src="タスク/0001_a/a.md"></script><script>${inside}</script><p>タスク/0001_a/a.md</p>`, `<script src="_tasks/0001_a/_spec/a.md"></script><script>${inside}</script><p>_tasks/0001_a/_spec/a.md</p>`);
  check("html", memo, '<style>a { background: url("タスク/0001_a/a.md") }</style>', '<style>a { background: url("タスク/0001_a/a.md") }</style>');
});

test("いま開けるリンク・Web の住所・届く先のないリンク・コードブロックの中は変えない", () => {
  for (const text of [
    "[x](https://example.com/設計/設計.md) [y](mailto:a@example.com) [z](#章)",
    "[ない](なくした.md)",
    "```\nタスク/0001_a/設計/設計.md\n[a](タスク/0001_a/a.md)\n```",
    "- 項目\n  ~~~sh\n  cat タスク/0001_a/a.md\n  ~~~",
    "```\r\nタスク/0001_a/a.md\r\n```\r\n",
  ])
    check("markdown", memo, text, text);
  check("html", memo, "<pre>タスク/0001_a/a.md</pre><p>タスク/0001_a/a.md</p>", "<pre>タスク/0001_a/a.md</pre><p>_tasks/0001_a/_spec/a.md</p>");
  check("markdown", memo, "```\r\nx\r\n```\r\nタスク/0001_a\r\n", "```\r\nx\r\n```\r\n_tasks/0001_a\r\n");
  check("markdown", memo, "[^1]: タスク/0001_a/設計/設計.md", "[^1]: _tasks/0001_a/_design/design.md");
  check("markdown", spec, "[^1]: 設計/設計.md に書いた", "[^1]: 設計/設計.md に書いた");
  check("markdown", memo, "```\nタスク/0001_a\n```\nタスク/0001_a\n", "```\nタスク/0001_a\n```\n_tasks/0001_a\n");
  check("markdown", memo, "絶対の `/n/p q/タスク/0001_a/設計/設計.md`", "絶対の `/n/p q/_tasks/0001_a/_design/design.md`");
});
