import React, { useContext, useState, useEffect, useMemo } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { codeToHtml } from 'shiki';
import { cn } from "@/web/chat/lib/utils";
import { CodeCopyButton } from '../MessageList/CodeCopyButton';
import { MAX_COLLAPSED_LINES } from './max-collapsed-lines';
import { languageName } from './language-names';
import { PageMode } from './page-mode';
import '../shared/carve/carve.css';

interface CodeHighlightProps {
  code: string;
  language: string;
  showLineNumbers?: boolean;
  /**
   * The block is drawn by its own outline (the default). Its top-right corner
   * is then cut away around the label, and the outline follows the cut. Pass
   * false for a block that sits bare on a card: the label keeps its place,
   * with nothing to cut.
   */
  outlined?: boolean;
  className?: string;
}

/**
 * A highlighted code block. Its language, a copy button and, on a long block,
 * an expand button sit quietly in the top-right corner; there is no header
 * bar. The first line gives way to that corner (carve.css), so no code runs
 * under it at any width.
 */
export const CodeHighlight: React.FC<CodeHighlightProps> = ({
  code,
  language,
  showLineNumbers: _showLineNumbers = false,
  outlined = true,
  className = '',
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const mode = useContext(PageMode) ?? 'dark';
  const [html, setHtml] = useState<string | null>(null);

  const lines = useMemo(() => code.trimEnd().split('\n'), [code]);
  const totalLines = lines.length;
  const shouldShowExpandButton = totalLines > MAX_COLLAPSED_LINES;

  const displayCode = isExpanded ? code.trimEnd() : lines.slice(0, MAX_COLLAPSED_LINES).join('\n');
  const hiddenLinesCount = totalLines - MAX_COLLAPSED_LINES;
  const label = languageName(language);

  useEffect(() => {
    codeToHtml(displayCode, {
      lang: language,
      theme: mode === 'light' ? 'github-light-default' : 'github-dark-default',
    }).then(setHtml).catch(() => {
      setHtml(null);
    });
  }, [displayCode, language, mode]);

  return (
    <div
      className={cn('lattice-carve lattice-code overflow-hidden bg-bg', className)}
      data-carve={outlined ? 'top-right' : undefined}
      style={{
        '--code-label-ch': label.length,
        '--code-buttons': shouldShowExpandButton ? 2 : 1,
        // A tab is drawn eight columns wide.
        '--code-first-ch': lines[0].replace(/\t/g, '        ').length,
      } as React.CSSProperties}
    >
      <div className="lattice-carve__ring" aria-hidden="true" />
      <div className="lattice-carve__fill" aria-hidden="true" />
      <div className="lattice-carve__badge lattice-code__badge" data-testid="code-label">
        <span>{label}</span>
        <CodeCopyButton text={code.trimEnd()} inline />
        {shouldShowExpandButton && (
          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            aria-label={isExpanded ? "Show fewer lines" : "Show all lines"}
          >
            {isExpanded ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
          </button>
        )}
      </div>

      {html ? (
        <div
          className="[&_pre]:!bg-transparent [&_pre]:!border-0 [&_pre]:!rounded-none [&_pre]:m-0 [&_pre]:px-3.5 [&_pre]:py-3 [&_pre]:text-xs [&_pre]:leading-relaxed [&_pre]:overflow-x-auto [&_code]:!bg-transparent"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      ) : (
        <pre className="px-3.5 py-3 text-xs text-fg-2 whitespace-pre-wrap leading-relaxed overflow-x-auto font-mono m-0 border-0 rounded-none">
          {displayCode}
        </pre>
      )}

      {!isExpanded && shouldShowExpandButton && (
        <div className="text-center text-xs text-fg-3 py-1.5 border-t border-line font-sans">
          +{hiddenLinesCount} more lines
        </div>
      )}
    </div>
  );
};
