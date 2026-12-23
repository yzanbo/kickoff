// 録音のノートの上の行のボタンの並び（いまの様子の行と黄色の行で同じ）
import type { BannerAction, BannerActionKind } from "./bannerModel";

export type RunBannerAction = (kind: BannerActionKind) => void;

/** 目立たせるボタンの型（録音を止めるだけは赤） */
const lookOf = ({ kind, strong }: BannerAction) => (!strong ? "btn" : kind === "stop" ? "btn btn-danger" : "btn btn-primary");

export function BannerButtons({ actions, run }: { actions: BannerAction[]; run: RunBannerAction }) {
  if (actions.length === 0) return null;
  return (
    <div className="meeting-recording-banner-buttons">
      {actions.map((a) => (
        <button key={a.kind} type="button" className={lookOf(a)} data-size="sm" onClick={() => run(a.kind)}>
          {a.label}
        </button>
      ))}
    </div>
  );
}
