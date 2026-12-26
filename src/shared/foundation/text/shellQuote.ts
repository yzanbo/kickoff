/** シェルの 1 つの語にする（' で囲み、中の ' は '\'' にする） */
export const shellQuote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;
