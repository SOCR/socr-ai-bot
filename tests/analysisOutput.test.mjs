import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { contents: `export * from './src/lib/analysisOutput'; export { default as AnalysisOutput } from './src/components/AnalysisOutput'; export { default as CodeResultDisplay } from './src/components/basic/CodeResultDisplay';`, resolveDir: process.cwd() },
  bundle: true, write: false, platform: 'node', format: 'cjs', external: ['react', 'react-dom'], tsconfig: 'tsconfig.app.json', define: { 'import.meta.env': '{}' },
});
const compiled = { exports: {} }, require = createRequire(import.meta.url);
new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(require, compiled, compiled.exports);
const { splitAnalysisOutput, AnalysisOutput, CodeResultDisplay } = compiled.exports;
const React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
const render = output => renderToStaticMarkup(React.createElement(AnalysisOutput, { output }));

test('aligned statistics retain spacing, signs, precision and scientific notation', () => {
  const output = '             Estimate Std. Error\n(Intercept)  -0.00003   1.23456\nage           2.3e-09  0.00001';
  assert.deepEqual(splitAnalysisOutput(output), [{ type: 'console', text: output }]);
  assert.ok(render(output).includes(output));
});
test('headings next to console output cannot collapse statistical columns', () => {
  const parts = splitAnalysisOutput('## Results\n  age   bp\n1  20  120\n\n## Checks\nMissing values were excluded.');
  assert.equal(parts[0].text, '## Results');
  assert.equal(parts[1].type, 'console');
  assert.equal(parts[1].text, '  age   bp\n1  20  120');
  assert.equal(parts[2].text, '## Checks');
});
test('Markdown tables render accessibly with unchanged values and column alignment', () => {
  const html = render('| Measure | Value |\n|:---|---:|\n| Mean | 12.345 |\n| p-value | 2.3e-09 |');
  for (const text of ['<table', 'scope="col"', 'text-align:right', '12.345', '2.3e-09']) assert.ok(html.includes(text), text);
});
test('fenced output preserves blank lines and heading-like contents without object coercion', () => {
  const output = '```r\nsummary(df)\n\n## part of the code\nprint(model)\n```';
  assert.equal(splitAnalysisOutput(output).length, 1);
  const html = render(output);
  assert.match(html, /summary\(df\)/);
  assert.match(html, /## part of the code/);
  assert.ok(!html.includes('[object Object]'));
});
test('warnings stay visible; raw HTML and unsafe links cannot execute', () => {
  const html = render('Warning: model did not converge.\n\n<script>alert(1)</script>\n\n[bad](javascript:alert(1))');
  assert.match(html, /Warning: model did not converge/);
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('href="javascript:'));
});
test('empty output has a helpful state; summary text never hides a returned plot', () => {
  assert.match(render(' \n '), /No text output was returned/);
  const result = { code: 'plot(df)', output: 'Summary statistics', plot: 'data:image/png;base64,AA==' };
  const html = renderToStaticMarkup(React.createElement(CodeResultDisplay, { result }));
  for (const text of ['Findings &amp; statistical output', 'Visualization', 'Save plot', 'Enlarge', 'Original console output', 'data:image/png;base64,AA==']) assert.ok(html.includes(text), text);
});
test('errors are visible on the initial results view with partial output retained', () => {
  const result = { code: 'stop("oops")', output: 'Completed 10 rows', error: 'Missing variable' };
  const html = renderToStaticMarkup(React.createElement(CodeResultDisplay, { result }));
  for (const text of ['Analysis could not finish', 'Missing variable', 'Partial output', 'Completed 10 rows', 'Review R code']) assert.ok(html.includes(text), text);
});
