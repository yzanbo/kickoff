import { useEffect, useState } from "react";
import { isUnder, remapPrefix } from "@shared/foundation/path";
import { popoutPath, type PopoutRoute } from "@/foundation/ui/navigation/popout";
import { onWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { useDeclareWindowPlace } from "@/foundation/ui/navigation/windowPlace";
import { SideScope } from "@/features/conversation/ui";
import { useOpenedHere } from "@/features/palette/ui";
import { noteRecent } from "./noteRecent";
import { SideNote } from "./SideNote";
import { areaField, readNoteArea } from "@shared/notes/areas";

type NoteRoute = Extract<PopoutRoute, { kind: "note" }>;

/** 別ウィンドウのノート（右の欄と同じく、開いたチャットを「メインのチャット」にする） */
export function NotePopoutPage({ route: opened }: { route: NoteRoute }) {
  // round: ほかのウィンドウで動かされて開き直した回数（SideNote は開いたパスを中で持つので、作り直して新しい場所を開く。自分で名前を変えたときは作り直さない）
  const [{ route, round }, setShown] = useState({ route: opened, round: 0 });
  // このウィンドウの ⌘K は、このノートのプロジェクトのものを探す（作業場所はツールパネルのもの）
  useDeclareWindowPlace({ projectId: route.projectId });
  // 名前を変えた・動かした（欄の間も）ら、ウィンドウの URL も新しい場所に（読み込み直しても同じノートを開く）
  const writeUrl = (next: NoteRoute) => history.replaceState(null, "", `#${popoutPath(next)}`);
  useEffect(
    () =>
      onWindowMessage("noteMoved", (m) =>
        setShown((now) => {
          if (now.route.projectId !== m.projectId || readNoteArea(now.route.area) !== m.area || !isUnder(now.route.path, m.from)) return now;
          // ふつうのノートへ動かしたら置き場を URL に書かない（省けば notes）
          const next = { ...now.route, projectId: m.toProjectId, area: areaField(m.toArea).area, path: remapPrefix(now.route.path, m.from, m.to) };
          writeUrl(next);
          return { route: next, round: now.round + 1 };
        }),
      ),
    [],
  );
  // 別ウィンドウは開いている間ずっと見えているので、⌘K の「いま見ているもの」にし、開いた・動いたら最近開いたものに覚える
  useOpenedHere(noteRecent(route.projectId, readNoteArea(route.area), route.path));
  return (
    <SideScope mainChatId={route.chatId ?? null}>
      <div className="popout-body">
        <SideNote
          key={round}
          projectId={route.projectId}
          area={readNoteArea(route.area)}
          path={route.path}
          chatId={route.chatId ?? null}
          onRenamed={(to) => {
            const next = { ...route, path: to };
            writeUrl(next);
            setShown((now) => ({ ...now, route: next }));
          }}
        />
      </div>
    </SideScope>
  );
}
