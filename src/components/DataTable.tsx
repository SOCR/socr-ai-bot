import React from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Card, CardContent } from '@/components/ui/card';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ColumnProfile, DataRow, SortOrder, cellText, isMissing } from '@/lib/dataExplorer';

interface DataTableProps {
  paginatedData: DataRow[];
  columns: string[];
  profiles: ColumnProfile[];
  searchQuery?: string;
  totalRows: number;
  currentPage: number;
  rowsPerPage: number;
  sort: SortOrder | null;
  onSort: (column: string) => void;
}

const DataTable = ({ paginatedData, columns, profiles, searchQuery = '', totalRows,
  currentPage, rowsPerPage, sort, onSort }: DataTableProps) => {
  const query = searchQuery.trim();
  const highlightText = (text: string) => {
    if (!query) return text;
    // Escape all regex metacharacters so arbitrary searches are literal and safe.
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return text.split(new RegExp(`(${escaped})`, 'gi')).map((part, i) =>
      part.toLowerCase() === query.toLowerCase()
        ? <mark key={i} className="bg-yellow-200 dark:bg-yellow-800 text-inherit rounded-sm">{part}</mark> : part);
  };
  const startRow = totalRows ? (currentPage - 1) * rowsPerPage + 1 : 0;
  const endRow = totalRows ? startRow + paginatedData.length - 1 : 0;
  return (
    <Card className="overflow-hidden">
      <CardContent className="p-0 overflow-auto max-h-[65vh]">
        <Table>
          <caption className="sr-only">Dataset explorer. Activate a column heading to cycle ascending, descending, and original row order.</caption>
          <TableHeader className="sticky top-0 z-10 bg-background shadow-sm">
            <TableRow>{columns.map(column => {
              const numeric = profiles.find(profile => profile.name === column)?.type === 'Numeric';
              const active = sort?.column === column;
              const Icon = active ? sort.direction === 'asc' ? ArrowUp : ArrowDown : ArrowUpDown;
              return <TableHead key={column} scope="col" aria-sort={active ? sort.direction === 'asc' ? 'ascending' : 'descending' : 'none'} className={cn('px-3 whitespace-nowrap', numeric && 'text-right')}>
                <button className={cn('inline-flex items-center gap-2 py-3 font-semibold text-xs focus-visible:outline focus-visible:outline-2 rounded', numeric && 'justify-end w-full')}
                  onClick={() => onSort(column)} aria-label={`Sort by ${column}${active ? `, currently ${sort.direction === 'asc' ? 'ascending' : 'descending'}` : ''}`}>
                  {column}<Icon aria-hidden="true" className="h-3 w-3 shrink-0" />
                </button>
              </TableHead>;
            })}</TableRow>
          </TableHeader>
          <TableBody>
            {paginatedData.length === 0 ? <TableRow><TableCell colSpan={Math.max(1, columns.length)} className="text-center py-12 text-muted-foreground">No rows match your search and filters. Try adjusting them or reset the view.</TableCell></TableRow> :
              paginatedData.map((row, rowIndex) => <TableRow key={rowIndex} className={rowIndex % 2 === 1 ? 'bg-muted/30' : undefined}>
                {columns.map(column => {
                  const value = row[column];
                  const text = cellText(value);
                  const numeric = profiles.find(profile => profile.name === column)?.type === 'Numeric';
                  return <TableCell key={column} className={cn('px-3 py-2 text-sm', numeric ? 'text-right tabular-nums' : 'max-w-[280px] truncate')} title={text}>
                    {isMissing(value) ? <span className="text-muted-foreground italic" aria-label="Missing value">Missing</span> : highlightText(text)}
                  </TableCell>;
                })}
              </TableRow>)}
          </TableBody>
        </Table>
      </CardContent>
      <div className="border-t px-3 py-2 text-xs text-muted-foreground">Rows {startRow}–{endRow} of {totalRows.toLocaleString()} matching</div>
    </Card>
  );
};
export default DataTable;
