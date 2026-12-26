import { useRef } from "react";
import { usePauseWhenHidden } from "@/features/notes/ui/document/usePauseWhenHidden";

/**
 * 動画・音声のファイル（<video>・<audio> の再生の操作。自動で再生しない）。コアは範囲（Range）で少しずつ渡すので、大きなファイルも丸ごと読まずにシークできる。
 * 初めは長さと最初の絵だけを読む（preload="metadata"）
 */
export default function NoteMediaView({ url, name, kind }: { url: string; name: string; kind: "video" | "audio" }) {
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  usePauseWhenHidden(kind === "video" ? video : audio);
  return (
    <div className="note-media">
      {kind === "video" ? (
        <video ref={video} src={url} aria-label={name} controls playsInline preload="metadata" />
      ) : (
        <audio ref={audio} src={url} aria-label={name} controls preload="metadata" />
      )}
    </div>
  );
}
