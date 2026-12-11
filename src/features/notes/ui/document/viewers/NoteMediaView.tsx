import { useEffect, useRef } from "react";

/**
 * 動画・音声のファイル（<video>・<audio> の再生の操作。自動で再生しない）。コアは範囲（Range）で少しずつ渡すので、大きなファイルも丸ごと読まずにシークできる。
 * 初めは長さと最初の絵だけを読む（preload="metadata"）
 */
export default function NoteMediaView({ url, name, kind }: { url: string; name: string; kind: "video" | "audio" }) {
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  // 裏のタブにした・閉じたら止める（裏のタブは Activity で隠すだけで要素は残るので、止めないと音だけ鳴り続ける）
  useEffect(() => {
    const media = video.current ?? audio.current;
    return () => media?.pause();
  }, []);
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
