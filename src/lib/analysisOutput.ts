export interface OutputBlock { type: 'markdown' | 'console'; text: string }

// Preserve aligned R output and values; blank lines inside fences stay intact.
export function splitAnalysisOutput(output: string): OutputBlock[] {
  const paragraphs: string[] = [];
  let lines: string[] = [];
  let fence = '';
  const flush = () => { if (lines.some(line => line.trim())) paragraphs.push(lines.join('\n')); lines = []; };
  for (const line of output.replace(/\r\n?/g, '\n').split('\n')) {
    if (!fence && /^#{1,6}\s/.test(line)) { flush(); paragraphs.push(line); continue; }
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker && !fence) fence = marker;
    else if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = '';
    if (!line.trim() && !fence) flush();
    else lines.push(line);
  }
  flush();
  return paragraphs.map(text => {
    const markdown = /^(?:#{1,6}\s|\s*```|\s*~~~|\s*[-*+]\s|\s*\d+\.\s|>\s)/m.test(text) ||
      /^\s*\|?.+\|.+\n\s*\|?\s*:?-{3,}/m.test(text);
    const console = /^\s*\[\d+\]|^\s*(?:Call|Coefficients|Residuals|Signif\. codes|data|alternative hypothesis|sample estimates):|^\s*(?:Min\.|1st Qu\.|Median|Mean|3rd Qu\.|Max\.)/m.test(text) ||
      /\S[ \t]{2,}\S/.test(text) || /^\s+\S/m.test(text);
    return { type: markdown || !console ? 'markdown' : 'console', text };
  });
}
