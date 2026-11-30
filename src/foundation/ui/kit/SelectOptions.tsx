import { Fragment } from "react";

/** select の中の項目の 1 つ（separator: この前に区切りの線を引く） */
export interface SelectOption {
  value: string;
  label: string;
  separator?: boolean;
}

/** select の中の項目（区切りの線は select の中の hr。組の見出しを出さずに、組の間だけを分けるため） */
export function SelectOptions({ options }: { options: readonly SelectOption[] }) {
  return options.map((o) => (
    <Fragment key={o.value}>
      {o.separator && <hr />}
      <option value={o.value}>{o.label}</option>
    </Fragment>
  ));
}
