import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { useMemo } from "react";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { BucketColorItem, isHuedGrouping, type ChatGrouping, useBucketHueOf } from "@/features/chatList/ui";
import { PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { menuGroups } from "@/foundation/ui/kit/menuParts";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { storage } from "./storage";

/** まとまりの見出しに付ける色（色相が null なら何も付けない）。`.bucket-hued` が `--hue` から見出しのアイコンと名前の色を決める（sidebarHeads.css） */
export const huedHeadProps = (hue: number | null): { className?: string; style?: CSSProperties } =>
  hue === null ? {} : { className: "bucket-hued", style: { "--hue": hue } as CSSProperties };

/**
 * サイドバーの 1 つのプロジェクトのまとまりの色（storage.settings.bucketColors。初めは付ける）。色はタブの列のまとまりと同じ（bucketHues.ts）。
 * - hueOf: 見出しの色（色を付けない・まとめないなら null）
 * - onContextMenu: 自分で作ったグループ以外の見出し（No Chat Group・固定・アーカイブ済み・作業場所・状態。入れ子の内側も）の右クリックのメニューを開く。
 *   items は上から区切り線で分けて置く項目の組（作業場所・No Chat Group の「新しいチャット」・タスクの「タスクを開く」・「◯ 件を既読にする」）で、色の付くまとめ方（グループ別・作業場所別）のときは、いちばん下に「まとまりを色付きで表示」。
 *   自分で作ったグループの見出しは、グループのメニューの下に同じ項目を足す menuItem
 */
export function useSidebarBucketColors(grouping: ChatGrouping, projectId: number) {
  const [on] = useSetting(storage.settings.bucketColors);
  const ids = useMemo(() => [projectId], [projectId]);
  const hueOf = useBucketHueOf(grouping, ids, on);
  const menu = useContextMenu<readonly ReactNode[]>();
  const grouped = isHuedGrouping(grouping);
  return {
    hueOf,
    onContextMenu: (e: MouseEvent, items: readonly ReactNode[]) => {
      e.stopPropagation();
      menu.open(e, items);
    },
    menuItem: grouped ? <BucketColorItem setting={storage.settings.bucketColors} /> : undefined,
    menuElement: menu.menu && (
      <PopupMenu at={menu.menu.at} label="まとまりの操作" onClose={menu.close}>
        {menuGroups([...menu.menu.value.map((item) => [item]), [grouped && <BucketColorItem key="color" setting={storage.settings.bucketColors} />]])}
      </PopupMenu>
    ),
  };
}
