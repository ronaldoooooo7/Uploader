type Column<Row> = { label: string; type: string; getValue: (row: Row) => string | number | string[] };
type Columns<Row> = Record<string, Column<Row>>;
export const queryLanguage: {
  parseManualQuery<Row>(
    text: string,
    columns: Columns<Row>,
  ): { ok: true; ast: unknown } | { ok: false; error: string };
  evaluateManualAst<Row>(row: Row, ast: unknown, columns: Columns<Row>): boolean;
};
