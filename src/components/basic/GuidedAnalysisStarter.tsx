import React, { useEffect, useId, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Sparkles } from 'lucide-react';
import { getColumns, type DataRow } from '@/lib/dataExplorer';

type Goal = 'compare' | 'relationships' | 'predict';

const goals: Record<Goal, { label: string; first: string; second: string; help: string }> = {
  compare: {
    label: 'Compare groups', first: 'Measurement column', second: 'Group column',
    help: 'Choose a numeric measurement and a column identifying groups.',
  },
  relationships: {
    label: 'Explore relationships', first: 'First variable', second: 'Second variable',
    help: 'Choose two columns to explore how they relate.',
  },
  predict: {
    label: 'Predict an outcome', first: 'Outcome column', second: 'Predictor column',
    help: 'Choose an outcome and one column to use as a predictor.',
  },
};

interface Props {
  rows?: DataRow[];
  disabled?: boolean;
  onSubmit: (prompt: string) => void;
}

const GuidedAnalysisStarter: React.FC<Props> = ({ rows, disabled = false, onSubmit }) => {
  const id = useId();
  const columns = useMemo(() => getColumns(rows ?? []), [rows]);
  const [goal, setGoal] = useState<Goal>('compare');
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [guidedPrompt, setGuidedPrompt] = useState('');

  useEffect(() => {
    setFirst('');
    setSecond('');
    setGuidedPrompt('');
  }, [rows]);

  const details = goals[goal];
  const valid = columns.includes(first) && columns.includes(second) && first !== second;
  const makePrompt = () => {
    if (!valid || disabled) return;
    // Quote names as data, including names with spaces or punctuation.
    const a = JSON.stringify(first);
    const b = JSON.stringify(second);
    const requests: Record<Goal, string> = {
      compare: `Compare the measurement column ${a} across groups defined by ${b} in df. Show group sizes, descriptive statistics, and a suitable plot. Check that the measurement is numeric and the groups are meaningful before choosing an appropriate comparison method. Check its assumptions and report effect sizes and uncertainty where appropriate.`,
      relationships: `Explore the relationship between columns ${a} and ${b} in df. Inspect their types and choose an appropriate visualization and association measure. Check relevant assumptions and report the strength and uncertainty of the association where appropriate. Do not infer causation from association.`,
      predict: `Explore predicting outcome column ${a} using predictor column ${b} in df. Inspect the column types and choose an appropriate simple model. Check sample size, outcome variation, missing values, and model assumptions. Evaluate predictive performance on held-out data or with cross-validation when feasible, set a reproducible random seed, and clearly state when the data are insufficient for reliable evaluation.`,
    };
    setGuidedPrompt(`${requests[goal]} Use these exact column names with safe R column indexing such as df[["column name"]]. Report how missing values were handled and how many rows were analyzed. Explain the findings and limitations using the computed results. If the selected columns are unsuitable, explain why rather than forcing an analysis.`);
  };

  const selectClass = 'w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-3 rounded-md border border-socr-blue/30 bg-blue-50/50 p-4 dark:bg-blue-950/20">
      <h3 id={`${id}-title`} className="flex items-center gap-2 font-semibold"><Sparkles className="h-4 w-4 text-socr-blue" aria-hidden="true" />AI guided analysis</h3>
      <p className="text-sm text-muted-foreground">Choose a goal and columns to build a prompt, then review or edit it in this section before submitting.</p>
      {columns.length < 2 ? (
        <p className="text-sm text-muted-foreground">
          {columns.length === 0 ? 'Load a dataset to get started.' : 'This starter needs at least two columns. You can still use the separate prompt section below.'}
        </p>
      ) : (
        <>
          <div className="space-y-1">
            <label htmlFor={`${id}-goal`} className="text-sm font-medium">Analysis goal</label>
            <select id={`${id}-goal`} value={goal} disabled={disabled} className={selectClass}
              onChange={event => { setGoal(event.target.value as Goal); setFirst(''); setSecond(''); }}>
              {Object.entries(goals).map(([value, item]) => <option key={value} value={value}>{item.label}</option>)}
            </select>
          </div>
          <p id={`${id}-help`} className="text-xs text-muted-foreground">{details.help}</p>
          <div className="space-y-1">
            <label htmlFor={`${id}-first`} className="text-sm font-medium">{details.first}</label>
            <select id={`${id}-first`} value={first} disabled={disabled} className={selectClass} aria-describedby={`${id}-help`}
              onChange={event => { setFirst(event.target.value); if (event.target.value === second) setSecond(''); }}>
              <option value="" disabled>Select a column</option>
              {columns.map(column => <option key={column} value={column}>{column}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor={`${id}-second`} className="text-sm font-medium">{details.second}</label>
            <select id={`${id}-second`} value={second} disabled={disabled} className={selectClass}
              onChange={event => setSecond(event.target.value)}>
              <option value="" disabled>Select a different column</option>
              {columns.filter(column => column !== first).map(column => <option key={column} value={column}>{column}</option>)}
            </select>
          </div>
          <Button type="button" variant="outline" className="w-full" disabled={disabled || !valid} onClick={makePrompt}>
            {guidedPrompt ? 'Rebuild guided prompt' : 'Build guided prompt'}
          </Button>
          {guidedPrompt && <p className="text-xs text-muted-foreground">Rebuild to apply new goal or column selections. Rebuilding replaces only the guided prompt below.</p>}
        </>
      )}
      <div className="space-y-2">
        <label htmlFor={`${id}-prompt`} className="text-sm font-medium">AI guided analysis prompt</label>
        <Textarea id={`${id}-prompt`} value={guidedPrompt} onChange={event => setGuidedPrompt(event.target.value)}
          disabled={disabled} rows={8} placeholder="Build a prompt from your selections above, or write your guided analysis request here." />
        <p className="text-xs text-muted-foreground">This box is independent of the example/custom prompt section.</p>
      </div>
      <Button type="button" className="w-full bg-socr-blue hover:bg-socr-darkblue" disabled={disabled || !guidedPrompt.trim() || !columns.length} onClick={() => {
        if (!disabled && guidedPrompt.trim() && columns.length) onSubmit(guidedPrompt);
      }}>
        Submit AI guided analysis
      </Button>
    </section>
  );
};

export default GuidedAnalysisStarter;
