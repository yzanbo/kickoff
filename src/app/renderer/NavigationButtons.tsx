import "./NavigationButtons.css";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import type { useNavigationHistory } from "@/foundation/ui/navigation/useNavigationHistory";

/** パネルの中には置かず、サイドバーを閉じても最大表示しても同じ位置に残す */
export function NavigationButtons({ navigation }: { navigation: ReturnType<typeof useNavigationHistory> }) {
  return (
    <div className="navigation-buttons" role="group" aria-label="画面の移動">
      <IconButton icon={ArrowLeft} iconSize={16} label="前の画面に戻る" command="navigation.back" disabled={!navigation.canGoBack} onClick={navigation.goBack} />
      <IconButton icon={ArrowRight} iconSize={16} label="次の画面に進む" command="navigation.forward" disabled={!navigation.canGoForward} onClick={navigation.goForward} />
    </div>
  );
}
