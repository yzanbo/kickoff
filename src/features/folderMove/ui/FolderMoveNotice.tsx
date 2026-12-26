import "./FolderMoveNotice.css";
import type { FolderMoveUnit } from "@shared/folderMove/types";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { confirm } from "@/foundation/ui/kit/ask";
import { TopNotice } from "@/foundation/ui/kit/TopNotice";
import { folderMoveApi, useFolderMoveStatus } from "./api";
import { rerunCore } from "./native";
import { absentConfirmOf, noticeTextOf } from "./noticeModel";

/** 前の名前のフォルダの引っ越しの知らせ（済んだことは閉じるまで残し、済んでいないことは起動のたびに出す） */
export function FolderMoveNotice() {
  const status = useFolderMoveStatus().data;
  const { busy, result, run } = useAction();
  const text = status ? noticeTextOf(status) : null;
  if (text === null) return null;
  const settle = async (unit: FolderMoveUnit) => {
    if ((await confirm(absentConfirmOf(unit))) === null) return;
    await run("absent", async () => {
      await folderMoveApi("POST /api/folder-move/absent", { body: { project_id: unit.project_ids[0] } });
      await rerunCore();
    });
  };
  const detail = text.lines.map(({ text: line, absent }) => (
    <div key={line} className="folder-move-line">
      {line}
      {absent && (
        <button type="button" className="btn" disabled={busy !== null} onClick={() => void settle(absent)}>
          フォルダがないまま済ませる
        </button>
      )}
    </div>
  ));
  return (
    <TopNotice title={text.title} detail={detail} error={result?.kind === "error" ? result.text : null}>
      {text.retry && (
        <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void run("retry", rerunCore)}>
          もう一度
        </button>
      )}
      <button type="button" className="btn" disabled={busy !== null} onClick={() => void run("dismiss", () => folderMoveApi("POST /api/folder-move/dismiss"))}>
        閉じる
      </button>
    </TopNotice>
  );
}
