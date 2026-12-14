// 開いたノートのリンクの行き先の説明と開き方（Markdown のノートのリンクのポップオーバー・⌘ ＋クリックと、HTML のノートのページのリンク）と、画像の読み先
import { useCallback } from "react";
import { noteExtensionOf } from "@shared/notes/kinds";
import { alert } from "@/foundation/ui/kit/ask";
import { useLinkOpener } from "@/foundation/ui/external/LinkOpenerProvider";
import { openExternal } from "@/foundation/ui/external/native";
import { useNoteList } from "@/features/notes/ui/store";
import type { NoteLinkOpener } from "./linkPopover";
import { noteLinkTarget } from "./noteLinkTarget";
import { noteFileUrl } from "@/features/notes/ui/notePaths";
import type { NoteArea } from "@shared/notes/areas";
import type { NoteEntry } from "@shared/notes/types";
import { useNoteTasks } from "@/features/notes/ui/noteTasks";
import { existingCandidate } from "@/features/notes/ui/noteRelocateModel";
import { audioMomentOf, type AudioMoment } from "./noteAudioModel";

const MISSING = "リンク先が見つかりません";

export function useNoteLinkOpener({
  projectId,
  area,
  path,
  dir,
  onOpenNote,
  onPlay,
}: {
  projectId: number;
  area: NoteArea;
  path: string;
  dir: string;
  onOpenNote: (path: string) => void;
  /** 音声の時刻のリンクを押した（再生のバーで鳴らす） */
  onPlay: (at: AudioMoment) => void;
}) {
  // リンク先は同じ置き場の中（AI に見せないノートのリンクは AI に見せないノートのフォルダの中）
  const list = useNoteList(projectId, true, area);
  const entries = list.data?.entries;
  // 見つからないリンク先は、番号付きのフォルダを同じ番号のタスクのいまのフォルダで探し直す（AI に見せないノートでは探さない）
  const tasks = useNoteTasks(projectId, area, entries);
  const link = useLinkOpener();
  /** リンク先の一覧の行（なければ探し直した行。to は開く場所） */
  const resolve = (to: string): { to: string; entry: NoteEntry } | null => {
    const entry = entries?.find((e) => e.path === to) ?? existingCandidate(tasks.relocate(to), entries, false);
    return entry ? { to: entry.path, entry } : null;
  };
  /** ノートのフォルダの中を開く（ノートはそのノート・フォルダとノートでないファイルは Finder で表示） */
  const openInNotes = (given: string) => {
    const found = given === "" ? null : resolve(given);
    const to = found?.to ?? given;
    if (!found && given !== "") void alert(MISSING, `ノートのフォルダに「${given}」がありません。`);
    else if (found && !found.entry.dir && noteExtensionOf(to)) {
      if (to !== path) onOpenNote(to);
    } else void openExternal({ kind: "reveal", path: to ? `${dir}/${to}` : dir });
  };
  const opener: NoteLinkOpener = {
    describe(href) {
      const target = noteLinkTarget(href, path);
      if (target.kind === "web") return { label: target.url, problem: null };
      if (target.kind === "heading") return { label: `見出し「${target.id}」へ`, problem: null };
      if (target.kind === "none") return { label: href, problem: target.reason };
      const found = target.path === "" ? { to: "", entry: { dir: true } } : resolve(target.path);
      if (!found) return { label: target.path, problem: `${MISSING}（${target.path}）` };
      return { label: found.entry.dir || target.kind === "file" ? `${found.to || "ノートのフォルダ"}（Finder で表示）` : found.to, problem: null };
    },
    open(href, text, invert) {
      const target = noteLinkTarget(href, path);
      // ポップオーバーの「開く」を ⌘ を押しながら押したときだけ反対側（ノートの ⌘ ＋クリックは invert: false で来る。linkPopover の metaClick）
      if (target.kind === "web") link.open({ metaKey: invert, ctrlKey: false }, target.url, "text", text);
      else if (target.kind === "note" || target.kind === "file") openInNotes(target.path);
      else if (target.kind === "none") void alert("このリンクは開けません", target.reason);
    },
    plays: (href) => audioMomentOf(href, path) !== null,
    play(href) {
      const at = audioMomentOf(href, path);
      if (at) onPlay(at);
    },
    menu(href, text, e) {
      // 外のサイトだけリンクのメニュー（ノートのフォルダの中・見出しはノートの右クリックのメニューのまま）
      const target = noteLinkTarget(href, path);
      if (target.kind !== "web") return false;
      link.menu(e, target.url, "text", text);
      return true;
    },
  };
  /**
   * 画像の src を画面で読める URL に（ノートのフォルダの中だけ。コアのファイルのルート。HTML のノートのページと同じ）。
   * ノートが替わったときだけ作り直す（画像の描き方の値がこれに頼るので、毎回替わると中の画像の部品がすべて描き直る）
   */
  const imageUrl = useCallback(
    (src: string) => {
      const target = noteLinkTarget(src, path);
      if (target.kind !== "note" && target.kind !== "file") return null;
      return noteFileUrl(location.origin, projectId, area, "file", target.path);
    },
    [projectId, area, path],
  );
  return { opener, openInNotes, imageUrl };
}
