import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';

// Compile the production TS/TSX with the same bundler already used by Vite.
const result = await build({
  stdin: { contents: `
    export * from './src/lib/dataExplorer';
    export * from './src/lib/dataUpload';
    export { default as DataTable } from './src/components/DataTable';
    export { default as DataTab } from './src/components/tabs/DataTab';
    export { default as DataQualityOverview } from './src/components/DataQualityOverview';
  `, resolveDir: process.cwd() },
  bundle: true, write: false, platform: 'node', format: 'cjs',
  external: ['react', 'react-dom'], tsconfig: 'tsconfig.app.json',
  define: { 'import.meta.env': '{}' },
});
const compiled = { exports: {} };
new Function('require', 'module', 'exports', result.outputFiles[0].text)(createRequire(import.meta.url), compiled, compiled.exports);
const { profileData, exploreRows, createCsv, isMissing, numericValue, DataTable, DataTab, DataQualityOverview, parseDelimitedData, readDataFile } = compiled.exports;
const require = createRequire(import.meta.url);
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const render = (component, props) => renderToStaticMarkup(React.createElement(component, props));
const filter = (changes) => ({ column: 'score', mode: 'range', value: '', min: '', max: '', ...changes });
const rows = [
  { score: 10, group: 'A', note: '[ok]' },
  { score: 2, group: 'B', note: 'text' },
  { score: null, group: 'A', note: '' },
  { score: 30, group: 'A', note: 'TEXT' },
];
const profiles = profileData(rows).columns;

test('empty datasets produce an empty quality profile', () => {
  assert.deepEqual(profileData([]), { columns: [], missingCells: 0, duplicateRows: 0, outlierCells: 0 });
});
test('missing detection preserves zero and false and excludes non-finite numbers', () => {
  for (const value of [null, undefined, '', '  ', NaN, Infinity]) assert.equal(isMissing(value), true);
  for (const value of [0, false, '0', 'NA']) assert.equal(isMissing(value), false);
  assert.equal(numericValue(false), null);
});
test('profiles include columns absent from the first row, missingness, and mixed types', () => {
  const quality = profileData([{ a: 1, flag: false }, { a: '2', extra: 'x' }, { a: 'oops', extra: ' ' }]);
  assert.deepEqual(quality.columns.map(c => c.name), ['a', 'flag', 'extra']);
  assert.equal(quality.columns[0].type, 'Mixed');
  assert.equal(quality.columns[1].type, 'Boolean');
  assert.equal(quality.columns[2].missing, 2);
  assert.equal(quality.missingCells, 4);
});
test('duplicate rows ignore key order and normalize missing cells', () => {
  assert.equal(profileData([{ a: 1, b: null }, { b: '', a: 1 }, { a: '1', b: null }]).duplicateRows, 1);
});
test('numeric profiles handle numeric text and identify IQR outliers', () => {
  const quality = profileData([1, '2', 2, 3, 3, 4, 100].map(value => ({ value })));
  assert.equal(quality.columns[0].type, 'Numeric');
  assert.equal(quality.columns[0].min, 1);
  assert.equal(quality.columns[0].max, 100);
  assert.equal(quality.outlierCells, 1);
  assert.equal(profileData([{ x: 1 }, { x: 100 }]).outlierCells, 0);
});
test('search treats punctuation literally and ignores case', () => {
  assert.equal(exploreRows(rows, profiles, '[', [], null).length, 1);
  assert.equal(exploreRows(rows, profiles, ' TEXT ', [], null).length, 2);
});
test('numeric sort orders numbers correctly and keeps missing last both ways without mutation', () => {
  assert.deepEqual(exploreRows(rows, profiles, '', [], { column: 'score', direction: 'asc' }).map(r => r.score), [2, 10, 30, null]);
  assert.deepEqual(exploreRows(rows, profiles, '', [], { column: 'score', direction: 'desc' }).map(r => r.score), [30, 10, 2, null]);
  assert.equal(rows[0].score, 10);
});
test('search, category filters, and inclusive numeric ranges combine with AND', () => {
  const filters = [filter({ min: '2', max: '30' }), filter({ column: 'group', mode: 'equals', value: 'a' })];
  assert.deepEqual(exploreRows(rows, profiles, 'text', filters, null).map(r => r.score), [30]);
});
test('one-sided ranges, missing and present filters work', () => {
  assert.equal(exploreRows(rows, profiles, '', [filter({ min: '10' })], null).length, 2);
  assert.equal(exploreRows(rows, profiles, '', [filter({ max: '2' })], null).length, 1);
  assert.equal(exploreRows(rows, profiles, '', [filter({ mode: 'missing' })], null).length, 1);
  assert.equal(exploreRows(rows, profiles, '', [filter({ mode: 'present' })], null).length, 3);
  assert.equal(exploreRows(rows, profiles, '', [filter({ min: '30', max: '2' })], null).length, 0);
});
test('export preserves visible column and sorted row order and quotes CSV correctly', () => {
  const ordered = exploreRows(rows, profiles, '', [], { column: 'score', direction: 'asc' });
  assert.equal(createCsv(ordered.slice(0, 1), ['group', 'score']), '\uFEFF"group","score"\r\n"B","2"');
  assert.equal(createCsv([{ note: 'a,"b"\nc' }], ['note']), '\uFEFF"note"\r\n"a,""b""\nc"');
});
test('CSV protects formula-like text and headers while preserving numeric values', () => {
  const csv = createCsv([{ '=header': '=SUM(A1)', text: ' @cmd', number: -3, zero: 0, flag: false }], ['=header', 'text', 'number', 'zero', 'flag']);
  assert.equal(csv, '\uFEFF"\'=header","text","number","zero","flag"\r\n"\'=SUM(A1)","\' @cmd","-3","0","false"');
});
test('table rendering handles every regex special character without crashing', () => {
  for (const query of ['[', '(', '.', '*', '+', '?', '^', '$', '{', '|', '\\']) {
    const markup = render(DataTable, { paginatedData: [{ note: query, score: 0 }], columns: ['note', 'score'], profiles,
      totalRows: 1, currentPage: 1, rowsPerPage: 15, sort: null, onSort: () => {}, searchQuery: query });
    assert.match(markup, /<mark/);
    assert.match(markup, />0<\/td>/);
  }
});
test('zero-match table retains sortable headings and helpful empty state', () => {
  const markup = render(DataTable, { paginatedData: [], columns: ['score'], profiles,
    totalRows: 0, currentPage: 1, rowsPerPage: 15, sort: { column: 'score', direction: 'asc' }, onSort: () => {} });
  assert.match(markup, /aria-sort="ascending"/);
  assert.match(markup, /No rows match/);
  assert.match(markup, /Rows 0–0 of 0/);
});
test('quality and explorer render using actual rows rather than declared metadata', () => {
  const markup = render(DataTab, { selectedDataset: 'Example', uploadedData: { data: rows, rows: 900, columns: 88 } });
  for (const label of ['Data quality overview', '4 rows', '3 columns', 'Add filter', 'Visible columns', 'Export CSV (4 rows)', 'Rows per page']) assert.ok(markup.includes(label), label);
  const qualityMarkup = render(DataQualityOverview, { quality: profileData(rows), rowCount: 4 });
  assert.match(qualityMarkup, /83.3%/);
  assert.match(qualityMarkup, /1.5 × IQR/);
});
test('unloaded and empty data provide a clear empty state', () => {
  assert.match(render(DataTab, { selectedDataset: null, uploadedData: null }), /No data loaded/);
  assert.match(render(DataTab, { selectedDataset: 'Empty', uploadedData: { data: [] } }), /contains no loaded rows/);
});

