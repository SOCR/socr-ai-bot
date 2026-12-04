import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Plus, Trash2, Download, Wand2, FlaskConical } from 'lucide-react';
import { CohortRecipe, CohortResult, CohortVariable, CohortWorkspace, cohortDataset, cohortError, defaultRecipe, generateCohort, makeVariable, observedCorrelation, parseRecipe } from '@/lib/cohort';
import { createCsv } from '@/lib/dataExplorer';
import type { UploadedDataset } from '@/lib/dataUpload';
import openai from '@/services/openaiApiClient';
import gemini from '@/services/googleApiClient';
import { estimateTextCost, recordUsage } from '@/lib/usageTracking';

interface Props {
  workspace: CohortWorkspace;
  onChange: React.Dispatch<React.SetStateAction<CohortWorkspace>>;
  onUseDataset: (dataset: UploadedDataset & { summary: string }, destination: 'data' | 'basic') => void;
  onOpenSettings: () => void;
}
const selectClass = 'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm';
// Keep partially typed numbers (e.g. "-" or "0.") editable; the recipe validator
// rejects unfinished values before generation or export.
const NumberInput = ({ value, onValueChange, ...props }: Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange'> & { value: number; onValueChange: (value: number) => void }) => {
  const [text, setText] = useState(Number.isNaN(value) ? '' : String(value));
  useEffect(() => {
    if (!Number.isNaN(value)) setText(previous => previous.trim() && Number(previous) === value ? previous : String(value));
  }, [value]);
  return <Input {...props} type="text" inputMode="decimal" value={text} onChange={event => {
    const next = event.target.value;
    setText(next);
    onValueChange(next.trim() ? Number(next) : NaN);
  }} />;
};
const Field = ({ title, children }: { title: string; children: React.ReactNode }) => <label className="block space-y-1 text-sm"><span className="font-medium">{title}</span>{children}</label>;
function download(content: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CohortResults({ result }: { result: CohortResult }) {
  const { recipe, data, attempts } = result;
  return <div className="space-y-4">
    <div className="rounded-lg bg-muted p-4 text-sm">
      <strong>{recipe.rows.toLocaleString()} fictional rows · {recipe.variables.length} variables · seed {recipe.seed}</strong>
      <p className="mt-1">All generated values passed bounds and {recipe.constraints.length} logical constraints before missingness was applied. {attempts.toLocaleString()} candidate rows sampled.</p>
      <p className="mt-1 text-muted-foreground">Probabilities and correlations are targets, not exact quotas. Truncation, rounding and row rejection can change distributions and correlations. Missing values cannot be checked against a constraint.</p>
    </div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {recipe.variables.map(v => {
        const present = data.map(r => r[v.name]).filter(x => x !== null);
        const missing = data.length - present.length;
        const numeric = v.type === 'normal' || v.type === 'uniform';
        const numbers = numeric ? present as number[] : [];
        const min = numbers.length ? Math.min(...numbers) : 0, max = numbers.length ? Math.max(...numbers) : 0;
        const mean = numbers.reduce((a, b) => a + b, 0) / numbers.length;
        const bars: { label: string; count: number }[] = numeric ? Array.from({ length: min === max ? 1 : 8 }, (_, i) => {
          const lo = min + (max - min) * i / 8, hi = min + (max - min) * (i + 1) / 8;
          return { label: min === max ? min.toFixed(1) : `${lo.toFixed(1)}–${hi.toFixed(1)}`, count: numbers.filter(n => min === max || (n >= lo && (i === 7 ? n <= hi : n < hi))).length };
        }) : (v.type === 'binary' ? ['0', '1'] : v.labels).map(label => ({ label, count: present.filter(x => String(x) === label).length }));
        const correlation = v.correlateWith ? observedCorrelation(data, v.name, v.correlateWith) : null;
        return <Card key={v.name}><CardContent className="p-4 space-y-2">
          <h4 className="font-semibold break-all">{v.name}</h4>
          <p className="text-xs text-muted-foreground">{v.type} · missing {missing} / {data.length} ({(missing / data.length * 100).toFixed(1)}%)</p>
          {numeric && <p className="text-sm">{numbers.length ? `Mean ${mean.toFixed(2)} · range ${min.toFixed(2)}–${max.toFixed(2)}` : 'No observed values'}</p>}
          {v.correlateWith && <p className="text-xs">Correlation with {v.correlateWith}: target {v.rho}, observed {correlation?.toFixed(3) ?? 'unavailable'} (complete pairs)</p>}
          <div className="space-y-1" aria-label={`${v.name} observed distribution`}>
            {bars.map(bar => <div key={bar.label} className="grid grid-cols-[minmax(0,1fr)_2fr_3rem] items-center gap-2 text-xs">
              <span className="truncate" title={bar.label}>{bar.label}</span>
              <div className="h-2 rounded bg-muted"><div className="h-2 rounded bg-socr-blue" style={{ width: `${present.length ? bar.count / present.length * 100 : 0}%` }} /></div>
              <span className="text-right">{bar.count}</span>
            </div>)}
          </div>
        </CardContent></Card>;
      })}
    </div>
    <div className="overflow-auto rounded-md border max-h-80">
      <table className="w-full text-sm"><caption className="p-3 text-left text-muted-foreground">Preview: first {Math.min(10, data.length)} rows. CSV contains all rows; empty cells represent missing values.</caption>
        <thead><tr>{recipe.variables.map(v => <th key={v.name} className="border-b p-2 text-left">{v.name}</th>)}</tr></thead>
        <tbody>{data.slice(0, 10).map((row, i) => <tr key={i}>{recipe.variables.map(v => <td key={v.name} className="border-b p-2">{row[v.name] === null ? <span className="text-muted-foreground">Missing</span> : typeof row[v.name] === 'number' ? Number((row[v.name] as number).toFixed(3)) : String(row[v.name])}</td>)}</tr>)}</tbody>
      </table>
    </div>
  </div>;
}

export default function CohortBuilder({ workspace, onChange, onUseDataset, onOpenSettings }: Props) {
  const { recipe, result } = workspace;
  const [error, setError] = useState('');
  const [description, setDescription] = useState('');
  const [provider, setProvider] = useState('openai');
  const [model, setModel] = useState('gpt-4o-mini');
  const [drafting, setDrafting] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  const requestLock = useRef(false);
  const updateRecipe = (changes: Partial<CohortRecipe>) => { onChange(w => ({ ...w, recipe: { ...w.recipe, ...changes } })); setError(''); };
  const updateVariable = (index: number, changes: Partial<CohortVariable>) => updateRecipe({ variables: recipe.variables.map((v, i) => {
    if (i === index) return { ...v, ...changes };
    return changes.name !== undefined && v.correlateWith === recipe.variables[index].name ? { ...v, correlateWith: changes.name } : v;
  }), ...(changes.name !== undefined ? { constraints: recipe.constraints.map(c => ({ ...c, left: c.left === recipe.variables[index].name ? changes.name : c.left, right: c.right === recipe.variables[index].name ? changes.name : c.right })) } : {}) });
  const stale = result && JSON.stringify(recipe) !== JSON.stringify(result.recipe);
  const numeric = recipe.variables.filter(v => v.type === 'normal' || v.type === 'uniform');
  const safeName = (result?.recipe.name || recipe.name).replace(/[^a-zA-Z0-9_-]/g, '_');
  const loadDataset = (destination: 'data' | 'basic') => {
    if (!result) return;
    onUseDataset(cohortDataset(result), destination);
  };
  const draftRecipe = async () => {
    if (requestLock.current) return;
    requestLock.current = true; setDrafting(true); setError('');
    try {
      const messages = [{ role: 'system' as const, content: `Convert the user's fictional cohort request to a JSON recipe. Return ONLY JSON, no code. Use this exact schema and all fields, as illustrated: ${JSON.stringify(defaultRecipe())}. version=1; rows 1–10000; seed integer 0–4294967295; 1–30 variables with unique R-safe names; type normal/uniform/categorical/binary. Numeric bounds finite within +/-1 billion, min<max; sd>0. integer is boolean. labels are 2–20 unique strings with matching nonnegative weights. Binary probability 0–1. missing is percent 0–100 per column. Correlation only for normal variables, referencing an earlier normal variable via correlateWith, rho -1 to 1. Otherwise correlateWith="". Constraints only compare two different normal/uniform columns: {left:"column",operator:"<"|"<="|">"|">=",right:"column"}. No formulas, conditional probabilities or clinical claims. Do not claim to implement unsupported dependencies. Use plausible illustrative parameters when unspecified. This drafts a specification; statistical sampling happens locally.` },
        { role: 'user' as const, content: description }];
      const response = await (provider === 'openai' ? openai : gemini).sendMessage(messages, model, 0.2);
      if (response.usage) recordUsage({ model, tabSource: 'Cohort Builder', promptTokens: response.usage.promptTokens, completionTokens: response.usage.completionTokens, costUsd: estimateTextCost(model, response.usage) });
      const nextRecipe = parseRecipe(response.text);
      onChange(w => ({ ...w, recipe: nextRecipe }));
    } catch (e) { setError(cohortError(e)); }
    finally { setDrafting(false); requestLock.current = false; }
  };
  return <div className="container mx-auto max-w-6xl px-4 py-6 space-y-6">
    <div><h1 className="text-2xl font-bold flex items-center gap-2"><FlaskConical className="h-6 w-6 text-socr-blue" />Synthetic cohort builder</h1>
      <p className="mt-2 text-muted-foreground">Create fictional datasets, inspect their distributions, and take them straight into analysis. Statistical generation runs locally and needs no API key.</p></div>
    <details className="rounded-lg border p-4"><summary className="font-medium cursor-pointer">Describe a cohort with AI (optional)</summary>
      <div className="mt-4 space-y-3">
        <Field title="Cohort description"><Textarea value={description} maxLength={4000} disabled={drafting} onChange={e => setDescription(e.target.value)} placeholder="Generate 500 fictional patients with correlated age and blood pressure, 20% disease prevalence, and 10% missing group assignments." /></Field>
        <div className="grid gap-3 sm:grid-cols-2"><Field title="Provider"><select className={selectClass} value={provider} disabled={drafting} onChange={e => { setProvider(e.target.value); setModel(e.target.value === 'openai' ? 'gpt-4o-mini' : 'gemini-2.0-flash'); }}><option value="openai">OpenAI</option><option value="gemini">Google Gemini</option></select></Field>
          <Field title="Model ID"><Input value={model} disabled={drafting} onChange={e => setModel(e.target.value)} /></Field></div>
        <p className="text-xs text-muted-foreground">Only this description is sent to your selected provider using your Settings key. Review the drafted recipe below before generating. Category weights and disease prevalence are unconditional; conditional disease-risk models are not supported.</p>
        <div className="flex gap-2"><Button variant="outline" disabled={drafting || !description.trim() || !model.trim()} onClick={draftRecipe}><Wand2 className="mr-2 h-4 w-4" />{drafting ? 'Drafting…' : 'Draft recipe'}</Button><Button variant="ghost" onClick={onOpenSettings}>API settings</Button></div>
      </div>
    </details>
    <fieldset disabled={drafting} className="space-y-6 min-w-0">
      <Card><CardHeader><CardTitle className="text-lg">Cohort recipe</CardTitle></CardHeader><CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-[2fr_1fr_1fr]">
          <Field title="Dataset name"><Input value={recipe.name} maxLength={80} onChange={e => updateRecipe({ name: e.target.value })} /></Field>
          <Field title="Rows (1–10,000)"><NumberInput min={1} max={10000} value={recipe.rows} onValueChange={value => updateRecipe({ rows: value })} /></Field>
          <Field title="Random seed"><NumberInput min={0} max={4294967295} value={recipe.seed} onValueChange={value => updateRecipe({ seed: value })} /></Field>
        </div>
        <p className="text-xs text-muted-foreground">The same recipe and seed reproduce the same rows. Export a recipe to keep or share it. Recipes contain parameters, not generated rows.</p>
        <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={() => { try { const valid = parseRecipe(JSON.stringify(recipe)); download(JSON.stringify(valid, null, 2), 'cohort-recipe.json', 'application/json'); } catch (e) { setError(cohortError(e)); } }}>Export current recipe</Button>
          <Button variant="outline" size="sm" onClick={() => importRef.current?.click()}>Import recipe</Button>
          <Button variant="ghost" size="sm" onClick={() => updateRecipe(defaultRecipe())}>Load example</Button></div>
        <input ref={importRef} aria-label="Import cohort recipe" className="hidden" type="file" accept=".json,application/json" onChange={async e => {
          const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
          try { if (file.size > 100000) throw new Error('Recipe must be smaller than 100 KB.'); const imported = parseRecipe(await file.text()); onChange(w => ({ ...w, recipe: imported })); setError(''); } catch (e) { setError(cohortError(e)); }
        }} />
      </CardContent></Card>
      <div className="space-y-3"><div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Variables</h2><span className="text-sm text-muted-foreground">{recipe.variables.length} / 30</span></div>
        {recipe.variables.map((v, index) => <Card key={index}><CardContent className="p-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-[2fr_2fr_1fr_auto] items-end">
            <Field title={`Variable ${index + 1} name`}><Input value={v.name} onChange={e => updateVariable(index, { name: e.target.value })} /></Field>
            <Field title="Distribution"><select className={selectClass} value={v.type} onChange={e => {
              const type = e.target.value as CohortVariable['type'];
              updateRecipe({ variables: recipe.variables.map((p, i) => i === index ? { ...p, type, correlateWith: '' } : p.correlateWith === v.name ? { ...p, correlateWith: '' } : p), constraints: recipe.constraints.filter(c => (type === 'normal' || type === 'uniform') || (c.left !== v.name && c.right !== v.name)) });
            }}><option value="normal">Normal (bounded)</option><option value="uniform">Uniform</option><option value="categorical">Categorical</option><option value="binary">Binary (0 / 1)</option></select></Field>
            <Field title="Missing (%)"><NumberInput min={0} max={100} value={v.missing} onValueChange={value => updateVariable(index, { missing: value })} /></Field>
            <Button variant="ghost" size="icon" aria-label={`Remove variable ${index + 1}`} disabled={recipe.variables.length === 1} onClick={() => updateRecipe({ variables: recipe.variables.filter((_, i) => i !== index).map(p => p.correlateWith === v.name ? { ...p, correlateWith: '' } : p), constraints: recipe.constraints.filter(c => c.left !== v.name && c.right !== v.name) })}><Trash2 className="h-4 w-4" /></Button>
          </div>
          {(v.type === 'normal' || v.type === 'uniform') && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {v.type === 'normal' && <><Field title="Mean"><NumberInput value={v.mean} onValueChange={value => updateVariable(index, { mean: value })} /></Field><Field title="Standard deviation"><NumberInput min={0.001} step="any" value={v.sd} onValueChange={value => updateVariable(index, { sd: value })} /></Field></>}
            <Field title="Minimum"><NumberInput step="any" value={v.min} onValueChange={value => updateVariable(index, { min: value })} /></Field>
            <Field title="Maximum"><NumberInput step="any" value={v.max} onValueChange={value => updateVariable(index, { max: value })} /></Field>
            <label className="flex items-center gap-2 text-sm pt-6"><input type="checkbox" checked={v.integer} onChange={e => updateVariable(index, { integer: e.target.checked })} />Whole numbers</label>
          </div>}
          {v.type === 'normal' && index > 0 && <div className="grid gap-3 sm:grid-cols-2"><Field title="Correlate with earlier normal variable"><select className={selectClass} value={v.correlateWith} onChange={e => updateVariable(index, { correlateWith: e.target.value })}><option value="">Independent</option>{recipe.variables.slice(0, index).filter(p => p.type === 'normal').map((p, i) => <option key={i} value={p.name}>{p.name}</option>)}</select></Field>
            {v.correlateWith && <Field title="Target correlation (−1 to 1)"><NumberInput min={-1} max={1} step={0.05} value={v.rho} onValueChange={value => updateVariable(index, { rho: value })} /></Field>}</div>}
          {v.type === 'binary' && <Field title="Probability of 1 (0–1)"><NumberInput min={0} max={1} step={0.01} value={v.probability} onValueChange={value => updateVariable(index, { probability: value })} /></Field>}
          {v.type === 'categorical' && <div className="grid gap-3 sm:grid-cols-2"><Field title="Labels (comma separated)"><Input value={v.labels.join(',')} onChange={e => updateVariable(index, { labels: e.target.value.split(',') })} /></Field><Field title="Relative weights (same order)"><Input value={v.weights.map(n => Number.isNaN(n) ? '' : n).join(',')} onChange={e => updateVariable(index, { weights: e.target.value.split(',').map(n => n.trim() ? Number(n) : NaN) })} /></Field></div>}
        </CardContent></Card>)}
        <Button variant="outline" disabled={recipe.variables.length >= 30} onClick={() => { let n = recipe.variables.length + 1; while (recipe.variables.some(v => v.name === `variable_${n}`)) n++; updateRecipe({ variables: [...recipe.variables, makeVariable(`variable_${n}`)] }); }}><Plus className="mr-2 h-4 w-4" />Add variable</Button>
      </div>
      <Card><CardHeader><CardTitle className="text-lg">Logical constraints</CardTitle></CardHeader><CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">Require numeric relationships such as diastolic_bp &lt; systolic_bp. Rows failing any rule are resampled before missing values are introduced.</p>
        {recipe.constraints.map((c, index) => <div key={index} className="flex flex-wrap items-center gap-2">
          <select aria-label={`Constraint ${index + 1} left variable`} className={`${selectClass} w-auto`} value={c.left} onChange={e => updateRecipe({ constraints: recipe.constraints.map((p, i) => i === index ? { ...p, left: e.target.value } : p) })}>{numeric.map((v, i) => <option key={i}>{v.name}</option>)}</select>
          <select aria-label={`Constraint ${index + 1} operator`} className={`${selectClass} w-auto`} value={c.operator} onChange={e => updateRecipe({ constraints: recipe.constraints.map((p, i) => i === index ? { ...p, operator: e.target.value as typeof c.operator } : p) })}>{['<', '<=', '>', '>='].map(op => <option key={op}>{op}</option>)}</select>
          <select aria-label={`Constraint ${index + 1} right variable`} className={`${selectClass} w-auto`} value={c.right} onChange={e => updateRecipe({ constraints: recipe.constraints.map((p, i) => i === index ? { ...p, right: e.target.value } : p) })}>{numeric.map((v, i) => <option key={i}>{v.name}</option>)}</select>
          <Button variant="ghost" size="icon" aria-label={`Remove constraint ${index + 1}`} onClick={() => updateRecipe({ constraints: recipe.constraints.filter((_, i) => i !== index) })}><Trash2 className="h-4 w-4" /></Button>
        </div>)}
        <Button variant="outline" size="sm" disabled={numeric.length < 2 || recipe.constraints.length >= 30} onClick={() => updateRecipe({ constraints: [...recipe.constraints, { left: numeric[0].name, operator: '<', right: numeric[1].name }] })}><Plus className="mr-2 h-4 w-4" />Add constraint</Button>
      </CardContent></Card>
      <Button onClick={() => { try { const generated = generateCohort(recipe); onChange({ recipe: generated.recipe, result: generated }); setError(''); } catch (e) { setError(cohortError(e)); } }}><FlaskConical className="mr-2 h-4 w-4" />Generate cohort</Button>
    </fieldset>
    {error && <div role="alert" className="rounded-md border border-destructive p-4 text-sm text-destructive">{error}</div>}
    {result && <section className="space-y-4" aria-label="Generated cohort">
      <h2 className="text-xl font-semibold">{result.recipe.name}</h2>
      {stale && <p role="status" className="rounded-md bg-muted p-3 text-sm">Recipe changed. These results and downloads use the last generated recipe. Generate again to apply your edits.</p>}
      <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => download(createCsv(result.data, result.recipe.variables.map(v => v.name)), `${safeName}.csv`, 'text/csv;charset=utf-8')}><Download className="mr-2 h-4 w-4" />Download CSV</Button>
        <Button variant="outline" onClick={() => download(JSON.stringify(result.recipe, null, 2), `${safeName}_recipe.json`, 'application/json')}>Download matching recipe</Button>
        <Button variant="outline" onClick={() => loadDataset('data')}>Explore in Data</Button><Button onClick={() => loadDataset('basic')}>Use in analysis</Button></div>
      <CohortResults result={result} />
    </section>}
  </div>;
}
