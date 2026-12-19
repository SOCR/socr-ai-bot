import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const bundle = await build({ stdin: { contents: `export * from './src/lib/cohort'; export * from './src/lib/dataExplorer'; export * from './src/lib/dataUpload'; export { default as CohortBuilder, CohortResults } from './src/components/tabs/CohortBuilder'; export { default as DataTab } from './src/components/tabs/DataTab';`, resolveDir: process.cwd() },
  bundle: true, write: false, platform: 'node', format: 'cjs', external: ['react', 'react-dom'], tsconfig: 'tsconfig.app.json', define: { 'import.meta.env': '{}' } });
const compiled = { exports: {} }, require = createRequire(import.meta.url);
new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(require, compiled, compiled.exports);
const { defaultRecipe, initialCohortWorkspace, cohortDataset, makeVariable, generateCohort, parseRecipe, observedCorrelation, createCsv, parseDelimitedData, CohortBuilder, CohortResults, DataTab } = compiled.exports;
const base = (variables, changes = {}) => ({ ...defaultRecipe(), variables, ...changes });

test('same recipe and seed reproduce all values and missing positions; another seed changes them', () => {
  const recipe = defaultRecipe();
  const first = generateCohort(recipe);
  assert.deepEqual(first, generateCohort(JSON.parse(JSON.stringify(recipe))));
  assert.notDeepEqual(first.data, generateCohort({ ...recipe, seed: 43 }).data);
  assert.equal(first.data.length, 500);
  assert.equal(first.data.filter(r => r.group === null).length, 50);
});
test('normal moments and positive/negative correlation follow unconstrained targets', () => {
  for (const rho of [-0.8, 0, 0.8, 1, -1]) {
    const vars = [makeVariable('x', { mean: 0, sd: 1, min: -10, max: 10 }), makeVariable('y', { mean: 0, sd: 1, min: -10, max: 10, correlateWith: 'x', rho })];
    const { data } = generateCohort(base(vars, { rows: 10000 }));
    assert.ok(Math.abs(observedCorrelation(data, 'x', 'y') - rho) < 0.035);
    const mean = data.reduce((s, r) => s + r.x, 0) / data.length;
    const sd = Math.sqrt(data.reduce((s, r) => s + (r.x - mean) ** 2, 0) / (data.length - 1));
    assert.ok(Math.abs(mean) < 0.04);
    assert.ok(Math.abs(sd - 1) < 0.04);
  }
});
test('bounds, integers, uniform sampling and constraints hold across every generated row', () => {
  const vars = [makeVariable('a', { type: 'uniform', min: 1.2, max: 10.8, integer: true }), makeVariable('b', { min: 0, max: 12, mean: 5, sd: 4, integer: true })];
  const { data } = generateCohort(base(vars, { constraints: [{ left: 'a', operator: '<', right: 'b' }] }));
  assert.ok(data.every(r => Number.isInteger(r.a) && Number.isInteger(r.b) && r.a >= 2 && r.a <= 10 && r.b <= 12 && r.a < r.b));
  const uniform = generateCohort(base([makeVariable('x', { type: 'uniform', min: 0, max: 1 })], { rows: 10000 })).data;
  assert.ok(Math.abs(uniform.reduce((s, r) => s + r.x, 0) / uniform.length - 0.5) < 0.02);
});
test('binary prevalence and category weights work, including zero weight and probability endpoints', () => {
  const vars = [makeVariable('disease', { type: 'binary', probability: 0.2 }), makeVariable('never', { type: 'binary', probability: 0 }), makeVariable('always', { type: 'binary', probability: 1 }), makeVariable('group', { type: 'categorical', labels: ['A', 'B', 'C'], weights: [0, 1, 3] })];
  const { data } = generateCohort(base(vars, { rows: 10000 }));
  assert.ok(data.every(r => r.never === 0 && r.always === 1 && r.group !== 'A'));
  assert.ok(Math.abs(data.filter(r => r.disease === 1).length / data.length - 0.2) < 0.02);
  assert.ok(Math.abs(data.filter(r => r.group === 'C').length / data.length - 0.75) < 0.02);
});
test('missingness uses exact rounded counts and keeps zero and fully missing columns valid', () => {
  const { data } = generateCohort(base([makeVariable('x', { missing: 33 }), makeVariable('y', { missing: 100 }), makeVariable('z', { missing: 0 })], { rows: 7 }));
  assert.equal(data.filter(r => r.x === null).length, 2);
  assert.ok(data.every(r => r.y === null && r.z !== null));
  assert.equal(observedCorrelation(data, 'x', 'y'), null);
  assert.equal(observedCorrelation([{ x: 1, y: 2 }, { x: 1, y: 3 }], 'x', 'y'), null);
});
test('malformed/unsafe recipes and unsupported dependencies fail validation', () => {
  const valid = defaultRecipe();
  for (const bad of [
    { ...valid, rows: 0 }, { ...valid, rows: 10001 }, { ...valid, rows: 1.2 }, { ...valid, seed: -1 },
    { ...valid, version: 2 }, { ...valid, variables: [] }, { ...valid, variables: [valid.variables[0], valid.variables[0]] },
    base([makeVariable('x'), { ...makeVariable('y'), name: 'a); system("bad")' }]),
    base([{ ...makeVariable('x'), sd: 0 }]), base([{ ...makeVariable('x'), min: 5, max: 2 }]),
    base([makeVariable('x', { min: 0.1, max: 0.9, integer: true })]),
    base([makeVariable('x', { correlateWith: 'unknown' })]),
    base([makeVariable('x'), makeVariable('y', { type: 'uniform', correlateWith: 'x' })]),
    base([makeVariable('x', { type: 'categorical', labels: ['A', 'A'] })]),
    base([makeVariable('x', { type: 'categorical', weights: [0, 0] })]),
    base([makeVariable('x', { type: 'categorical', weights: [1] })]),
    base([makeVariable('x')], { constraints: [{ left: 'x', operator: '<', right: 'x' }] }),
    { ...valid, code: 'anything' }, base([{ ...makeVariable('x'), mean: NaN }]),
    base([makeVariable('NA')]), base([makeVariable('if')]),
  ]) assert.throws(() => generateCohort(bad));
});
test('impossible and contradictory constraints fail with actionable error rather than partial data', () => {
  const vars = [makeVariable('x', { type: 'uniform', min: 0, max: 1 }), makeVariable('y', { type: 'uniform', min: 2, max: 3 })];
  assert.throws(() => generateCohort(base(vars, { rows: 2, constraints: [{ left: 'x', operator: '>', right: 'y' }] })), /Widen bounds or relax/);
  assert.throws(() => generateCohort(base(vars, { rows: 2, constraints: [{ left: 'x', operator: '<', right: 'y' }, { left: 'x', operator: '>=', right: 'y' }] })), /Could only generate 0/);
});
test('exported recipes round-trip exactly; fenced AI JSON is validated', () => {
  const recipe = defaultRecipe();
  assert.deepEqual(generateCohort(parseRecipe(JSON.stringify(recipe))), generateCohort(recipe));
  assert.deepEqual(parseRecipe('```json\n' + JSON.stringify(recipe) + '\n```'), recipe);
  assert.throws(() => parseRecipe('not json'));
  assert.throws(() => parseRecipe('{"rows":500}'));
});
test('CSV round-trip retains generated numeric values, labels and missing values', () => {
  const result = generateCohort(defaultRecipe());
  assert.deepEqual(parseDelimitedData(createCsv(result.data, result.recipe.variables.map(v => v.name)), ','), result.data);
});
test('results render actual summaries, complete-pair correlations, preview and all-missing distributions', () => {
  const React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
  const result = generateCohort(base([makeVariable('x', { missing: 100 }), makeVariable('y', { correlateWith: 'x', rho: 0.5 })]));
  const markup = renderToStaticMarkup(React.createElement(CohortResults, { result }));
  for (const text of ['500 fictional rows', 'No observed values', 'observed unavailable', 'Preview: first 10 rows', '500 / 500 (100.0%)']) assert.ok(markup.includes(text), text);
});

