import type { AppliedTheme } from "@/foundation/ui/theme/appliedTheme";

/** Mermaid の描画キャッシュと React state で共通に使うキー */
export function mermaidRenderKey(code: string, theme: AppliedTheme): string {
  return `${theme}\n${code}`;
}

/**
 * このレンダーの状態で Mermaid の描画 effect を走らせるか。
 * 判定はレンダー時点の値（cached・resultKey）だけで行い、effect 実行時に外部キャッシュを覗いて打ち切らない。
 * 描画途中で裏タブ（Activity hidden）へ移り、裏でキャッシュへ格納されたあとに表へ戻ると、
 * React は再レンダーせずに未反映レンダーのクロージャのまま effect だけを再実行するため、
 * shouldRenderMermaid が true のまま保たれてキャッシュから結果を state へ反映できる。
 * 一方 React Compiler は cachedMermaid を (code, theme) でメモ化するため結果反映後も cached は undefined のままになりうるが、
 * resultKey === key を弾くことで、成功・失敗済みの図がタブ復帰時に再描画や onError 二重発火を起こすのを防ぐ
 */
export function shouldRenderMermaid({
  near,
  cached,
  resultKey,
  key,
}: {
  near: boolean;
  cached: string | undefined;
  resultKey: string | undefined;
  key: string;
}): boolean {
  return near && cached === undefined && resultKey !== key;
}
