import assert from "node:assert/strict";
import { test } from "vitest";
import { previewMarks, type PreviewMark } from "./previewMarks";
import { noteMarkdownParser } from "./noteMarkdown";

/** 編集の部品と同じ読み取り（表の拡張・日本語向けの強調・上付きなどを外したもの） */
const md = noteMarkdownParser;
/** 日本語向けの強調の拡張だけを外した読み取り（拡張が効いていることと、英語の文を変えないことの確かめ） */
const plain = noteMarkdownParser.configure({ remove: ["CjkFriendlyEmphasis", "CjkFriendlyStrikethrough"] });
/** 印を、種類と対象の文字で並べる（読みやすく比べる） */
function marksOf(text: string, activeLine: number | null = null, reader = md) {
  const lineOf = (pos: number) => text.slice(0, pos).split("\n").length - 1;
  const marks = previewMarks(reader.parse(text), text, (pos) => lineOf(pos) === activeLine);
  return marks.map((m: PreviewMark) => (m.kind === "line" ? `line:${m.cls}@${lineOf(m.at)}` : `${m.kind}${"cls" in m ? `:${m.cls}` : ""}${"checked" in m ? `:${m.checked}` : ""}=${JSON.stringify(text.slice(m.from, m.to))}`));
}

/** 画像の印の src と説明 */
function imagesOf(text: string) {
  return previewMarks(md.parse(text), text, () => false).flatMap((m) => (m.kind === "image" ? [`${m.src}|${m.alt}`] : []));
}

test("previewMarks: 見出しの # と空白を隠し、行に見出しの見た目を付ける。カーソルの行は記号を残す", () => {
  assert.deepEqual(marksOf("## 見出し\n本文"), ["line:md-h2@0", 'hide="## "']);
  assert.deepEqual(marksOf("## 見出し\n本文", 0), ["line:md-h2@0"]);
});

test("previewMarks: 太字・斜体・コード・取り消し線の記号を隠し、中身に見た目を付ける", () => {
  assert.deepEqual(marksOf("**太** *斜* `c` ~~消~~"), [
    'span:md-strong="**太**"',
    'hide="**"',
    'hide="**"',
    'span:md-em="*斜*"',
    'hide="*"',
    'hide="*"',
    'span:md-code="`c`"',
    'hide="`"',
    'hide="`"',
    'span:md-strike="~~消~~"',
    'hide="~~"',
    'hide="~~"',
  ]);
});

test("previewMarks: リンクは文だけを見せ、[ ] ( ) と URL を隠す", () => {
  assert.deepEqual(marksOf("[文](https://x.y)"), ['span:md-link="[文](https://x.y)"', 'hide="["', 'hide="]"', 'hide="("', 'hide="https://x.y"', 'hide=")"']);
});

test("previewMarks: 箇条書きは「•」、タスクは記号を隠してチェックボックス、番号付きはそのまま", () => {
  assert.deepEqual(marksOf("- 項目\n- [ ] やる\n- [x] 済み\n1. 番号"), ['bullet="-"', 'hide="- "', 'task:false="[ ]"', 'hide="- "', 'task:true="[x]"']);
  // カーソルの行は記号をそのまま
  assert.deepEqual(marksOf("- 項目", 0), []);
});

test("previewMarks: 引用は行ごとに見た目を付けて > を隠し、コードの塊は行に見た目を付けて閉じの ``` を隠し（開きの行はコードの見出し）、区切り線は線に", () => {
  assert.deepEqual(marksOf("> 引用\n\n```js\na\n```\n\n---"), [
    "line:md-quote@0",
    'hide="> "',
    "line:md-codeblock@2",
    "line:md-codeblock@3",
    "line:md-codeblock@4",
    'hide="```"',
    'rule="---"',
  ]);
  // カーソルのある行（閉じの ``` の行）は残す
  assert.deepEqual(marksOf("```js\na\n```", 2), ["line:md-codeblock@0", "line:md-codeblock@1", "line:md-codeblock@2"]);
  // 引用の中の塊はコードの見出しを出さないので、開きの ``` と言語名も隠す
  assert.deepEqual(marksOf("> ```js\n> a\n> ```").filter((m) => m.startsWith("hide")), ['hide="> "', 'hide="```"', 'hide="js"', 'hide="> "', 'hide="> "', 'hide="```"']);
});

