// 録音のノートの上の行の、いまの様子の行: 録音中（赤）・分析中と起こし直し中（青）・分けられた（緑）・分けられなかった（黄）・見終えたあと（小さな表示）
import { Check, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Notice } from "@/foundation/ui/kit/Notice";
import { openLicenses } from "@/features/meetingRecording/ui/LicensesDialog";
import { BannerButtons, type RunBannerAction } from "./BannerButtons";
import type { AnalyzingStage, BannerMainModel } from "./bannerModel";

const TONES: Record<BannerMainModel["kind"], "recording" | "busy" | "ready" | "warn" | "settled"> = {
  recording: "recording",
  analyzing: "busy",
  retranscribing: "busy",
  ready: "ready",
  no_speakers: "warn",
  failed: "warn",
  settled: "settled",
};

/** 時計は 1 秒ごとに変わるので、読み上げの知らせ（role="status"）の外に置く */
const Clock = ({ children }: { children: string }) => (
  <span className="meeting-recording-banner-clock" role="timer">
    {children}
  </span>
);

const Sub = ({ children }: { children: ReactNode }) => <div className="meeting-recording-banner-sub">{children}</div>;

/** 保存 → 分析 → 終わり のどこにいるか */
function Stages({ stage, last }: { stage: AnalyzingStage; last: string }) {
  const names = ["録音を保存", "話者を分析", last];
  const at = stage === "saving" ? 0 : 1;
  return (
    <ol className="meeting-recording-banner-stages">
      {names.map((name, i) => (
        <li key={i} data-step={i < at ? "done" : i === at ? "now" : "todo"} aria-current={i === at ? "step" : undefined}>
          {name}
        </li>
      ))}
    </ol>
  );
}

function Mark({ kind }: { kind: BannerMainModel["kind"] }) {
  const tone = TONES[kind];
  if (tone === "settled") return null;
  return (
    <span className="meeting-recording-banner-mark" aria-hidden>
      {tone === "recording" ? <span className="meeting-recording-live-dot" /> : tone === "busy" ? <span className="spinner" /> : tone === "ready" ? <Check size={15} /> : <TriangleAlert size={15} />}
    </span>
  );
}

function titleOf(main: BannerMainModel): string {
  switch (main.kind) {
    case "recording":
      return "録音中";
    case "analyzing":
      return main.stage === "saving" ? "録音を保存しています" : "話者を分析中";
    case "retranscribing":
      return "文字を起こし直しています";
    default:
      return main.title;
  }
}

function Detail({ main }: { main: BannerMainModel }) {
  switch (main.kind) {
    case "recording":
      return (
        <>
          <Sub>話した内容が、下に自動で増えます</Sub>
          {main.lines.map((l) => (
            <Sub key={l.id}>{l.text}</Sub>
          ))}
        </>
      );
    case "analyzing":
      return (
        <>
          <Stages stage={main.stage} last={main.last} />
          {main.sub && <Sub>{main.sub}</Sub>}
          {main.licenses && (
            <Sub>
              初めてのときは、話者分離のモデルをダウンロードします{" "}
              <button type="button" className="link-button" onClick={openLicenses}>
                ライセンス
              </button>
            </Sub>
          )}
        </>
      );
    case "retranscribing":
      return main.sub && <Sub>{main.sub}</Sub>;
    case "ready":
      return <Sub>{main.sub}</Sub>;
    case "no_speakers":
      return (
        <>
          <Sub>{main.sub}</Sub>
          {main.reason && <Sub>理由: {main.reason}</Sub>}
        </>
      );
    case "failed":
    case "settled":
      return null;
  }
}

export function BannerMain({ main, run }: { main: BannerMainModel; run: RunBannerAction }) {
  const clock = main.kind === "recording" || main.kind === "analyzing" ? main.clock : null;
  const stopped = "stopped" in main ? main.stopped : null;
  return (
    <Notice look="full" className="meeting-recording-banner" data-tone={TONES[main.kind]}>
      <div className="meeting-recording-banner-lead">
        <Mark kind={main.kind} />
        <div className="meeting-recording-banner-body">
          <div className="meeting-recording-banner-head">
            <span className="meeting-recording-banner-title" role="status">
              {titleOf(main)}
            </span>
            {clock && <Clock>{clock}</Clock>}
            {stopped && <span className="meeting-recording-banner-sub">（{stopped}）</span>}
          </div>
          <Detail main={main} />
        </div>
      </div>
      <BannerButtons actions={main.actions} run={run} />
    </Notice>
  );
}
