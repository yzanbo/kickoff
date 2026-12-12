import "./TagEditor.css";
import { Plus, Tag } from "lucide-react";
import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { collectTags, MAX_TAG_LENGTH, MAX_TAGS, normalizeTags, validateTagAdd } from "@shared/projects/tags";
import type { Project } from "@shared/projects/types";
import { projectsApi } from "@/features/projects/ui/api/projects";
import { cx } from "@/foundation/ui/lib/cx";
import { matchKeyOf, useCommandKeys } from "@/foundation/ui/commands";
import { errorMessage } from "@shared/foundation/errors";
import { useRovingList } from "@/foundation/ui/kit/list/useRovingList";
import { useProjects } from "@/features/projects/ui/stores/projects";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { Field } from "@/foundation/ui/kit/Field";
import { ProjectTags } from "@/features/projects/ui/ProjectTags";
import { projectsKeys } from "@/features/projects/ui/keys";
import { PROJECT_TAGS_ITEM_NAME } from "@shared/projects/settingsNames";

/** タグを区切る文字（読点・カンマ。全角のカンマも） */
const SEPARATORS = /[、,，]/;

/** 候補の 1 行（isNew: 入力中の文をそのまま新しいタグにする） */
interface Candidate {
  value: string;
  isNew: boolean;
}

/**
 * プロジェクトの編集の「基本情報」の「タグ」の欄。付いているタグをチップで並べ（× で外す）、入力欄で Enter・読点・カンマで足す。
 * 入力中・↓ で、ほかのプロジェクトで使っているタグを候補に出す（↑↓・Enter。Esc で閉じる）。足す・外すと、すぐ保存する。
 * キーは projectsKeys の足す・候補を出す・閉じると、候補を選ぶ・決める候補の一覧のキー（pickerKeys）。
 * 入力欄を先に置く（Field は label なので、名前を押したときに最初のチップの × が押されないように）
 */
export function TagEditor({ project }: { project: Project }) {
  const { projects } = useProjects();
  // 続けて足しても前の分を失わないよう、手元で持つ（保存した結果が届いたら追従する）
  const [tags, setTags] = useState(project.tags);
  useEffect(() => setTags(project.tags), [project.tags]);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();

  const save = (next: string[]) => {
    setError(undefined);
    setTags(next);
    projectsApi.updateProject(project.id, { tags: next }).catch((e: unknown) => {
      setError(errorMessage(e));
      setTags(project.tags);
    });
  };

  /** 文（読点・カンマで区切って複数も）をタグとして足す。上限を超えるなら足さずに知らせる（足せたら true） */
  const add = (raw: string): boolean => {
    const parts = raw.split(SEPARATORS);
    if (normalizeTags(parts).length === 0) return true;
    const added = validateTagAdd(tags, parts);
    if (!added.ok) {
      setError(added.reason === "too_long" ? `タグは ${MAX_TAG_LENGTH} 文字までです（「${added.tag.slice(0, 10)}…」）` : `タグは ${MAX_TAGS} 個までです`);
      return false;
    }
    setText("");
    setOpen(false);
    if (added.tags.length !== tags.length) save(added.tags);
    return true;
  };

  // 候補: 入力中の文（新しいタグ）を先頭に、ほかのプロジェクトで使っているタグのうち、付けていなくて文を含むもの
  const query = text.trim();
  const items = useMemo<Candidate[]>(() => {
    if (!open) return [];
    const q = query.toLowerCase();
    const known = collectTags(projects).filter((t) => !tags.includes(t) && t.toLowerCase().includes(q));
    const isNew = query !== "" && !known.includes(query) && !tags.includes(query);
    return [...(isNew ? [{ value: query, isNew: true }] : []), ...known.map((value) => ({ value, isNew: false }))];
  }, [open, query, projects, tags]);
  const nav = useRovingList({ mode: "activeDescendant", keys: items, onPick: (item) => void add(item ? item.value : text) });
  useEffect(() => nav.setIndex(0), [query, open]);

  const onChange = (value: string) => {
    // 読点・カンマを打ったら、その前までをタグにする
    if (SEPARATORS.test(value)) {
      const parts = value.split(SEPARATORS);
      const rest = parts.pop() ?? "";
      // 足せなければ、打った文をそのまま残す（直せるように）
      setText(add(parts.join(",")) ? rest : value);
      return;
    }
    setText(value);
    setOpen(value.trim() !== "");
  };

  const addKey = useCommandKeys(projectsKeys.addTag);
  const suggestKey = useCommandKeys(projectsKeys.openTagSuggestions);
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (open && matchKeyOf(e, projectsKeys.closeTagSuggestions)) {
      // 候補だけを閉じる（ダイアログは閉じない）
      e.preventDefault();
      e.stopPropagation();
      return setOpen(false);
    }
    if (!open && matchKeyOf(e, projectsKeys.openTagSuggestions)) {
      e.preventDefault();
      return setOpen(true);
    }
    if (items.length === 0 && matchKeyOf(e, projectsKeys.addTag)) {
      e.preventDefault();
      if (query) void add(query);
      return;
    }
    nav.onKeyDown(e);
  };

  return (
    <Field
      label={PROJECT_TAGS_ITEM_NAME.label}
      help={`仕事・プライベートなど。${addKey ? `${addKey}・` : ""}読点・カンマで足し、× で外します（${MAX_TAG_LENGTH} 文字・${MAX_TAGS} 個まで）。${suggestKey ? `${suggestKey} で` : ""}ほかのプロジェクトのタグから選べます。サイドバーの見出しの「タグ」で絞り込めます。`}
    >
      <div className="tag-editor">
        <div className="tag-editor-input">
          <input
            type="text"
            value={text}
            placeholder={tags.length >= MAX_TAGS ? `タグは ${MAX_TAGS} 個までです` : addKey ? `タグを入力して ${addKey}` : "タグを入力"}
            disabled={tags.length >= MAX_TAGS}
            role="combobox"
            aria-expanded={items.length > 0}
            aria-autocomplete="list"
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            aria-activedescendant={nav.activeId}
            onBlur={() => setOpen(false)}
          />
          {items.length > 0 && (
            <div className="tag-suggest floating" role="listbox" aria-label="タグの候補">
              {items.map((item, i) => (
                <button
                  key={`${item.isNew}:${item.value}`}
                  type="button"
                  role="option"
                  {...nav.optionProps(i)}
                  className={cx("tag-suggest-item", i === nav.index && "active")}
                  // 押しても入力欄からピントを外さない（外すと候補が閉じる）
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => nav.setIndex(i)}
                  onClick={() => void add(item.value)}
                >
                  {item.isNew ? <Plus size={13} aria-hidden /> : <Tag size={13} aria-hidden />}
                  <span className="tag-suggest-name">{item.isNew ? `新しいタグ「${item.value}」` : item.value}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <ProjectTags tags={tags} onRemove={(tag) => save(tags.filter((t) => t !== tag))} />
        <ErrorText message={error} />
      </div>
    </Field>
  );
}
