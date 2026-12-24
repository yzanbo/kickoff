import "./PrNoticeDialog.css";
import { ExternalLink, GitMerge, GitPullRequestClosed } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { CHAT_CLEANUP_ACTION_LABELS, effectiveChatCleanup, type ChatCleanupAction } from "@shared/chat/chatCleanup";
import type { WorktreePrNotice } from "@shared/git/types";
import { chatsApi, useChatsWithChildren, usePinnedCount } from "@/features/chat/ui";
import { useQuery } from "@/foundation/ui/query";
import { useModalDialog } from "@/foundation/ui/hooks/useModalDialog";
import { alert, reportFailure } from "@/foundation/ui/kit/ask";
import { DialogActions } from "@/foundation/ui/kit/DialogActions";
import { CheckField } from "@/foundation/ui/kit/Field";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { closeTerminalsCheck, downVolumesCheck, dropConnectionsCheck, removalNeedsForce } from "@shared/worktrees/removal";
import { removeWorktreeInBackground, useWorktreeEnv, worktreesApi } from "@/features/worktrees/ui";
import {
  PR_CHAT_ACTION_ORDER,
  PR_WORKTREE_ACTIONS,
  PR_WORKTREE_ACTION_LABELS,
  defaultWorktreeAction,
  isPrNoticeChat,
  prNoticeBlocked,
  prNoticeBranchHeld,
  prNoticeDoesNothing,
  prNoticeTitle,
  prNoticeWarnings,
  rootChatIds,
  type PrWorktreeAction,
} from "@shared/worktrees/prNotice";
import { tryEach } from "./prNoticePlan";
import { useLinkOpener } from "@/foundation/ui/external/LinkOpenerProvider";
import { projectsApi, useProjects } from "@/features/projects/ui";

/**
 * 確認「PR #12 がマージされました」: ワークツリー（ブランチも消す / ワークツリーだけ消す / 残す）と、
 * そのワークツリーのチャット（子チャットも。アーカイブ / 削除 / そのまま）の扱いを 1 つで選ぶ。
 * 作業中のチャット・コミットしていない変更・プッシュしていないコミット・このブランチにしかないコミットは、確認の中で知らせる
 * （作業中のチャットがあれば、消す・アーカイブはできない）。マージされたときは、片付けたあと本体を最新にする（プル。コアの後片付けで）。
 * 決めたらすぐ閉じ、消している間・後片付けはトースト、消せなかった・後片付けの失敗はダイアログで出す（知らせは残るので、消せなければ印から開き直せる）。
 * 「次回から表示しない」は、このプロジェクトの PR の見張り（pr_watch）を切る（片付けを手で行う人向け。設定の「GitHub」で戻せる）
 */
