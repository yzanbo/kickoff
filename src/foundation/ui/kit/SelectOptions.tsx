import { Fragment } from "react";

/** select の中の項目の 1 つ（separator: この前に区切りの線を引く。group: 組の見出し。続けて並ぶ同じ見出しの項目が 1 つの組になる） */
export interface SelectOption {
  value: string;
  label: string;
  separator?: boolean;
  group?: string;
}

/** 続けて並ぶ同じ見出しの項目を、1 つの組にまとめる */
function groupsOf(options: readonly SelectOption[]): { group: string | undefined; options: SelectOption[] }[] {
  const groups: { group: string | undefined; options: SelectOption[] }[] = [];
  for (const o of options) {
    const last = groups.at(-1);
    if (last && last.group === o.group) last.options.push(o);
    else groups.push({ group: o.group, options: [o] });
  }
  return groups;
}

/** select の中の項目（区切りの線は select の中の hr。組の見出しを出さずに、組の間だけを分けるため） */
export function SelectOptions({ options }: { options: readonly SelectOption[] }) {
  return groupsOf(options).map(({ group, options: items }) => {
    const rows = items.map((o) => (
      <Fragment key={o.value}>
        {o.separator && <hr />}
        <option value={o.value}>{o.label}</option>
      </Fragment>
    ));
    return group === undefined ? <Fragment key={items[0].value}>{rows}</Fragment> : <optgroup key={items[0].value} label={group}>{rows}</optgroup>;
  });
}
