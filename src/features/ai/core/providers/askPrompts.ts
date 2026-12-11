/**
 * 名前を付ける・ノートにするため要約する・ブランチの名前を考える、の頼み方（プロバイダーに依らない。どの AI も ask と同じく 1 回だけ聞く）
 */

/** 要約に渡す文の上限 */
const MAX_SUMMARIZE_CHARS = 60_000;

/** 最初の依頼からチャットの名前を作る頼み */
export const titlePrompt = (text: string) =>
  `次の依頼内容に、20 文字以内の日本語のタイトルを付けてください。タイトルだけを出力し、記号や引用符は付けないでください。\n\n---\n${text.slice(0, 2000)}`;

/** 答えをチャットの名前にする（囲みの引用符を外し、1 行目だけ） */
export const cleanTitle = (answer: string) =>
  answer
    .trim()
    .replace(/^["'「『]|["'」』]$/g, "")
    .split("\n")[0]
    .slice(0, 40);

/** あとで読み返すノートにするため、文を短くまとめる頼み */
export const summarizePrompt = (text: string) =>
  `次の「---」より後ろの文を、あとで読み返すためのノートとして、日本語の Markdown で要点を短くまとめてください。` +
  `文に書いてあることだけを使い、書いていないこと（推測・助言・次にやること・ほかで知っている決まり）は足さないでください。` +
  `大事な決定・理由・手順・名前（ファイル名・コマンドなど）は残してください。短い文なら、ほぼそのままでかまいません。` +
  `前置きや「以下は要約です」などの文は書かず、まとめた本文だけを出力してください。見出し（#）は使わないでください。\n\n---\n${text.slice(0, MAX_SUMMARIZE_CHARS)}`;

/** ブランチの名前の頼みに渡す文の上限（作業の説明の頭だけで足りる） */
const MAX_BRANCH_SOURCE_CHARS = 2000;
/** ブランチの名前（英語の部分）の文字数の上限 */
const MAX_BRANCH_SLUG_CHARS = 40;

/** 作業の説明から、Git のブランチの名前にする英語の短い名前を作る頼み */
export const branchPrompt = (text: string) =>
  `次の作業をする Git のブランチの名前を考えてください。英語の小文字の単語 2〜5 個をハイフンでつないだ短い名前（例: fix-login-timeout）だけを 1 行で出力し、` +
  `説明・記号・引用符・「feature/」などの頭は付けないでください。\n\n---\n${text.slice(0, MAX_BRANCH_SOURCE_CHARS)}`;

/**
 * 答えをブランチの名前の英語の部分にする（1 行目だけ。小文字にし、英数字のほかはハイフン 1 つにまとめ、頭の「xxx/」と両端のハイフンを外す。
 * 長ければ単語の切れ目で切る）。Git のブランチ名として正しい形（.・空白・制御文字・「..」・「@{」・末尾の「.lock」を含まない）だけが残る。作れなければ空
 */
export function cleanBranchSlug(answer: string): string {
  const line = answer.trim().split("\n")[0] ?? "";
  const slug = line
    .toLowerCase()
    .replace(/^[^/]*\//, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug.length <= MAX_BRANCH_SLUG_CHARS) return slug;
  const cut = slug.slice(0, MAX_BRANCH_SLUG_CHARS + 1);
  const at = cut.lastIndexOf("-");
  return (at > 0 ? cut.slice(0, at) : cut.slice(0, MAX_BRANCH_SLUG_CHARS)).replace(/-+$/, "");
}
