import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { splitAnalysisOutput } from '@/lib/analysisOutput';

// Render generated content as text or safe Markdown, never raw HTML.
export default function AnalysisOutput({ output }: { output: string }) {
  const blocks = splitAnalysisOutput(output);
  if (!blocks.length) return <p className="py-4 text-sm text-muted-foreground">No text output was returned. Check the visualization or R code for this analysis.</p>;
  return <div className="analysis-output min-w-0 space-y-5 text-sm leading-7 text-foreground">
    {blocks.map((block, index) => block.type === 'console' ?
      <pre key={index} aria-label="Statistical output" className="max-w-full overflow-x-auto rounded-lg border bg-muted/40 p-4 font-mono text-xs leading-6 tabular-nums whitespace-pre">{block.text}</pre> :
      <ReactMarkdown key={index} remarkPlugins={[remarkGfm]} components={{
        h1: ({ children }) => <h3 className="mb-3 mt-6 border-b pb-2 text-lg font-semibold first:mt-0">{children}</h3>,
        h2: ({ children }) => <h3 className="mb-3 mt-6 border-b pb-2 text-lg font-semibold first:mt-0">{children}</h3>,
        h3: ({ children }) => <h4 className="mb-2 mt-4 text-base font-semibold">{children}</h4>,
        h4: ({ children }) => <h5 className="mb-2 mt-3 font-semibold">{children}</h5>,
        p: ({ children }) => <p className="my-3 whitespace-pre-line break-words">{children}</p>,
        ul: ({ children }) => <ul className="my-3 list-disc space-y-2 pl-5">{children}</ul>,
        ol: ({ children, start }) => <ol start={start} className="my-3 list-decimal space-y-2 pl-5">{children}</ol>,
        table: ({ children }) => <div className="my-4 max-w-full overflow-x-auto rounded-lg border"><table className="w-full border-collapse text-sm tabular-nums">{children}</table></div>,
        thead: ({ children }) => <thead className="bg-muted text-foreground">{children}</thead>,
        th: ({ children, style }) => <th scope="col" style={style} className="whitespace-nowrap border-b px-4 py-3 text-left font-semibold">{children}</th>,
        tr: ({ children }) => <tr className="border-b last:border-0 even:bg-muted/30">{children}</tr>,
        td: ({ children, style }) => <td style={style} className="px-4 py-3 align-top">{children}</td>,
        pre: ({ children }) => <pre className="my-4 max-w-full overflow-x-auto rounded-lg border bg-muted/40 p-4 font-mono text-xs leading-6 whitespace-pre">{children}</pre>,
        code: ({ children }) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">{children}</code>,
        blockquote: ({ children }) => <blockquote className="my-4 rounded-r-md border-l-4 border-socr-blue bg-blue-50/50 px-4 py-1 dark:bg-blue-950/20">{children}</blockquote>,
        a: ({ children, href }) => <a href={href} target="_blank" rel="noopener noreferrer" className="text-socr-blue underline underline-offset-2 dark:text-socr-lightblue">{children}</a>,
      }}>{block.text}</ReactMarkdown>)}
  </div>;
}
