import assert from "node:assert/strict";
import { test } from "vitest";
import { movedPromptFileNames } from "./promptNames";
import { movedTextPaths, oldPathsOf, type PathPair } from "./textPaths";

const PAIRS: PathPair[] = [
  ["タスク", "_tasks"],
  ["タスク/タスク候補", "_tasks/_candidates"],
  ["タスク/タスク候補/案 1.md", "_tasks/_candidates/案 1.md"],
  ["タスク/0001_a", "_tasks/0001_a"],
  ["タスク/0001_a/設計", "_tasks/0001_a/_design"],
  ["タスク/0001_a/設計/設計.md", "_tasks/0001_a/_design/design.md"],
  ["タスク/0001_a/設計/図.png", "_tasks/0001_a/_design/図.png"],
  ["タスク/0001_a/a.md", "_tasks/0001_a/_spec/a.md"],
  ["タスク/0002_長い 名前", "_tasks/0002_長い 名前"],
  ["タスク/0002_長い 名前/仕様レビュー", "_tasks/0002_長い 名前/_spec-reviews"],
  ["タスク/0002_長い 名前/仕様レビュー/仕様レビュー 1 回目.md", "_tasks/0002_長い 名前/_spec-reviews/spec-review-1.md"],
  ["録音", "_recordings"],
  ["録音/2026-01-01", "_recordings/2026-01-01"],
  ["録音/2026-01-01/会議.md", "_recordings/2026-01-01/会議.md"],
];
const own = [oldPathsOf(PAIRS)];

const CASES: [name: string, text: string, moved: string][] = [
  ["ファイルまで", "`タスク/0001_a/設計/設計.md` を見る", "`_tasks/0001_a/_design/design.md` を見る"],
  ["空白のある名前", "タスク/0002_長い 名前/仕様レビュー/仕様レビュー 1 回目.md の 3", "_tasks/0002_長い 名前/_spec-reviews/spec-review-1.md の 3"],
  ["フォルダまで", "タスク/0001_a/設計/ と タスク/0001_a", "_tasks/0001_a/_design/ と _tasks/0001_a"],
  ["もうないものは、実物に当たる所まで", "タスク/0001_a/計画/案.md", "_tasks/0001_a/計画/案.md"],
  ["もっと前の名前", "タスク/0001_a/設計.md", "_tasks/0001_a/_design/design.md"],
  ["名前を変えたタスク", "「タスク/0002_前の名前/仕様レビュー 1.md」", "「_tasks/0002_前の名前/仕様レビュー 1.md」"],
  ["名前を変えたタスクの、いまの名前で始まる前の名前", "タスク/0001_ab/設計/設計.md", "_tasks/0001_ab/設計/設計.md"],
  ["名前を変えたタスクの、中が当たらないもの（後ろの文を消さない）", "タスク/0002_前の名前 と src/設計", "_tasks/0002_前の名前 と src/設計"],
  ["名前の後ろの文と、別のパス", "タスク/0001_aを見て、docs/設計.md も直す", "_tasks/0001_aを見て、docs/設計.md も直す"],
  ["名前を変えたタスクの後ろの文と、別のパス", "- タスク/0001_旧名: 詳細は設計/設計.md", "- _tasks/0001_旧名: 詳細は設計/設計.md"],
  ["名前を変えたタスクの後ろのリンク", "[タスク/0001_旧名](docs/設計.md)", "[_tasks/0001_旧名](docs/設計.md)"],
  ["名前を省いた書き方", "タスク/0001_*、タスク/0002_…/設計", "_tasks/0001_*、_tasks/0002_…/設計"],
  ["候補", "タスク/タスク候補/案 1.md", "_tasks/_candidates/案 1.md"],
  ["録音", "録音/2026-01-01/会議.md", "_recordings/2026-01-01/会議.md"],
  ["助詞の後ろ", "設計はタスク/0001_a/a.mdにある", "設計は_tasks/0001_a/_spec/a.mdにある"],
  ["名前の後ろに文が続く", "タスク/0001_aの設計", "_tasks/0001_aの設計"],
  ["ディスクの濁点を分けた書き方", "タスク/0001_a/設計/設計.md が".normalize("NFD"), `_tasks/0001_a/_design/design.md${" が".normalize("NFD")}`],
];

test("文の中の前のパスを、実物に当たるいちばん長い所まで、いまのパスにする。もう一度当てても変わらない", () => {
  for (const [name, text, moved] of CASES) {
    assert.equal(movedTextPaths(text, own), moved, name);
    assert.equal(movedTextPaths(moved, own), moved, `${name}（2 回目）`);
  }
});

test("前の名前だけの文字・ひな形・知らない番号・名前だけのファイル・Web の住所は変えない", () => {
  for (const text of [
    "「タスク/」に置く",
    "タスク/タスク候補/ の中",
    "タスク/NNNN_名前/設計.md",
    "タスク/0099_z/設計.md",
    "`設計.md` に書いた",
    "開発履歴/0001_a/設計.md",
    "https://example.com/タスク/0001_a/設計.md",
    "録音/と文字起こし",
    // 別の名前の終わりが同じだけのもの
    "サブタスク/0001_a/a.md",
    "サブタスク/0001_a/a.md".normalize("NFD"),
    "_録音/2026-01-01/会議.md",
    "会議録音/2026-01-01/会議.md",
  ])
    assert.equal(movedTextPaths(text, own), text);
});

test("「/」の後ろは、前の部分が指す置き場で引く。どこか分からなければ、名前がぴったり当たるものだけ", () => {
  const other = oldPathsOf([["タスク", "_tasks"], ["タスク/0001_ほか", "_tasks/0001_ほか"]]);
  const areaBefore = (before: string) => (before.endsWith("/n/other") ? other : before.endsWith("/n/まだ") ? oldPathsOf([]) : null);
  const moved = (text: string) => movedTextPaths(text, own, areaBefore);
  assert.equal(moved("/n/other/タスク/0001_ほか/x.md"), "/n/other/_tasks/0001_ほか/x.md");
  assert.equal(moved("/n/まだ/タスク/0001_a/設計/設計.md"), "/n/まだ/タスク/0001_a/設計/設計.md");
  assert.equal(moved("../../タスク/0001_a/設計/設計.md"), "../../_tasks/0001_a/_design/design.md");
  assert.equal(moved("どこか/タスク/0001_違う/設計.md"), "どこか/タスク/0001_違う/設計.md");
});

test("頼み方の文は、ファイルの名前だけの文字も直す（ほかのファイルの名前は拾わない）", () => {
  const text = "「設計/設計.md」に書く。{フォルダ}/設計.md、仕様レビュー/仕様レビュー N 回目.md、実装後レビュー 2.md、docs/設計.md、基本設計.md";
  const moved = "「_design/design.md」に書く。{フォルダ}/_design/design.md、_spec-reviews/spec-review-N.md、_impl-reviews/impl-review-2.md、docs/設計.md、基本設計.md";
  assert.equal(movedPromptFileNames(text), moved);
  assert.equal(movedPromptFileNames(moved), moved);
});
