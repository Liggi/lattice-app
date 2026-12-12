/** A fence's language as a reader would name it: `ts` is TypeScript, `sh` is Shell. */
const NAMES: Record<string, string> = {
  ts: 'TypeScript', typescript: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript', tsx: 'TSX',
  js: 'JavaScript', javascript: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', jsx: 'JSX',
  py: 'Python', python: 'Python', rb: 'Ruby', ruby: 'Ruby', rs: 'Rust', rust: 'Rust', go: 'Go',
  java: 'Java', kt: 'Kotlin', kotlin: 'Kotlin', swift: 'Swift', c: 'C', cpp: 'C++', cs: 'C#', csharp: 'C#', php: 'PHP',
  sh: 'Shell', shell: 'Shell', bash: 'Bash', zsh: 'Zsh', fish: 'Fish', powershell: 'PowerShell', ps1: 'PowerShell',
  json: 'JSON', jsonc: 'JSON', json5: 'JSON', jsonl: 'JSON Lines', yaml: 'YAML', yml: 'YAML', toml: 'TOML', ini: 'INI', xml: 'XML',
  html: 'HTML', css: 'CSS', scss: 'SCSS', svg: 'SVG', md: 'Markdown', markdown: 'Markdown', mdx: 'MDX',
  sql: 'SQL', graphql: 'GraphQL', diff: 'Diff', dockerfile: 'Dockerfile', docker: 'Dockerfile', makefile: 'Makefile',
  text: 'Plain text', txt: 'Plain text', plaintext: 'Plain text', tex: 'LaTeX', latex: 'LaTeX',
};

export function languageName(language: string): string {
  const key = language.toLowerCase();
  return NAMES[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}