test('CSV upload handles quoted delimiters, escaped quotes, multiline cells, BOM and blank lines', () => {
  assert.deepEqual(parseDelimitedData('\uFEFFid,note,score\r\n001,"a,""b""\r\nc",2\r\n\r\n002,text,\r\n', ','), [
    { id: '001', note: 'a,"b"\r\nc', score: 2 }, { id: '002', note: 'text', score: null },
  ]);
  assert.deepEqual(parseDelimitedData('name\tvalue\nA\t0\nB\t-2.5', '\t'), [{ name: 'A', value: 0 }, { name: 'B', value: -2.5 }]);
});

test('invalid uploads fail instead of reporting an empty successful upload', async () => {
  for (const text of ['', 'a,b\n', 'a,a\n1,2', ',b\n1,2', 'a,b\n1', 'a\n"unfinished', 'a\n"closed"extra']) {
    assert.throws(() => parseDelimitedData(text, ','));
  }
  await assert.rejects(readDataFile({ name: 'file.xlsx', size: 1, text: async () => '' }), /CSV or TSV/);
  await assert.rejects(readDataFile({ name: 'large.csv', size: 11 * 1024 * 1024, text: async () => '' }), /10MB/);
});

test('wide CSV uploads all 200 rows and 1000 columns into the explorer', async () => {
  const text = await readFile('test-data/wide_1000_columns_200_rows.csv', 'utf8');
  const dataset = await readDataFile({ name: 'wide_1000_columns_200_rows.CSV', size: Buffer.byteLength(text), text: async () => text });
  assert.equal(dataset.rows, 200);
  assert.equal(dataset.columns, 1000);
  assert.ok(dataset.data.every(row => Object.keys(row).length === 1000));
  const markup = render(DataTab, { selectedDataset: null, uploadedData: dataset });
  assert.match(markup, /200 rows/);
  assert.match(markup, /1000 columns/);
  assert.doesNotMatch(markup, /No data loaded/);
});