test('builder renders a usable no-key starting recipe and preserves results separately from edits', () => {
  const React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
  const render = workspace => renderToStaticMarkup(React.createElement(CohortBuilder, { workspace, onChange() {}, onUseDataset() {}, onOpenSettings() {} }));
  const workspace = initialCohortWorkspace();
  const markup = render(workspace);
  for (const text of ['Synthetic cohort builder', 'Generate cohort', 'Add variable', 'Logical constraints', 'Export current recipe', 'Missing (%)']) assert.ok(markup.includes(text), text);
  const result = generateCohort(workspace.recipe);
  const stale = render({ recipe: { ...workspace.recipe, rows: 12 }, result });
  for (const text of ['Recipe changed.', '500 fictional rows', 'Download matching recipe', 'Explore in Data', 'Use in analysis']) assert.ok(stale.includes(text), text);
});

test('handoff supplies every synthetic row and metadata directly to the existing data explorer', () => {
  const React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
  const result = generateCohort(defaultRecipe());
  const dataset = cohortDataset(result);
  assert.equal(dataset.rows, 500);
  assert.equal(dataset.columns, 4);
  assert.equal(dataset.data, result.data);
  assert.match(dataset.summary, /age \(normal\).*disease \(binary\)/);
  const markup = renderToStaticMarkup(React.createElement(DataTab, { selectedDataset: null, uploadedData: dataset }));
  for (const text of ['500 rows', '4 columns', 'Export CSV (500 rows)', 'Data quality overview', 'Fictional patient cohort (synthetic)']) assert.ok(markup.includes(text), text);
});
