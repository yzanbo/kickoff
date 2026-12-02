import { Pin } from "lucide-react";
import { useEffect } from "react";
import { setPopoutOnTop } from "@/foundation/ui/lib/desktopApp";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import type { Setting } from "@/foundation/ui/storage";
import { storage } from "@/features/projects/ui/storage";

/**
 * 右サイドバー・画面だけの別ウィンドウの上の帯の「最前面に固定」（popoutKinds の BarTools）。押すたびに切り替え、覚えた値（setting。ウィンドウの種類・画面ごと）は開き直したときにも当てる。
 * アイコンは固定のいつもの Pin のまま、固定している間は押した見た目（active）で分ける
 * （固定はウィンドウごとなので、このウィンドウが描かれたとき・値が変わったときにメインプロセスへ頼む）
 */
export function WindowPinButton({ setting }: { setting: Setting<boolean> }) {
  const [onTop, setOnTop] = useSetting(setting);
  useEffect(() => setPopoutOnTop(onTop), [onTop]);
  return (
    <IconButton
      icon={Pin}
      iconSize={13}
      size="sm"
      label={onTop ? "最前面の固定を外す" : "最前面に固定"}
      title={onTop ? "最前面の固定を外す（ほかのアプリの後ろにも回るようにする）" : "最前面に固定（ほかのアプリを使っている間も、このウィンドウを前に出しておく）"}
      aria-pressed={onTop}
      active={onTop}
      onClick={() => setOnTop(!onTop)}
    />
  );
}

/** 右サイドバーの別ウィンドウの固定（popoutKinds の side の BarTools） */
export const SideWindowPin = () => <WindowPinButton setting={storage.settings.sideWindowOnTop} />;

/** 画面だけの別ウィンドウの固定（画面ごとに覚える。ファイルは固定、DB は固定しない、のように。popoutKinds の view の BarTools） */
export const ViewWindowPin = ({ route }: { route: { view: string } }) => <WindowPinButton setting={storage.settings.viewWindowOnTop(route.view)} />;
