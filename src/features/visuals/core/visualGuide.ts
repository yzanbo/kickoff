// AI が図を描く前に読む書き方の説明（kickoff_chat の visual_guide の答え）。いつもの指示には「図はツールで描く」だけを書き、
// 細かい書き方は描くときに種類ごとに読ませる（いつもの指示を長くしないため）
import { VISUAL_CDN_ORIGINS, VISUAL_CODE_MAX, VISUAL_THEME_VARS, type VisualGuideTopic } from "@shared/visuals/aiVisual";

/**
 * 図の前の文の決まり（いつもの指示・MCP の説明・この説明で同じ文を使う）。AI は図を先にまとめて描き、図の前の説明を
 * 返答の文にせず考えの中に書きがちで、指示で順番を頼んでも図が返答の初めに固まるので、説明を呼び出しの lead に入れさせる
 */
export const VISUAL_PLACEMENT_RULE =
  "図の前に置く文（何の図か・前提。2 枚目からは前の図の読み方とのつなぎも）は show_visual の lead に書く。lead は図のすぐ上に返答の文として出るので、本文で繰り返さない。最後の図の読み方とまとめは、描き終えたあとの本文に書く。";

/** どの種類にも付ける共通の決まり */
const COMMON = [
  "# Kickoff の図の共通の決まり",
  "- show_visual で描いた図は、返答の中（呼んだ位置。文の間）に閉じた枠で出ます。",
  `- 図の前の文: ${VISUAL_PLACEMENT_RULE}`,
  "  例: lead「キーチェーンには秘密鍵と証明書が入っていて、2 つの組を ID と呼びます。」→ 図 1、lead「ID の秘密鍵で署名し、証明書で確かめます。流れは次のとおりです。」→ 図 2 → 本文（図 2 の読み方・まとめ）。",
  "- 返答の本文に visual_id や図の目印（<!-- … --> の HTML のコメント・[図: …] など）を書かないでください（本文で図の場所を指す書き方はありません）。",
  "- kind: 構造の図（流れ・順序・状態・関係・ER・ガント）は mermaid、形を自分で決める図・絵は svg、グラフ・画面のラフ・動く部品は html。",
  "- svg は <svg ...> から始め、viewBox を付けて width は書かない（枠の幅に合わせて縮む）。html は <style>・<script> を含む HTML の断片か 1 枚のページ全体。",
  `- 中身は ${VISUAL_CODE_MAX.toLocaleString("en-US")} 文字まで。描き直すときは update_visual に、show_visual が返した visual_id と新しい中身の全体を渡す（差分ではなく全体）。`,
  "- 高さは中身に合わせて枠が決めます。100vh・height: 100% で高さを決めないでください（画面の高さの 8 割を超えると枠の中でスクロール）。",
  "- 色はテーマの変数を使ってください（ダーク・ライトの切り替えにその場で合わせます）。値を決め打ちすると、どちらかのテーマで読めなくなります:",
  `  ${VISUAL_THEME_VARS.join(" ")}`,
  "  例: background: var(--vis-bg); color: var(--vis-text); border: 1px solid var(--vis-border)。SVG の fill / stroke にも var(--vis-...) が使えます。",
  `- 外から読めるのは次の CDN のライブラリだけです: ${VISUAL_CDN_ORIGINS.join(" ")}。ほかへの通信（fetch・画像・フォント）はできません。画像は SVG か data: の URL で中に書いてください。`,
  "- 枠は Kickoff の画面・ファイル・API に触れられません。秘密の値・利用者のデータを図の中に書かないでください。",
];

