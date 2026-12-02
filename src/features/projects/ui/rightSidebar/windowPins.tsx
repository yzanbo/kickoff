import { WindowPinButton } from "@/features/panel/ui";
import { storage } from "@/features/projects/ui/storage";

/** 右サイドバーの別ウィンドウの固定（popoutKinds の side の BarTools） */
export const SideWindowPin = () => <WindowPinButton setting={storage.settings.sideWindowOnTop} />;

/** 画面だけの別ウィンドウの固定（画面ごとに覚える。ファイルは固定、DB は固定しない、のように。popoutKinds の view の BarTools） */
export const ViewWindowPin = ({ route }: { route: { view: string } }) => <WindowPinButton setting={storage.settings.viewWindowOnTop(route.view)} />;
