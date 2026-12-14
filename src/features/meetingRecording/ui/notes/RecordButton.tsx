// ノートの欄の見出しの「会議の録音を始める」（notes の登録先 noteAddons の SectionTool）: 押すと録る音を選ぶメニューを開き、選んだらこの欄に録り始める。
// 録音中は、どの欄でも「会議の録音を止める」になる（録音は同時に 1 つ）。使えない起動（コアだけ・14.2 より古い Mac）では出さない
import "./RecordButton.css";
import { Disc, Square } from "lucide-react";
import { useState, type MouseEvent } from "react";
import { SORTFORMER_LICENSE } from "@shared/meetingRecording/licenses";
import type { MeetingRecordingApp } from "@shared/meetingRecording/types";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { useAppSettings } from "@/foundation/ui/settings/appSettings";
import type { NoteSectionToolProps } from "@/features/notes/ui";
import { isCommonProjectId } from "@/features/projects/ui";
import { meetingRecordingApi } from "../api";
import { openLicenses } from "../LicensesDialog";
import { explainUnready, startRecording, stopRecording } from "../recordingActions";
import { placeOfSection } from "../statusModel";
import { useMeetingRecordingStatus } from "../store";
import { initialSourceKey, sourceOptions } from "./sourceModel";

export function RecordButton({ projectId, area, title }: NoteSectionToolProps) {
  const status = useMeetingRecordingStatus().data;
  const last = useAppSettings().data?.meeting_recording_last_source ?? null;
  const menu = useContextMenu({ align: "end" });
  /** 動いているアプリ（開くたびに録音のコマンドに聞く。届くまでは null で、Mac の音すべて・なしだけを出す） */
  const [apps, setApps] = useState<readonly MeetingRecordingApp[] | null>(null);
  if (!status?.available) return null;
  if (status.current) return <IconButton icon={Square} iconSize={14} label={`会議の録音を止める（${title}）`} className="meeting-recording-stop" onClick={stopRecording} />;
  const onOpen = (e: MouseEvent<HTMLElement>) => {
    if (!status.ready) return void explainUnready(status.reason ?? "準備ができていません");
    if (!menu.isOpen) {
      setApps(null);
      meetingRecordingApi("GET /api/meeting-recording/apps").then((r) => setApps(r.apps), () => setApps([]));
    }
    menu.toggle(e);
  };
  const options = sourceOptions(apps ?? [], last);
  const chosen = initialSourceKey(options, last);
  const start = (source: (typeof options)[number]["source"]) =>
    void startRecording(placeOfSection(projectId, area, isCommonProjectId(projectId)), source, { projectId, area });
  return (
    <>
      <IconButton icon={Disc} iconSize={14} label={`会議の録音を始める（${title}）`} className="meeting-recording-start" aria-haspopup="menu" aria-expanded={menu.isOpen} onClick={onOpen} />
      {menu.menu && (
        <PopupMenu at={menu.menu.at} label="録る音" className="meeting-recording-sources" onClose={menu.close} ignore=".meeting-recording-start">
          <div className="menu-label">マイクと一緒に録る音</div>
          {options.map((o) => (
            <MenuItem key={o.key} checked={o.key === chosen} radio onSelect={() => start(o.source)}>
              {o.label}
            </MenuItem>
          ))}
          {apps === null && <div className="menu-label">動いているアプリを調べています…</div>}
          {/* 停止のあとに話者分離のモデルを落とすので、落とす前の案内としてライセンスの表示をここに出す */}
          <div className="meeting-recording-sources-note">
            停止のあと、初めて話者を分けるときに話者分離のモデル（{SORTFORMER_LICENSE.name}・約 235MB）をダウンロードします。{SORTFORMER_LICENSE.notice}
          </div>
          <MenuItem onSelect={openLicenses}>ライセンスの一覧</MenuItem>
        </PopupMenu>
      )}
    </>
  );
}
