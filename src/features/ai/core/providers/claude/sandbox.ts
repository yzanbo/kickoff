// AI の Bash の砂場を Claude Code の砂場の設定（SDK の sandbox。macOS の Seatbelt）に直す（一覧は guard の bashSandbox.ts）
import type { Options } from "./wire";
import type { SandboxPlan } from "@/features/ai/core/providers/types";
import { claudeUnwatchedDirs } from "./protectedPlaces";

/** Claude Code が中継の承認を聞くときのツールの名前（自分の中継を使うときだけ来る。ネットワークは絞らないので、聞かずに許す） */
export const SANDBOX_NETWORK_TOOL = "SandboxNetworkAccess";

/**
 * 砂場の設定。Kickoff が絞るのは書き込み（と AI に見せないノート・Kickoff の保存先の読み）だけで、Claude Code の砂場が既定で断るほかのもの（この Mac の中の開発サーバー・DB への接続と待ち受け、docker などの Unix ソケット、
 * キーチェーン（gh の鍵）などのシステムのサービス、外への通信）は通す（どれも、通さないと止まる）。
 * 保存したログインの置き場（~/.ssh の鍵・~/.aws・~/.config/gcloud・~/.azure・~/.gnupg・Claude Code のサインインなど）の読みは、credentials を渡さず Claude Code の既定（preset "standard"）のまま隠す。
 * npm・gh・Git の https・Docker・Kubernetes の資格情報とキーチェーンは読める。Codex・agy の砂場はこれらを隠さないので、aws・gcloud などが動くのはそちらだけ
 * （利用者が自分の ~/.claude/settings.json に sandbox.credentials.preset "none" か allowRead を書けば、Claude でも読める）
 */
export function claudeSandbox(sandbox: SandboxPlan): NonNullable<Options["sandbox"]> {
  return {
    enabled: true,
    // 砂場を起こせなければ、砂場なしで流さずに作業を失敗にする（砂場を切る設定は足さない）
    failIfUnavailable: true,
    // 砂場の外で流し直す道（dangerouslyDisableSandbox）は切る。外で流すのは決まりのコマンドだけ
    allowUnsandboxedCommands: false,
    excludedCommands: sandbox.unsandboxedCommands,
    filesystem: claudeFilesystem(sandbox),
    network: {
      allowLocalBinding: true,
      allowAllUnixSockets: true,
      allowMachLookup: ["*"],
      ...(sandbox.proxyPort !== null ? { httpProxyPort: sandbox.proxyPort } : {}),
    },
  };
}

type ClaudeFilesystem = NonNullable<NonNullable<Options["sandbox"]>["filesystem"]>;

/**
 * 砂場のファイルの決まり。Claude Code は読めるフォルダ（additionalDirectories）も書けるようにするので、添付・参照資料は書かせない側に入れる。
 * AI に見せないノートと Kickoff の保存先は読みも止め（砂場の中の Bash の cat・grep -r など。砂場の外で流すコマンドには効かない）、
 * 保存先の中の例外は allowRead で読めるように戻す（allowRead は denyRead より強いので、見せないノートを中に持つ例外は guard の storeGuardOf が外している）。
 * 書きは allowWrite の中だけで、denyWrite の中を書けるように戻す設定がないので、保存先を丸ごと書かせない側に入れるのは中に書ける例外（ゴミ箱など）がないときだけ。
 * 例外があるときは、書ける場所が保存先を含むとき（ホームフォルダをプロジェクトにした・保存先が一時フォルダの中など）に guard が作る書かせない項目（unwritable）を入れる
 * （ふだんの保存先は書ける場所の外にあり、例外のほかはもともと書けない）。
 * 書けるフォルダの直下のほかの AI の設定の置き場（.codex・.agents・.gemini）も書かせない（Claude Code は自分の置き場と git のフック・設定だけを書かせない。protectedPlaces.ts）
 */
function claudeFilesystem(sandbox: SandboxPlan): ClaudeFilesystem {
  const store = sandbox.store ?? null;
  const denyRead = [...(sandbox.deniedReadDirs ?? []), ...(store ? [store.dir] : [])];
  const allowRead = store ? [...store.readable, ...store.writable] : [];
  const storeDenyWrite = store === null ? [] : store.writable.length === 0 ? [store.dir] : (store.unwritable ?? []);
  const denyWrite = [...new Set([...sandbox.readOnlyDirs, ...storeDenyWrite, ...claudeUnwatchedDirs(sandbox.writableDirs)])];
  return { allowWrite: sandbox.writableDirs, denyWrite, ...(denyRead.length > 0 ? { denyRead } : {}), ...(allowRead.length > 0 ? { allowRead } : {}) };
}

/** 利用者が明示的にオフを選んだときは、Claude Code の設定も無効にする。省略時は既存の動作を保つ */
export function claudeSandboxOption(sandbox: SandboxPlan | null | undefined, disabled: boolean | undefined): Options["sandbox"] {
  return disabled ? { enabled: false } : sandbox ? claudeSandbox(sandbox) : undefined;
}
