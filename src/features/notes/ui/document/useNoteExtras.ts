// 開いたノートに登録先（noteAddons。会議の録音）が足すものと、音声の時刻のリンクの再生: いま書かせない理由・後からの書き込みを開いている編集に当てる・
// 再生のバーで鳴らす所と、鳴っている発言の行の印
import { useState, type RefObject } from "react";
import type { NoteArea } from "@shared/notes/areas";
import { alert } from "@/foundation/ui/kit/ask";
import { noteAddonImpl, useNoteAddon, type NotePatch } from "@/features/notes/ui/noteAddons";
import type { NoteEditorHandle } from "./NoteEditor";
import type { NoteAudioPlay } from "./NoteAudioBar";
import { playingLineOf, type AudioMoment } from "./noteAudioModel";

interface Options {
  projectId: number;
  area: NoteArea;
  path: string;
  editor: RefObject<NoteEditorHandle | null>;
  /** 開いている文書（後からの書き込みを保存の元と書きかけに当てる・鳴っている行を探す） */
  doc: { rebase(edit: (text: string) => string, from: string | null, to: string): string | null; text(): string | null };
}

export function useNoteExtras({ projectId, area, path, editor, doc }: Options) {
  const note = { projectId, area, path };
  const [playing, setPlaying] = useState<NoteAudioPlay | null>(null);
  // 後からの書き込み: 保存の元と書きかけに当て、編集の部品の中身も ⌘Z の履歴に入れずに置き換える。当てたら、書きかけの元がその指紋になったことを知らせる
  const onPatch = (patch: NotePatch) => {
    const next = doc.rebase(patch.edit, patch.from, patch.to);
    if (next === null) return;
    editor.current?.replaceQuietly(next);
    noteAddonImpl().settled(note, patch.to);
  };
  const state = useNoteAddon(note, onPatch);
  /** 鳴らす（録音中など鳴らせないときは理由を出す） */
  const play = (at: AudioMoment) => {
    if (state.playBlock) return void alert("まだ鳴らせません", state.playBlock);
    setPlaying((p) => ({ ...at, seq: (p?.seq ?? 0) + 1 }));
  };
  /** 鳴っている所が進んだ: その発言の行に印を付けて送る */
  const onTime = (ms: number) => {
    const text = doc.text();
    if (!playing || text === null) return;
    editor.current?.markPlaying(playingLineOf(text, path, { audio: playing.audio, ms }), true);
  };
  const stop = () => {
    setPlaying(null);
    editor.current?.markPlaying(null, false);
  };
  return { lock: state.lock, playing, play, onTime, stop };
}
