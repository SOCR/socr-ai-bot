import type { DataRow } from './dataExplorer';

export interface UploadedDataset {
  name: string;
  rows: number;
  columns: number;
  data: DataRow[];
}

// Read records without splitting quoted delimiters, escaped quotes, or newlines.
export function parseDelimitedData(text: string, delimiter: ',' | '\t'): DataRow[] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let quoted = false;
  let closedQuote = false;
  let hasContent = false;
  const input = text.replace(/^\uFEFF/, '');
  const finishField = () => { record.push(field); field = ''; closedQuote = false; };
  const finishRecord = () => {
    finishField();
    if (hasContent) records.push(record);
    record = []; hasContent = false;
  };
  for (let index = 0; index < input.length; index++) {
    const character = input[index];
    if (quoted) {
      if (character === '"') {
        if (input[index + 1] === '"') { field += '"'; index++; }
        else { quoted = false; closedQuote = true; }
      } else field += character;
    } else if (character === delimiter) {
      hasContent = true;
      finishField();
    } else if (character === '\r' || character === '\n') {
      if (character === '\r' && input[index + 1] === '\n') index++;
      finishRecord();
    } else if (character === '"' && field === '' && !closedQuote) {
      quoted = true; hasContent = true;
    } else {
      if (closedQuote || character === '"') throw new Error('Invalid quotes in the data file.');
      field += character;
      if (character.trim()) hasContent = true;
    }
  }
  if (quoted) throw new Error('A quoted field is missing its closing quote.');
  finishRecord();
  const headers = records.shift()?.map(header => header.trim());
  if (!headers?.length || headers.some(header => !header)) throw new Error('Every column must have a header.');
  if (new Set(headers).size !== headers.length) throw new Error('Column headers must be unique.');
  if (!records.length) throw new Error('The file contains no data rows.');
  for (const [index, cells] of records.entries()) {
    if (cells.length !== headers.length) {
      throw new Error(`Data row ${index + 1} has ${cells.length} fields; expected ${headers.length}.`);
    }
  }
  // Infer numeric columns together so mixed text and identifiers retain their values.
  const numericColumns = headers.map((_, index) => {
    const values = records.map(cells => cells[index].trim()).filter(Boolean);
    return values.length > 0 && values.every(value =>
      /^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(value) && Number.isFinite(Number(value)));
  });
  return records.map(cells => Object.fromEntries(headers.map((header, index) => [
    header, cells[index].trim() === '' ? null : numericColumns[index] ? Number(cells[index]) : cells[index],
  ])));
}

export async function readDataFile(file: Pick<File, 'name' | 'size' | 'text'>): Promise<UploadedDataset> {
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension !== 'csv' && extension !== 'tsv') {
    throw new Error('Please upload a CSV or TSV file. Export Excel workbooks as CSV first.');
  }
  if (file.size > 10 * 1024 * 1024) throw new Error('Please upload a file smaller than 10MB.');
  const data = parseDelimitedData(await file.text(), extension === 'tsv' ? '\t' : ',');
  return { name: file.name, rows: data.length, columns: Object.keys(data[0]).length, data };
}