test("previewMarks: 印の内側が記号で外側が日本語の太字・取り消し線も、返答の表示と同じく読む（日本語向けの拡張）", () => {
  assert.deepEqual(marksOf("**「強調」**は"), ['span:md-strong="**「強調」**"', 'hide="**"', 'hide="**"']);
  assert.deepEqual(marksOf("**ノート（.md）**と**チャット（.json）**の違い"), [
    'span:md-strong="**ノート（.md）**"',
    'hide="**"',
    'hide="**"',
    'span:md-strong="**チャット（.json）**"',
    'hide="**"',
    'hide="**"',
  ]);
  assert.deepEqual(marksOf("~~取消（x）~~です"), ['span:md-strike="~~取消（x）~~"', 'hide="~~"', 'hide="~~"']);
  // 日本語向けの拡張がないと太字にならない（拡張が効いていることの確かめ）
  assert.deepEqual(marksOf("**「強調」**は", null, plain), []);
});

test("previewMarks: 英語の文・語の中の _・~ 1 つの木は、日本語向けの拡張があっても変わらない", () => {
  for (const text of ["foo**bar**baz", "snake_case_name", "__init__", "x * y * z", "a *b* c ~~d~~ e", "5~10秒", "**太字**は", "__下線（x）__です"]) {
    assert.equal(md.parse(text).toString(), plain.parse(text).toString(), text);
  }
});

test("previewMarks: 定義のない [文字] は角かっこごと文字のまま、定義のある参照はリンクにする", () => {
  assert.deepEqual(marksOf("配列 [2, 3] とキー ⌘[ ⌘]"), []);
  assert.deepEqual(marksOf("[名前] と [x]\n\n[名前]: https://x.y"), ['span:md-link="[名前]"', 'hide="["', 'hide="]"', "line:md-linkdef@2"]);
});

test("previewMarks: 行き先を書いた画像は描く物に替え、![[名前]] は文字のまま。定義の行は薄い小さな文字（脚注の定義は除く）", () => {
  assert.deepEqual(marksOf("![[a.png]] ![説明](b.png)"), ['image="![説明](b.png)"']);
  assert.deepEqual(marksOf("![説明](b.png)", 0), []);
  assert.deepEqual(marksOf("[a]: https://x.y"), ["line:md-linkdef@0"]);
  assert.deepEqual(marksOf("[^1]: 注"), []);
});

test("previewMarks: <URL> は < > を隠してリンクに、URL のそのまま書きは日本語の記号の手前までリンクに", () => {
  assert.deepEqual(marksOf("<https://x.y>"), ['span:md-link="<https://x.y>"', 'hide="<"', 'hide=">"']);
  assert.deepEqual(marksOf("見る https://x.y/a。次"), ['span:md-link="https://x.y/a"']);
});

test("previewMarks: 下線で書く見出しは中身の行に見出しの見た目を付け、下線の行を隠す", () => {
  assert.deepEqual(marksOf("見出し\n==="), ["line:md-h1@0", 'hide="==="']);
  assert.deepEqual(marksOf("見出し\n---", 1), ["line:md-h2@0"]);
});

test("previewMarks: \\ の打ち消しは \\ を隠し、実体参照は文字に、行の中の HTML は描く物に替える（カーソルの行は元の文字）", () => {
  assert.deepEqual(marksOf("\\*星\\*"), ['hide="\\\\"', 'hide="\\\\"']);
  assert.deepEqual(marksOf("A &amp; B"), ['text="&amp;"']);
  assert.deepEqual(marksOf("改行<br>と<kbd>**K**</kbd>"), ['html="<br>"', 'html="<kbd>**K**</kbd>"']);
  assert.deepEqual(marksOf("改行<br>と", 0), []);
});

test("previewMarks: 画像の印は src と説明を持つ", () => {
  assert.deepEqual(imagesOf("![赤い 四角](img/a.png)"), ["img/a.png|赤い 四角"]);
});

test("previewMarks: 脚注の印は上付きの番号、定義の行は頭を番号にして小さな文字（定義のない印は文字のまま）", () => {
  assert.deepEqual(marksOf("本文[^a]と[^ない]\n\n[^a]: 注"), ['sup="[^a]"', "line:md-footdef@2", 'text="[^a]: "']);
  assert.deepEqual(marksOf("本文[^a]\n\n[^a]: 注", 2), ['sup="[^a]"', "line:md-footdef@2"]);
});
