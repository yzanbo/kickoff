# Markdown の表示（`src/foundation/ui/markdown`）

返答・GitHub の本文・.md のプレビューの部品と読み方・書式付きコピー・選んだ部分の Markdown。

## 地図
- `Markdown.tsx`（部品。差し替える要素は `markdownComponents.tsx`・`MarkdownCodeBlock.tsx`）・`markdownProcessor.ts`（作り置きの処理）・`syntax/`（読み方の組）・`streaming/`（ブロック分け・薄く出す段）・`html/`（中の HTML）・`math/`・`mermaid/`・`markdownHtml.ts`（書式付きコピー）・`selectionMarkdown.ts`

## 決まり
- 読み方は `syntax/` の組 1 つ（1 回の改行も改行。強調の判定は `cjkFlanking`）。表示とコピーで同じ組。
- 中の HTML は、Markdown が HTML と認めた所（raw）だけを `html/` の読み取りで読み、一覧（`html/htmlAllowlist.ts`）の小文字のタグと属性だけを描く（ほかは文字）。HTML の読み取りの部品（parse5・rehype-raw など）は足さない。
- 開きと閉じが同じ親の中でそろったものだけ要素にする（補わない）。タグ 2,000 個・入れ子 32 段・字下げ 10 段を超えたブロックは文字のまま。
- 木にしたあと一覧ともう一度照らす（`html/htmlVerify.ts`）。Kickoff の印（`md-html`・数式・薄く出す段）はそのあと。ファイルのチップの印は Markdown の節にだけ付ける。
- HTML の a はリンクの判定（`linkTargetOf`）を通した行き先だけ、img は Markdown の画像と同じく http・https だけ。HTML の id と # の行き先は `user-html-` の頭（脚注の `user-content-` を横取りさせない）。一覧を広げる前に攻撃の例（`html/htmlAttacks.test.ts`）に足す。
- 確認に渡すリンクの文字（`linkTextOf`。DOM の本文は `domLinkTextOf`）は見える文字（画像は alt も、数式は見た目の部分だけ。MathML・annotation・透明な文字は除く）。
- 「host から画像を n 件表示」の src は描く木から数える（`imageSourcesOf`。正規表現で拾わない）。
- たたむ部分（details）は `MarkdownDetails.tsx` が state で開け閉めし、閉じている間は中身を DOM に置かない（コピー・検索・画像の読み込みから外す）。見出しがなければ「詳細」。開閉は `MarkdownOpenStateContext` にも書く。
- 数式は `math/katexOptions.ts` の設定 1 つ（値はスマホと共有の `@shared/foundation/math`）。色・小さくするサイズの命令は効かせず、`\scriptscriptstyle` は `\scriptstyle`（読めない文字を作らせない）。長さは縦 3em・横 10em、式の箱の高さにも上限（段落はスクロール・行の中は切る）、本文より小さくしない（`Markdown.css`）。描いたあとの整え 3 か所は `math/katexTidy.test.ts` で比べる。
- Mermaid は閉じた枠（`mermaid/mermaidFrame.ts`・`@shared/foundation/mermaidFrame.ts`。外も画面の DOM も読めない）で描き、戻った SVG は `sanitizeSvg` を通す。整え・判定・設定は `@shared/foundation/mermaidSvg.ts`・`mermaidResources.ts`（スマホと共有）。
- 書式付きコピー（`markdownHtml.ts`）は表示と同じ木を書く（HTML の要素の id と印のクラスは書かず、たたむ部分は中身ごと）。
- CSS: HTML だけのタグは `MarkdownHtml.css`（state の層）で、ほかの CSS を戻してから付ける。文字の大きさを変えるタグは 10px〜見出しの大きさ（Markdown も作る sup・code は `Markdown.css` で、HTML の同じタグも戻さない）。

## 落とし穴
- ブロックは空行で分けるが、HTML の入れ物の開きから閉じまでは 1 つにする（`streaming/htmlBlockDepth.ts`。HTML ブロックの中のタグだけを数え、閉じないまま 32,000 字を超えたらまとめない）。
- テスト: `markdownProcessor.test.ts`（分けても全文と同じ）・`html/*.test.ts`・`markdownDetails.test.ts`・`markdownImages.test.ts`。
