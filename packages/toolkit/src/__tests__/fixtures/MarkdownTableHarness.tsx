import '../../styles/markdown-table.css';
import { MarkdownTable } from '../../components/MarkdownTable/MarkdownTable';

/** A table in a column `width` pixels wide: sentences, or short values only. */
export function MarkdownTableHarness({ width, prose }: { width: number; prose: boolean }) {
  const columns = prose ? ['Step', 'What happened', 'Why it matters', 'What comes next'] : ['Run', 'p50', 'p90', 'p99', 'Errors', 'Retries', 'Region', 'Model'];
  const row = (i: number) => prose
    ? [`Step ${i}`, 'The worker read the brief and ran the whole check suite in a clean worktree', 'Nothing reaches main until the branch is green and reviewed', 'The publish waits for a go-ahead and a second factor from the owner']
    : [`run-${i}`, '120ms', '340ms', '910ms', '0', '2', 'europe-west2', 'opus-5-5'];
  return (
    <div style={{ width }}>
      <MarkdownTable>
        <thead><tr>{columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{[1, 2].map((i) => <tr key={i}>{row(i).map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody>
      </MarkdownTable>
    </div>
  );
}
