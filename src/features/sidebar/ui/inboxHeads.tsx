import "./sidebarHeads.css";
import { STATE_LOOKS } from "@shared/chat/stateLooks";
import type { HeadTable } from "@/features/chatList/ui";
import { ProjectMarkedName } from "@/features/projects/ui";
import { FOLD_SECTION } from "./foldLooks";

/** 要対応の見出しの表（状態順 = 状態の色の点・名前 / プロジェクト別 = プロジェクトの印・名前） */
export const INBOX_HEADS: HeadTable = {
  status: (bucket) => ({
    head: {
      look: FOLD_SECTION,
      label: (
        <>
          <span className="status-group-dot" data-state={bucket.state && STATE_LOOKS[bucket.state].tone} aria-hidden />
          <span className="status-group-label">{bucket.label}</span>
        </>
      ),
      count: bucket.chats.length,
    },
  }),
  project: (bucket) => ({
    head: {
      look: FOLD_SECTION,
      label: (
        <>
          {bucket.project ? <ProjectMarkedName project={bucket.project} label={bucket.label} nameClassName="status-group-label" /> : <span className="status-group-label">{bucket.label}</span>}
        </>
      ),
      count: bucket.chats.length,
    },
  }),
};
