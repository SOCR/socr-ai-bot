export type DataRow = Record<string, unknown>;
export type ColumnType = 'Numeric' | 'Text' | 'Boolean' | 'Mixed' | 'Empty';
export interface ColumnProfile {
  name: string;
  type: ColumnType;
  missing: number;
  distinct: number;
  outliers: number;
  min?: number;
  max?: number;
}
export interface ColumnFilter {
  column: string;
  mode: 'contains' | 'equals' | 'range' | 'missing' | 'present';
  value: string;
  min: string;
  max: string;
}
export interface SortOrder { column: string; direction: 'asc' | 'desc' }

export const isMissing = (value: unknown) => value == null ||
  (typeof value === 'string' && value.trim() === '') ||
  (typeof value === 'number' && !Number.isFinite(value));

export const numericValue = (value: unknown): number | null => {
  if (isMissing(value) || (typeof value !== 'number' && typeof value !== 'string')) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

export const cellText = (value: unknown): string => {
  if (value == null) return '';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
};

export const getColumns = (rows: DataRow[]) => Array.from(new Set(rows.flatMap(Object.keys)));

function quantile(sorted: number[], p: number) {
  const index = (sorted.length - 1) * p;
  const lower = Math.floor(index);
  return sorted[lower] + (sorted[Math.ceil(index)] - sorted[lower]) * (index - lower);
}

export function profileData(rows: DataRow[]) {
  const columns = getColumns(rows);
  const profiles: ColumnProfile[] = columns.map(name => {
    const values = rows.map(row => row[name]).filter(value => !isMissing(value));
    const types = new Set(values.map(value => numericValue(value) !== null ? 'Numeric' :
      typeof value === 'boolean' ? 'Boolean' : 'Text'));
    const type: ColumnType = types.size === 0 ? 'Empty' : types.size > 1 ? 'Mixed' :
      types.values().next().value as ColumnType;
    const numbers = type === 'Numeric' ? values.map(value => numericValue(value)!).sort((a, b) => a - b) : [];
    let outliers = 0;
    if (numbers.length >= 4) {
      const q1 = quantile(numbers, 0.25);
      const q3 = quantile(numbers, 0.75);
      const iqr = q3 - q1;
      outliers = numbers.filter(n => n < q1 - 1.5 * iqr || n > q3 + 1.5 * iqr).length;
    }
    return {
      name, type, missing: rows.length - values.length,
      distinct: new Set(values.map(value => JSON.stringify([typeof value, value]))).size,
      outliers, min: numbers[0], max: numbers[numbers.length - 1],
    };
  });
  const signatures = rows.map(row => JSON.stringify(columns.map(name =>
    isMissing(row[name]) ? null : [typeof row[name], row[name]])));
  return {
    columns: profiles,
    missingCells: profiles.reduce((total, column) => total + column.missing, 0),
    duplicateRows: rows.length - new Set(signatures).size,
    outlierCells: profiles.reduce((total, column) => total + column.outliers, 0),
  };
}

export function exploreRows(rows: DataRow[], profiles: ColumnProfile[], search: string,
  filters: ColumnFilter[], sort: SortOrder | null) {
  const query = search.trim().toLowerCase();
  const filtered = rows.filter(row =>
    (!query || Object.values(row).some(value => cellText(value).toLowerCase().includes(query))) &&
    filters.every(filter => {
      const value = row[filter.column];
      if (filter.mode === 'missing') return isMissing(value);
      if (filter.mode === 'present') return !isMissing(value);
      if (filter.mode === 'range') {
        const min = filter.min.trim() === '' ? null : Number(filter.min);
        const max = filter.max.trim() === '' ? null : Number(filter.max);
        if (min === null && max === null) return true;
        const number = numericValue(value);
        return number !== null && (min === null || number >= min) && (max === null || number <= max);
      }
      if (!filter.value) return true;
      if (isMissing(value)) return false;
      const text = cellText(value).toLowerCase();
      return filter.mode === 'equals' ? text === filter.value.toLowerCase() : text.includes(filter.value.toLowerCase());
    }));
  if (!sort) return filtered;
  const numeric = profiles.find(profile => profile.name === sort.column)?.type === 'Numeric';
  return [...filtered].sort((a, b) => {
    const left = a[sort.column], right = b[sort.column];
    // Missing values stay last in either direction.
    if (isMissing(left)) return isMissing(right) ? 0 : 1;
    if (isMissing(right)) return -1;
    const result = numeric ? numericValue(left)! - numericValue(right)! :
      cellText(left).localeCompare(cellText(right), undefined, { numeric: true });
    return sort.direction === 'asc' ? result : -result;
  });
}

export function createCsv(rows: DataRow[], columns: string[]) {
  const escape = (value: unknown) => {
    let text = cellText(value);
    // Prevent text cells and column names from becoming spreadsheet formulas.
    if (typeof value !== 'number' && /^[\s]*[=+\-@\t\r\n]/.test(text)) text = "'" + text;
    return `"${text.replace(/"/g, '""')}"`;
  };
  return '\uFEFF' + [columns.map(escape).join(','),
    ...rows.map(row => columns.map(column => escape(isMissing(row[column]) ? '' : row[column])).join(','))].join('\r\n');
}
