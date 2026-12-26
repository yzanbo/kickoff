import "./NoteAudioBar.css";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { baseName } from "@shared/foundation/path";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { usePauseWhenHidden } from "./usePauseWhenHidden";

/** 鳴らす所（seq は押すたびに増やす。同じ時刻をもう一度押しても頭出しし直すため） */
export interface NoteAudioPlay {
  audio: string;
  ms: number;
  seq: number;
}

/**
 * ノートの上の再生のバー（時刻のリンク・声の見本から鳴らす）。押した時刻から鳴らし、鳴っている所を onTime で知らせる（ノートの行の印と送り）。
 * 鳴らし終えたら onEnded（続きの音声へ続ける）。読めない音声（まだまとめていない・消した）は、バーの中に理由を出す
 */
export function NoteAudioBar({ play, url, onTime, onEnded, onClose }: { play: NoteAudioPlay; url: string; onTime: (ms: number) => void; onEnded: () => void; onClose: () => void }) {
  const media = useRef<HTMLAudioElement>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  usePauseWhenHidden(media);
  // 押すたびに頭出しして鳴らす（ファイルが替われば src が替わり、読み終えてから頭出しする）
  useEffect(() => {
    const el = media.current;
    if (!el) return;
    const seek = () => {
      el.currentTime = play.ms / 1000;
      void el.play().catch(() => {});
    };
    if (el.readyState >= 1) seek();
    else el.addEventListener("loadedmetadata", seek, { once: true });
    return () => el.removeEventListener("loadedmetadata", seek);
  }, [play.seq, play.ms, url]);
  return (
    <div className="note-audio-bar" role="region" aria-label="音声の再生">
      <span className="note-audio-name muted small">{baseName(play.audio)}</span>
      <audio ref={media} src={url} controls preload="metadata" onTimeUpdate={(e) => onTime(e.currentTarget.currentTime * 1000)} onEnded={onEnded} onError={() => setFailedUrl(url)} />
      {failedUrl === url && <span className="note-audio-error small">音声を読み込めません（会議の録音の音声は、止めたあとにまとめ終えると鳴らせます）</span>}
      <IconButton icon={X} iconSize={14} label="再生のバーを閉じる" onClick={onClose} />
    </div>
  );
}
