import React, { useState, useEffect, useMemo } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Search, ChevronLeft, ChevronRight, Maximize2, Minimize2, Database, Download, Plus, X } from 'lucide-react';
import DataTable from '../DataTable';
import DataQualityOverview from '../DataQualityOverview';
import { ColumnFilter, DataRow, SortOrder, createCsv, exploreRows, profileData } from '@/lib/dataExplorer';

interface DataTabProps {
  selectedDataset: string | null;
  uploadedData: { name?: string; data?: DataRow[] } | null;
}
const EMPTY_DATA: DataRow[] = [];
const selectClass = 'h-9 rounded-md border border-input bg-background px-2 text-sm max-w-full';

// Remount the explorer when its dataset changes so filters and hidden columns cannot leak between datasets.
const DataTab: React.FC<DataTabProps> = ({ selectedDataset, uploadedData }) => {
  const data = uploadedData?.data || EMPTY_DATA;
  const name = selectedDataset || uploadedData?.name || 'Dataset';
  const [source, setSource] = useState({ data, name, revision: 0 });
  if (source.data !== data || source.name !== name) {
    setSource({ data, name, revision: source.revision + 1 });
  }
  return <DataExplorer key={source.revision} data={data} name={name} />;
};

const DataExplorer = ({ data, name }: { data: DataRow[]; name: string }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(15);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [filters, setFilters] = useState<ColumnFilter[]>([]);
  const [hiddenColumns, setHiddenColumns] = useState<string[]>([]);
  const [columnQuery, setColumnQuery] = useState('');
  const [columnPage, setColumnPage] = useState(1);
  const [sort, setSort] = useState<SortOrder | null>(null);
  const quality = useMemo(() => profileData(data), [data]);
  const columns = useMemo(() => quality.columns.map(column => column.name), [quality]);
  const visibleColumns = columns.filter(column => !hiddenColumns.includes(column));
  const matchingColumns = columns.filter(column => column.toLowerCase().includes(columnQuery.trim().toLowerCase()));
  const columnPages = Math.max(1, Math.ceil(matchingColumns.length / 30));
  const activeColumnPage = Math.min(columnPage, columnPages);
  const columnChoices = matchingColumns.slice((activeColumnPage - 1) * 30, activeColumnPage * 30);
  const filteredData = useMemo(() => exploreRows(data, quality.columns, searchQuery, filters, sort),
    [data, quality, searchQuery, filters, sort]);
  const totalPages = Math.max(1, Math.ceil(filteredData.length / rowsPerPage));
  const page = Math.min(currentPage, totalPages);
  const paginatedData = filteredData.slice((page - 1) * rowsPerPage, page * rowsPerPage);

  useEffect(() => {
    if (!isFullScreen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setIsFullScreen(false); };
    document.addEventListener('keydown', escape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', escape);
    };
  }, [isFullScreen]);

  const updateFilter = (index: number, changes: Partial<ColumnFilter>) => {
    setFilters(previous => previous.map((filter, i) => i === index ? { ...filter, ...changes } : filter));
    setCurrentPage(1);
  };
  const resetView = () => {
    setSearchQuery(''); setFilters([]); setSort(null); setHiddenColumns([]); setCurrentPage(1);
    setColumnQuery(''); setColumnPage(1);
  };
  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([createCsv(filteredData, visibleColumns)], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${name.replace(/[^a-zA-Z0-9_-]/g, '_')}_filtered.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className={isFullScreen ? 'fixed inset-0 z-50 bg-background p-4 overflow-auto' : 'w-full px-4 md:px-6 py-6'}>
      {data.length > 0 ? <>
        <div id="data-toolbar" className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Database className="h-4 w-4 text-muted-foreground" />
            <h1 className="font-semibold truncate max-w-[16rem]" title={name}>{name}</h1>
            <Badge variant="secondary">{data.length.toLocaleString()} rows</Badge>
            <Badge variant="secondary">{columns.length} columns</Badge>
          </div>
          <Button variant="outline" size="sm" onClick={() => setIsFullScreen(!isFullScreen)}>
            {isFullScreen ? <Minimize2 className="mr-2 h-4 w-4" /> : <Maximize2 className="mr-2 h-4 w-4" />}
            {isFullScreen ? 'Exit full screen' : 'Full screen'}
          </Button>
        </div>
        <DataQualityOverview quality={quality} rowCount={data.length} />
        <Card className="mb-4">
          <CardContent className="p-4 space-y-3">
            <div className="flex flex-wrap gap-2 items-center">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input aria-label="Search all columns" placeholder="Search all columns…" value={searchQuery}
                  onChange={event => { setSearchQuery(event.target.value); setCurrentPage(1); }} className="pl-8 h-9" />
              </div>
              <Button variant="outline" size="sm" disabled={!columns.length} onClick={() => {
                setFilters(previous => [...previous, { column: columns[0], mode: 'contains', value: '', min: '', max: '' }]);
                setCurrentPage(1);
              }}><Plus className="mr-1 h-4 w-4" />Add filter</Button>
              <Button variant="ghost" size="sm" onClick={resetView}>Reset view</Button>
              <Button variant="outline" size="sm" disabled={!filteredData.length || !visibleColumns.length} onClick={exportCsv}>
                <Download className="mr-2 h-4 w-4" />Export CSV ({filteredData.length.toLocaleString()} rows)
              </Button>
            </div>
            {filters.length > 0 && <p className="text-xs text-muted-foreground">Rows must match every filter. Numeric ranges include both endpoints.</p>}
            {filters.map((filter, index) => {
              const isNumeric = quality.columns.find(column => column.name === filter.column)?.type === 'Numeric';
              const categories = filter.mode === 'equals' && !isNumeric
                ? Array.from(new Set(data.map(row => row[filter.column]).filter(value => value != null).map(String))).slice(0, 100)
                : [];
              const invalidRange = filter.mode === 'range' && filter.min !== '' && filter.max !== '' && Number(filter.min) > Number(filter.max);
              return <div key={index} className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-muted-foreground">{index + 1}.</span>
                  <select aria-label={`Filter ${index + 1} column`} className={selectClass} value={filter.column}
                    onChange={event => updateFilter(index, { column: event.target.value, mode: 'contains', value: '', min: '', max: '' })}>
                    {columns.map(column => <option key={column} value={column}>{column}</option>)}
                  </select>
                  <select aria-label={`Filter ${index + 1} condition`} className={selectClass} value={filter.mode}
                    onChange={event => updateFilter(index, { mode: event.target.value as ColumnFilter['mode'], value: '', min: '', max: '' })}>
                    <option value="contains">Contains text</option><option value="equals">Equals</option>
                    {isNumeric && <option value="range">Numeric range</option>}
                    <option value="missing">Is missing</option><option value="present">Is not missing</option>
                  </select>
                  {filter.mode === 'range' ? <>
                    <Input type="number" step="any" aria-label={`Filter ${index + 1} minimum`} placeholder="Min (optional)" className="h-9 w-40" value={filter.min} onChange={event => updateFilter(index, { min: event.target.value })} />
                    <Input type="number" step="any" aria-label={`Filter ${index + 1} maximum`} placeholder="Max (optional)" className="h-9 w-40" value={filter.max} onChange={event => updateFilter(index, { max: event.target.value })} />
                  </> : (filter.mode === 'contains' || filter.mode === 'equals') && <>
                    <Input aria-label={`Filter ${index + 1} value`} placeholder="Value…" className="h-9 w-48" value={filter.value}
                      list={categories.length ? `filter-values-${index}` : undefined} onChange={event => updateFilter(index, { value: event.target.value })} />
                    {categories.length > 0 && <datalist id={`filter-values-${index}`}>{categories.map(value => <option key={value} value={value} />)}</datalist>}
                  </>}
                  <Button variant="ghost" size="sm" aria-label={`Remove filter ${index + 1}`} onClick={() => { setFilters(previous => previous.filter((_, i) => i !== index)); setCurrentPage(1); }}><X className="h-4 w-4" /></Button>
                </div>
                {invalidRange && <p role="alert" className="text-sm text-destructive">Minimum exceeds maximum. This filter matches no rows.</p>}
              </div>;
            })}
            <details>
              <summary className="text-sm cursor-pointer">Visible columns ({visibleColumns.length} of {columns.length})</summary>
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <Input aria-label="Search column names" placeholder="Search column names…" className="h-9 w-full sm:w-64" value={columnQuery}
                  onChange={event => { setColumnQuery(event.target.value); setColumnPage(1); }} />
                <Button variant="outline" size="sm" onClick={() => setHiddenColumns([])}>Show all</Button>
                <Button variant="outline" size="sm" disabled={!columnQuery.trim() || !matchingColumns.length}
                  onClick={() => setHiddenColumns(columns.filter(column => !matchingColumns.includes(column)))}>Show only matches</Button>
              </div>
              <fieldset className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-2 mt-3 max-h-60 overflow-auto">
                <legend className="sr-only">Choose columns to display and export</legend>
                {columnChoices.map(column => <label key={column} className="flex min-w-0 items-start gap-2 text-sm break-all">
                  <input type="checkbox" className="mt-1 shrink-0" checked={!hiddenColumns.includes(column)} disabled={visibleColumns.length === 1 && visibleColumns.includes(column)}
                    onChange={event => setHiddenColumns(previous => event.target.checked ? previous.filter(name => name !== column) : [...previous, column])} />{column}
                </label>)}
              </fieldset>
              {!matchingColumns.length && <p className="text-sm text-muted-foreground mt-3">No column names match your search.</p>}
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <span className="text-xs text-muted-foreground" role="status">{matchingColumns.length} matching columns · Page {activeColumnPage} of {columnPages}</span>
                <Button variant="outline" size="sm" aria-label="Previous column page" disabled={activeColumnPage <= 1}
                  onClick={() => setColumnPage(activeColumnPage - 1)}><ChevronLeft className="h-4 w-4" /></Button>
                <Button variant="outline" size="sm" aria-label="Next column page" disabled={activeColumnPage >= columnPages}
                  onClick={() => setColumnPage(activeColumnPage + 1)}><ChevronRight className="h-4 w-4" /></Button>
              </div>
              <p className="text-xs text-muted-foreground mt-2">Export includes visible columns and all matching rows in the current sort order. Search and filters also check hidden columns.</p>
            </details>
          </CardContent>
        </Card>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3" id="data-pagination-controls">
          <p className="text-sm text-muted-foreground" role="status">{filteredData.length.toLocaleString()} of {data.length.toLocaleString()} rows · {visibleColumns.length} visible columns{sort && ` · Sorted by ${sort.column} (${sort.direction === 'asc' ? 'ascending' : 'descending'})`}</p>
          <div className="flex flex-wrap gap-2 items-center">
            <label className="text-sm flex items-center gap-2">Rows per page
              <select className={selectClass} value={rowsPerPage} onChange={event => { setRowsPerPage(Number(event.target.value)); setCurrentPage(1); }}>
                {[15, 25, 50, 100].map(count => <option key={count} value={count}>{count}</option>)}
              </select>
            </label>
            <Button variant="outline" size="sm" aria-label="Previous page" disabled={page <= 1} onClick={() => setCurrentPage(page - 1)}><ChevronLeft className="h-4 w-4" /></Button>
            <span className="text-sm">{page} / {totalPages}</span>
            <Button variant="outline" size="sm" aria-label="Next page" disabled={page >= totalPages} onClick={() => setCurrentPage(page + 1)}><ChevronRight className="h-4 w-4" /></Button>
          </div>
        </div>
        <div id="data-table-view">
          <DataTable paginatedData={paginatedData} columns={visibleColumns} profiles={quality.columns} searchQuery={searchQuery}
            totalRows={filteredData.length} currentPage={page} rowsPerPage={rowsPerPage} sort={sort}
            onSort={column => {
              setSort(previous => previous?.column === column ? previous.direction === 'asc' ? { column, direction: 'desc' } : null : { column, direction: 'asc' });
              setCurrentPage(1);
            }} />
        </div>
      </> : <Card><CardContent className="p-10 text-center text-muted-foreground">
        <h1 className="font-medium text-foreground mb-2">No data loaded</h1>
        <p>Select a dataset from the Generate sub-tab (under Basic) to explore its rows and data quality.</p>
        {name !== 'Dataset' && <p className="mt-2">{name} contains no loaded rows to inspect.</p>}
      </CardContent></Card>}
    </div>
  );
};
export default DataTab;
