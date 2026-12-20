import { ColumnEncoding, TableAction, TableDistStyle, TableSortStyle } from '../../lib';
import { TableSortStyle as HandlerSortStyle } from '../../lib/private/database-query-provider/types';
import { COLUMN_ENCODINGS, DIST_STYLES, TABLE_ACTIONS } from '../../lib/private/database-query-provider/validate';

// Provider assets omit construct enums, so their values are maintained locally.
// TableAction is serialized by member name.

test.each<[string, readonly string[], string[]]>([
  ['distribution style', DIST_STYLES, Object.values(TableDistStyle)],
  ['column encoding', COLUMN_ENCODINGS, Object.values(ColumnEncoding)],
  ['sort style', Object.values(HandlerSortStyle), Object.values(TableSortStyle)],
])('the accepted %s values are exactly the ones the construct can produce', (_description, accepted, produced) => {
  expect(new Set(accepted)).toEqual(new Set(produced));
});

// An escape hatch can set the Redshift table privileges that `TableAction` lacks.
test('the accepted table actions are the ones the construct can produce, plus ALTER, TRUNCATE and ALL PRIVILEGES', () => {
  const produced = Object.keys(TableAction).filter(key => isNaN(Number(key)));

  expect(new Set(TABLE_ACTIONS)).toEqual(new Set([...produced, 'ALTER', 'TRUNCATE', 'ALL PRIVILEGES']));
});
