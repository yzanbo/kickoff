// Monaco エディタ上の秘密の値を装飾で伏せ字（●●●）にする。
// 👁 で全表示、クリック・矢印キーでカーソルが入った値だけ一時表示、⌘F の検索移動では見せない
import { useCallback, useEffect, useRef } from "react";
import { findSecretSpans, SECRET_MASK } from "@shared/aiConfig/secrets";
import type { AiConfigFormat } from "@shared/aiConfig/types";
import type { MonacoEditorInstance, MonacoTextModel } from "@/features/files/ui";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { hiddenSpansForCursor } from "./secretMaskModel";

/** 検索バー（MonacoFindBar）の中にフォーカスがあるか（⌘F でカーソルが動いたときの判定） */
function isFocusInFindBar(): boolean {
  const el = document.activeElement;
  if (!(el instanceof Element)) return false;
  return Boolean(el.closest(".monaco-find-bar, .find-widget"));
}

export function useSecretDecorations(args: { format: AiConfigFormat; maskSecrets: boolean; revealed: boolean }) {
  const stateRef = useLatest(args);
  const paintRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    paintRef.current?.();
  }, [args.format, args.maskSecrets, args.revealed]);

  return useCallback(
    (editor: MonacoEditorInstance, model: MonacoTextModel) => {
      const decorations = editor.createDecorationsCollection();
      let fromFind = false;

      const paint = () => {
        const { format, maskSecrets, revealed } = stateRef.current;
        if (!maskSecrets) {
          decorations.clear();
          return;
        }
        const text = model.getValue();
        const spans = findSecretSpans(text, format);
        const pos = editor.getPosition();
        const cursorOffset = pos ? model.getOffsetAt(pos) : null;
        const hidden = hiddenSpansForCursor(spans, cursorOffset, revealed, fromFind);
        decorations.set(
          hidden.map((s) => {
            const start = model.getPositionAt(s.start);
            const end = model.getPositionAt(s.end);
            return {
              range: {
                startLineNumber: start.lineNumber,
                startColumn: start.column,
                endLineNumber: end.lineNumber,
                endColumn: end.column,
              },
              options: {
                inlineClassName: "aiconfig-secret-hidden",
                before: {
                  content: SECRET_MASK,
                  inlineClassName: "aiconfig-secret-mask",
                },
              },
            };
          }),
        );
      };

      paintRef.current = paint;
      paint();

      const cursorSub = editor.onDidChangeCursorPosition((e) => {
        // source === "api" か検索バーにフォーカスがあるときは検索による移動とみなし、伏せたままにする
        fromFind = isFocusInFindBar() || e.source === "api";
        paint();
      });
      const contentSub = model.onDidChangeContent(() => {
        fromFind = false;
        paint();
      });
      const mouseSub = editor.onMouseDown(() => {
        fromFind = false;
      });
      const keySub = editor.onKeyDown(() => {
        fromFind = false;
      });

      return () => {
        paintRef.current = null;
        cursorSub.dispose();
        contentSub.dispose();
        mouseSub.dispose();
        keySub.dispose();
        decorations.clear();
      };
    },
    [stateRef],
  );
}
