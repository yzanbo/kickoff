// 話者分離のライセンスの一覧（設定の「会議の録音」の欄と、モデルを落とす前の案内の「ライセンスの一覧」から開くダイアログが描く）。
// 求められる表示（notice）は原文のまま出し、本文と出どころへのリンクを添える
import "./LicenseList.css";
import type { MeetingRecordingLicense } from "@shared/meetingRecording/licenses";
import { openLink } from "@/foundation/ui/external/linkOpen";

/** 一覧に添える説明（設定の欄の説明とダイアログの頭で同じ） */
export const LICENSE_LIST_HELP = "話者分離のコマンドに入れている部品と、初めて使うときにこの Mac にダウンロードするモデルです。";

const openUrl = (url: string) => void openLink({ url, origin: "app", projectId: undefined });

function LinkButton({ url, children }: { url: string; children: string }) {
  return (
    <button type="button" className="link-button accent" onClick={() => openUrl(url)}>
      {children}
    </button>
  );
}

export function LicenseList({ licenses }: { licenses: readonly MeetingRecordingLicense[] }) {
  return (
    <ul className="meeting-recording-licenses">
      {licenses.map((l) => (
        <li key={l.name}>
          <div>
            <strong>{l.name}</strong>（{l.use}）: {l.license}
          </div>
          {l.notice && <div className="small">{l.notice}</div>}
          <div className="meeting-recording-license-links">
            <LinkButton url={l.licenseUrl}>ライセンスの本文</LinkButton>
            <LinkButton url={l.sourceUrl}>出どころ</LinkButton>
          </div>
        </li>
      ))}
    </ul>
  );
}