const DIAGRAM = [
  "# 構造の図（diagram）",
  "- 流れ・順序・状態の移り変わり・テーブルの関係・予定は kind: mermaid で書く（配置は Mermaid が決める）。flowchart / sequenceDiagram / stateDiagram-v2 / erDiagram / gantt / classDiagram / mindmap が使えます。",
  '- flowchart の文字は "…" で囲む: 箱は A["送る人"]、線は A -->|"暗号化"| B、subgraph は ID と題名を分けて subgraph s1["通信の暗号化（TLS / HTTPS）"]。囲まずにかっこ・[ ]・{ }・/ を書くと、その 1 か所で図全体が描けなくなります（とくに subgraph の題名のかっこ）。',
  "- flowchart の並びは線で決まります。線でつながっていない subgraph は、書いた順と逆（3・2・1）に並びます（TD なら横に、LR なら縦に）。順番のある箱・subgraph（手順 1・2・3 など）は、必ず前から順に線でつないでください: 矢印を見せるなら A --> B --> C、見せないなら見えない線 A ~~~ B ~~~ C（subgraph の ID どうしもつなげます）。",
  "- subgraph の中の direction（LR など）は、中の箱が線でつながっていないと効きません。中で横に並べるときも ~~~ か --> でつなぐ。",
  "- 横の流れの段を上から順に積むとき（「TLS の流れ」の下に「E2EE の流れ」など）は、flowchart TD にして各 subgraph の中に direction LR を書き、subgraph の ID どうしを s1 ~~~ s2 でつなぐ（flowchart LR のまま並べると、書いた順と逆に縦に積まれます）。",
  "- Mermaid の色は書かなくてよい（テーマに合わせて描きます）。塗りを付けるなら classDef で fill だけを付け、文字の色は付けない（Kickoff が読める色に直します）。",
  "- 箱の文字は短く（1 行 20 文字ほど）。改行は <br/>。日本語はそのまま書けます。",
  "- Mermaid で配置を決められない図（決まった並びの配置図・地図のような図）は kind: svg で、viewBox の中に座標で描く。文字は font-family: var(--vis-font)、文字が箱からはみ出さないよう幅に余裕を取る。",
];

const CHART = [
  "# グラフ（chart）",
  "- kind: html で、Chart.js（https://cdn.jsdelivr.net/npm/chart.js）などを <script src> で読み、<canvas> に描く。データは <script> の中に書く。",
  "- 色はテーマの変数から取る: getComputedStyle(document.documentElement).getPropertyValue('--vis-chart-1').trim()。文字・線も --vis-text・--vis-muted・--vis-border。",
  "- canvas の親に高さを決める（例: <div style=\"height: 320px\"><canvas></canvas></div>）。Chart.js は maintainAspectRatio: false。",
  "- 少ない点の棒グラフなどは、ライブラリを使わずに kind: svg で描いてもよい（オフラインでも描けます）。",
];

const MOCKUP = [
  "# 画面のラフ（mockup）",
  "- kind: html で、HTML と CSS で組む（SVG で座標を計算するより崩れにくい）。flex / grid で並べ、幅は % か max-width で、狭い枠でも崩れないように。",
  "- 地・文字・線はテーマの変数で。ボタン・入力欄は見た目だけでよい（押しても何も起きなくてよい）。",
  "- 案を並べて比べるときは、案ごとに見出しを付けて縦に並べる。",
];

const INTERACTIVE = [
  "# 動く部品（interactive）",
  "- kind: html の中の <script> で動かせます（タブの切り替え・計算機・絞り込み・並べ替えなど）。",
  "- 図の中のボタンから、このチャットに発言を送れます: sendPrompt('A 案で進めて')。利用者が押したときだけ送られます（読み込んだだけ・タイマーからは送れません）。",
  "- 選んでもらう部品を作ったら、選んだ結果を sendPrompt で送るボタンを置いてください（返答の文でも、何を押せばよいかを書く）。",
  "- localStorage・Cookie・別のウィンドウは使えません。状態は変数に持ってください。",
];

const MATH = [
  "# 数式（math）",
  "- 数式は図のツールを使わず、返答の文の中に書きます（KaTeX で描きます）。",
  "- 段落の数式は $$ … $$（行をまたいでよい）か、行の頭からの \\[ … \\]。文の中の数式は \\( … \\) か $ … $。",
  "- 1 つの $ は、中身が数式らしいときだけ数式になります（値段の $5・シェルの $HOME はそのまま）。迷ったら \\( … \\) を使う。",
  "- コードの中（` ` や ``` ```）の $ は数式になりません。",
];

const TOPICS: Record<VisualGuideTopic, string[]> = { diagram: DIAGRAM, chart: CHART, mockup: MOCKUP, interactive: INTERACTIVE, math: MATH };

/** 書き方の説明（topics の種類ごとの説明と共通の決まり。topics が空なら全部） */
export function visualGuide(topics: readonly VisualGuideTopic[]): string {
  const picked = topics.length > 0 ? [...new Set(topics)] : (Object.keys(TOPICS) as VisualGuideTopic[]);
  return [COMMON.join("\n"), ...picked.map((t) => TOPICS[t].join("\n"))].join("\n\n");
}