export function PrNoticeDialog({ notice, gone, onClose }: { notice: WorktreePrNotice; gone: boolean; onClose: () => void }) {
  const { ref: dialogRef, ...dialog } = useModalDialog({ closeOnBackdrop: false, focusSelf: true });
  const projectId = notice.project_id;
  const { projectName } = useProjects();
  const link = useLinkOpener();
  const chats = useChatsWithChildren().filter((c) => isPrNoticeChat(c, notice));
  const pinned = usePinnedCount(chats);
  const running = chats.filter((c) => c.status === "running").length;
  const info = useQuery(["PrNoticeDialog.info", projectId, notice.worktree], () => worktreesApi.worktreeRemovalInfo(projectId, notice.worktree).catch(() => undefined), { keepPrevious: true });
  const [worktreeAction, setWorktreeAction] = useState<PrWorktreeAction>(defaultWorktreeAction(notice));
  const [chatAction, setChatAction] = useState<ChatCleanupAction>("archive");
  // Kickoff が組の名前を割り当てたワークツリーなら、コンテナとデータも消すか（初めは消す）
  const volumes = downVolumesCheck(useWorktreeEnv(projectId, notice.worktree));
  const [downVolumes, setDownVolumes] = useState(true);
  // このワークツリーの DB から作った DB クライアントの接続も消すか（初めは消す）
  const connections = dropConnectionsCheck(info.data?.db_connections ?? []);
  const [dropConnections, setDropConnections] = useState(true);
  // そのワークツリーの中で開いている内蔵ターミナルも閉じるか（初めは閉じる。残すとフォルダごとゴミ箱へ移ったあとも中のサーバーが動き続ける）
  const terminals = closeTerminalsCheck(info.data?.terminals ?? []);
  const [closeTerminals, setCloseTerminals] = useState(true);
  // 閉じたら、このプロジェクトの PR の見張りを切るか（どのボタンで閉じても効かせる。片付けるときは、片付けを頼んだあとに切る）
  const [stopWatching, setStopWatching] = useState(false);
  // ワークツリーを消すと決めて閉じた（閉じても「確認を閉じた」と覚えない。消せなかったときに、ほかのウィンドウ・次の起動でも知らせを出し直せるように。
  // 消せれば知らせは消える。「このままにする」・チャットだけの扱いは閉じたと覚える）
  const submitted = useRef(false);
  const effectiveChatAction = effectiveChatCleanup(chats.length, chatAction);
  const warnings = prNoticeWarnings(info.data, running, pinned, worktreeAction, effectiveChatAction);
  const nothing = prNoticeDoesNothing(worktreeAction, effectiveChatAction);
  const blocked = prNoticeBlocked(running, worktreeAction, effectiveChatAction) || prNoticeBranchHeld(info.data, worktreeAction);
  const merged = notice.pr.state === "MERGED";
  const Icon = merged ? GitMerge : GitPullRequestClosed;

  // ほかのウィンドウなどで片付いて知らせが消えたら閉じる
  const closeDialog = useEffectEvent(() => dialog.close());
  useEffect(() => {
    if (gone) closeDialog();
  }, [gone]);

  const submit = async () => {
    // 片付けるとチャットの作業場所が本体に戻り、ここでの一覧から外れるので、先に覚えておく
    const ids = effectiveChatAction === "keep" ? [] : rootChatIds(chats);
    submitted.current = worktreeAction !== "keep";
    dialog.close();
    if (worktreeAction !== "keep") {
      // コミットしていない変更は、確認の中で知らせたうえで消すので force で消す。マージされたなら本体を最新にする（コアの後片付けで。できなければダイアログ）
      const removed = await removeWorktreeInBackground(projectId, notice.worktree, notice.branch, {
        seenBranch: notice.branch,
        force: info.data !== undefined && removalNeedsForce(info.data),
        deleteBranch: worktreeAction === "both",
        downVolumes: volumes !== null && downVolumes,
        dropDbConnections: connections !== null && dropConnections,
        closeTerminals: terminals === null || closeTerminals,
        pullMain: merged,
      });
      // 消せなければチャットもそのまま（知らせは残るので、印から開き直して選び直せる）
      if (!removed) return;
    }
    // チャットのアーカイブ・削除はローカルの操作で速いので、ワークツリーを消すときのすぐ済ませる手順に続けて行う。全部を試してから、失敗をまとめて知らせる（途中の失敗で残りを止めない）
    const failures = await tryEach(ids, (id) => (effectiveChatAction === "delete" ? chatsApi.deleteChat(id) : chatsApi.archiveChat(id)));
    if (failures.length > 0) void alert(`チャットを${CHAT_CLEANUP_ACTION_LABELS[effectiveChatAction]}できませんでした`, `${failures.length} 件: ${failures.join(" / ")}`);
  };

  return (
    <dialog
      ref={dialogRef}
      className="dialog floating app-dialog pr-notice-dialog"
      aria-label={prNoticeTitle(notice)}
      onClose={() => {
        // 見張りを切れば知らせごと消えるので、閉じた覚えは要らない
        if (stopWatching) void projectsApi.updateProject(projectId, { pr_watch: false }).catch(reportFailure("PR の見張りを切れませんでした"));
        // 片付けずに閉じたら、同じ PR では確認を出し直さない（印から開き直せる。片付けて知らせが消えていれば何もしない）
        else if (!submitted.current && !notice.dismissed && !gone) void worktreesApi.dismissWorktreePr(projectId, notice.pr.number).catch(() => undefined);
        onClose();
      }}
    >
      <form
        className="app-dialog-body"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h2 className="app-dialog-title pr-notice-title" data-pr-state={merged ? "merged" : "closed"}>
          <Icon size={16} aria-hidden /> {prNoticeTitle(notice)}
        </h2>
        <p className="app-dialog-message">
          {projectName(projectId)} のワークツリー「{notice.branch}」の PR です。
          {merged ? "ワークツリーを片付けて、本体を最新にできます。" : "マージされていないので、作業を失わないよう、初めはブランチを残します。"}
        </p>
        <button type="button" className="link-button pr-notice-link" onClick={(e) => link.open(e, notice.pr.url, "app")} title={notice.pr.url}>
          <span className="pr-notice-link-title">
            #{notice.pr.number} {notice.pr.title}
          </span>
          <ExternalLink size={12} aria-hidden />
        </button>
        <section className="pr-notice-section">
          <h3 className="pr-notice-label">ワークツリー</h3>
          <Segmented<PrWorktreeAction>
            className="pr-notice-choice"
            label="ワークツリーをどうするか"
            value={worktreeAction}
            options={PR_WORKTREE_ACTIONS.map((a) => ({ value: a, label: PR_WORKTREE_ACTION_LABELS[a] }))}
            onChange={setWorktreeAction}
          />
          <p className="muted small pr-notice-path" title={notice.worktree}>
            {notice.worktree}
          </p>
          {volumes && worktreeAction !== "keep" && <CheckField label={volumes.label} help={volumes.help(downVolumes)} checked={downVolumes} onChange={setDownVolumes} />}
          {connections && worktreeAction !== "keep" && (
            <CheckField label={connections.label} help={connections.help(dropConnections)} checked={dropConnections} onChange={setDropConnections} />
          )}
          {terminals && worktreeAction !== "keep" && (
            <CheckField label={terminals.label} help={terminals.help(closeTerminals)} checked={closeTerminals} onChange={setCloseTerminals} />
          )}
        </section>
        {chats.length > 0 && (
          <section className="pr-notice-section">
            <h3 className="pr-notice-label">このワークツリーのチャット {chats.length} 件（子チャットも）</h3>
            <Segmented<ChatCleanupAction>
              className="pr-notice-choice"
              label="このワークツリーのチャットをどうするか"
              value={chatAction}
              options={PR_CHAT_ACTION_ORDER.map((a) => ({ value: a, label: CHAT_CLEANUP_ACTION_LABELS[a] }))}
              onChange={setChatAction}
            />
            {worktreeAction !== "keep" && effectiveChatAction === "keep" && <p className="muted small">そのままにしたチャットは、続きを本体で進めます。</p>}
          </section>
        )}
        {warnings.length > 0 && (
          <ul className="pr-notice-warnings">
            {warnings.map((w) => (
              <li key={w} className="warn-text small">
                {w}
              </li>
            ))}
          </ul>
        )}
        <CheckField
          label="次回から表示しない"
          help={
            stopWatching
              ? `${projectName(projectId)} のワークツリーの PR を見張るのをやめます。マージ済みの印も出なくなり、ワークツリーの片付けと本体の更新は手で行います。プロジェクトの設定の「GitHub」で戻せます。`
              : undefined
          }
          checked={stopWatching}
          onChange={setStopWatching}
        />
        <DialogActions className="app-dialog-actions">
          <button type="button" className="btn" onClick={() => dialog.close()} title="何もせずに閉じます。印から、また開けます">
            あとで
          </button>
          <button type="submit" className="btn btn-primary" disabled={blocked || info.loading}>
            {nothing ? "このままにする" : "この内容で片付ける"}
          </button>
        </DialogActions>
      </form>
    </dialog>
  );
}
