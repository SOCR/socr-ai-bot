import React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { profileData } from '@/lib/dataExplorer';

interface Props {
  quality: ReturnType<typeof profileData>;
  rowCount: number;
}

const DataQualityOverview = ({ quality, rowCount }: Props) => {
  const cellCount = rowCount * quality.columns.length;
  const completeness = cellCount ? ((cellCount - quality.missingCells) / cellCount * 100).toFixed(1) : '0.0';
  const metrics = [
    { label: 'Complete cells', value: `${completeness}%` },
    { label: 'Missing cells', value: quality.missingCells.toLocaleString() },
    { label: 'Duplicate rows', value: quality.duplicateRows.toLocaleString() },
    { label: 'Potential outlier cells', value: quality.outlierCells.toLocaleString() },
  ];
  return (
    <Card className="mb-4">
      <CardContent className="p-4 space-y-4">
        <div>
          <h2 className="font-semibold">Data quality overview</h2>
          <p className="text-xs text-muted-foreground">Based on all {rowCount.toLocaleString()} loaded rows, before filters. Your data is unchanged.</p>
        </div>
        <dl className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {metrics.map(metric => <div key={metric.label} className="rounded-md bg-muted/40 p-3">
            <dt className="text-xs text-muted-foreground">{metric.label}</dt>
            <dd className="text-2xl font-semibold tabular-nums mt-1">{metric.value}</dd>
          </div>)}
        </dl>
        <details>
          <summary className="cursor-pointer text-sm font-medium">Column quality details ({quality.columns.length})</summary>
          <div className="overflow-auto max-h-72 mt-3">
            <table className="w-full text-sm text-left">
              <caption className="sr-only">Column types, missing values, distinct values, numeric ranges, and potential outliers</caption>
              <thead className="sticky top-0 bg-background"><tr>
                {['Column', 'Inferred type', 'Missing', 'Distinct values', 'Numeric range', 'Outliers'].map(label => <th key={label} scope="col" className="p-2 whitespace-nowrap">{label}</th>)}
              </tr></thead>
              <tbody>{quality.columns.map(column => <tr key={column.name} className="border-t">
                <th scope="row" className="p-2 font-medium">{column.name}</th>
                <td className="p-2"><Badge variant="secondary">{column.type}</Badge></td>
                <td className="p-2 tabular-nums">{column.missing} ({(column.missing / rowCount * 100).toFixed(1)}%)</td>
                <td className="p-2 tabular-nums">{column.distinct}</td>
                <td className="p-2 whitespace-nowrap">{column.type === 'Numeric' ? `${column.min} – ${column.max}` : '—'}</td>
                <td className="p-2">{column.type === 'Numeric' ? column.outliers : '—'}</td>
              </tr>)}</tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground mt-3">Missing means null, blank or whitespace-only text, or a non-finite number. Duplicates count repeated rows beyond their first occurrence, treating missing cells alike. Distinct values exclude missing cells. Types are inferred from loaded values; numeric text counts as numeric. Outliers use the 1.5 × IQR rule on numeric columns with at least four values and are prompts for review, not confirmed errors.</p>
        </details>
      </CardContent>
    </Card>
  );
};
export default DataQualityOverview;
