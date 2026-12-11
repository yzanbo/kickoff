// 守る置き場（3 つの AI で共通）: AI の設定の置き場と git のフック・設定。書くと次の会話から（git のフックは git を動かしたときに）、
// AI の砂場の外で利用者と同じ権限で動く設定になりうる。3 つの AI（Claude Code・Codex・agy）の置き場をすべて、どの AI でも守る。
// 当て方は AI ごと: コマンドはどれも砂場で書かせない。ファイルの編集は、Claude は Claude Code が見張らない置き場だけ・Codex はすべてを承認カードで聞き、
// agy は断る（agy は砂場の中で自分で書くので、承認しても書けない）
import path from "node:path";
import { isInside, pathAndReal } from "@/foundation/core/system/paths";
import { askApproval, isAllowed, wordsOf, type ApprovalContext } from "@/features/ai/core/permissionMode";
import type { GateAsk, GateCall, GateOutcome, ProviderTurnParams } from "@/features/ai/core/providers/types";

/**
 * 作業場所と書けるフォルダの直下の AI の設定の置き場: Claude Code（.claude・.mcp.json）・Codex（.codex）・agy（.agents）・Gemini CLI（.gemini）。
 * プロジェクトの信頼が聞くきっかけにする置き場（@shared/projectTrust の CONFIG_PLACES）に、Gemini CLI の置き場を足したもの
 */
export const AI_CONFIG_PLACES = [".claude", ".mcp.json", ".codex", ".agents", ".gemini"] as const;
export type AiConfigPlace = (typeof AI_CONFIG_PLACES)[number];

/** 置き場の中でも守らない場所（Claude Code のサブエージェントのワークツリー。中は作業場所の写しで、設定ではない） */
const PLACE_EXCEPTIONS: { readonly [P in AiConfigPlace]?: string } = { ".claude": "worktrees" };

/** 書ける .git（共有の .git）の中の守る場所。オブジェクト・refs・index は書けるので、コミットはできる */
const GIT_PROTECTED = ["hooks", "config"];

/** 守る場所（どれも絶対パス）と、その中でも書ける場所 */
export interface ProtectedPlaces {
  paths: string[];
  except: string[];
}

/** dirs のうち .git という名前のフォルダ（書ける共有の .git）のフックと設定 */
export const gitProtectedOf = (dirs: readonly string[]): string[] =>
  dirs.filter((dir) => path.basename(dir) === ".git").flatMap((dir) => GIT_PROTECTED.map((sub) => path.join(dir, sub)));

/** roots（作業場所と書けるフォルダ）の直下の置き場（places。省けば全部）と、git（false でなければ）: roots の中の書ける .git のフックと設定 */
export function protectedPlacesOf(roots: readonly string[], opts: { places?: readonly AiConfigPlace[]; git?: boolean } = {}): ProtectedPlaces {
  const unique = [...new Set(roots)];
  const places = opts.places ?? AI_CONFIG_PLACES;
  const except = unique.flatMap((root) =>
    places.flatMap((place) => {
      const inner = PLACE_EXCEPTIONS[place];
      return inner ? [path.join(root, place, inner)] : [];
    }),
  );
  return { paths: [...new Set([...unique.flatMap((root) => places.map((place) => path.join(root, place))), ...(opts.git === false ? [] : gitProtectedOf(unique))])], except };
}

/**
 * 守る場所と比べるパスの形: 大文字・小文字と Unicode の正規化の違いを畳む（macOS の既定のディスクは区別しないので、AI が .CODEX のように字面を変えて
 * 書いても同じ置き場になり、CLI もそこを読むため。ſ → s・K（ケルビン）→ k のように同じ名前になる文字も、大文字にしてから小文字にしてそろえる）。
 * 砂場（Seatbelt）はもともとディスクと同じく区別せずに比べるので、畳むのは Kickoff 自身の判定（承認カード・agy の断り・Codex の追加の権限）。
 * 区別するディスクでは、字面だけが違う別の場所も守る側に倒れる
 */
export const foldPlacePath = (p: string): string => p.normalize("NFC").toUpperCase().toLowerCase().normalize("NFC");

/** target がどれかのフォルダの中（そのものも）か。字面と実体（pathAndReal）の両方を、畳んだ形（foldPlacePath）で比べる */
export function isInsideAnyFolded(dirs: readonly string[], target: string): boolean {
  const targets = pathAndReal(target).map(foldPlacePath);
  return dirs.some((dir) => pathAndReal(dir).some((root) => targets.some((t) => isInside(foldPlacePath(root), t))));
}

/** その場所が守る場所の中か（except の中は外す。字面と実体の両方を、大文字・小文字などを畳んで比べる） */
export const isProtectedPlace = (places: ProtectedPlaces, target: string): boolean => isInsideAnyFolded(places.paths, target) && !isInsideAnyFolded(places.except, target);

/** 利用者がカードで断ったとき AI に返す文 */
export const PROTECTED_WRITE_DENIED = "利用者が拒否しました（AI の設定・git のフックなどを守る場所への書き込み）。そのファイルは書き込まずに進めるか、利用者に代わりの方法を聞いてください";

/** 画面・AI に見せるパス（作業場所の中は作業場所からの相対パス） */
const shown = (cwd: string, target: string) => (isInside(cwd, target) ? path.relative(cwd, target) || "." : target);

/**
 * 守る場所への書き込みを、権限モードに関係なく（Auto mode でも）承認カードで聞く（「覚える」は出さない。毎回聞く）。
 * call: カードに出す呼び出し（省けば Write と書く先。Claude の Edit なら差分が見える）。folders: 守る場所を書けるようにする頼み（Codex の追加の権限）
 */
export async function askProtectedWrite(
  ctx: ApprovalContext & { params: Pick<ProviderTurnParams, "cwd"> },
  targets: readonly string[],
  ask: GateAsk & { folders?: boolean; call?: GateCall } = {},
): Promise<GateOutcome> {
  const { cwd } = ctx.params;
  const list = targets.map((t) => shown(cwd, path.resolve(cwd, t)));
  const call = ask.call ?? { name: "Write", input: { file_path: targets[0], ...(targets.length > 1 ? { [ask.folders ? "folders" : "files"]: [...targets] } : {}) } };
  const decision = await askApproval(ask.signal ? { ...ctx, signal: ask.signal } : ctx, {
    kind: "permission",
    toolName: call.name,
    input: call.input,
    title: `${ask.folders ? "AI の設定などを守る場所を書けるようにしようとしています" : "AI の設定などを守る場所に書き込もうとしています"}: ${list.join("・")}`,
    description:
      "AI（Claude Code・Codex・Gemini）がプロジェクトの設定（MCP サーバー・フック・スキル・コマンドの決まり）や git のフック・設定として読む場所です。書き込むと、次の会話から（git のフックは git を動かしたときに）" +
      "Kickoff の砂場の外で動く設定になりえます。Kickoff の AI の守りが、権限モードに関係なく書き込む前に確かめています。",
    canRemember: false,
    ...(ask.toolUseId ? { toolUseId: ask.toolUseId } : {}),
    ...(ask.agentId ? { agentId: ask.agentId } : {}),
  });
  if (isAllowed(decision)) return { allow: true, approved: true };
  const words = wordsOf(decision);
  return { allow: false, reason: words ? `${PROTECTED_WRITE_DENIED}（利用者の言葉: ${words}）` : PROTECTED_WRITE_DENIED };
}
