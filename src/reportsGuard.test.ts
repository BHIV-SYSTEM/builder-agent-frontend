// Stage 2 part 3, frontend S-9.1 AC-2 (ARCHITECTURE.md A-19, REQ-36, INV-8, contract 6.13; Amendment
// B-8 and B-10): every file under src/components/reports/ is free of the pass colour's markers, comments,
// identifiers and imports included (the terminal folder's rule, src/terminal.test.ts), and none sets
// inner HTML, so model and file text always render as inert text.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const folder = fileURLToPath(new URL('./components/reports/', import.meta.url));
const filesUnder = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? filesUnder(join(dir, name)) : [join(dir, name)]));
const files = filesUnder(folder);
const nameOf = (file: string) => relative(folder, file).replace(/\\/g, '/');
/** The pass colour's markers, in any case: the success tone, Tailwind's emerald and green, and the two hex shades. */
const GREEN = /success|emerald|green|#14532d|#bbf7d0/i;
// Built from parts, so this guard's own pattern is not the word it looks for.
const INNER_HTML = ['dangerously', 'Set', 'Inner', 'HTML'].join('');

describe('src/components/reports: amber or neutral only, and inert text (S-9.1 AC-2)', () => {
  it('holds the report texts, the report view and the Checks panel', () => {
    expect(files.map(nameOf)).toEqual(expect.arrayContaining(['reportText.ts', 'ReportView.tsx', 'ChecksPanel.tsx']));
  });

  it('has no marker of the pass colour in any file, comments included', () => {
    const offenders = files.flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .map((line, index) => ({ line, at: `${nameOf(file)}:${index + 1}` }))
        .filter(({ line }) => GREEN.test(line))
        .map(({ at, line }) => `${at}: ${line.trim().slice(0, 140)}`),
    );
    expect(offenders).toEqual([]);
  });

  it('sets no inner HTML in any file', () => {
    expect(files.filter((file) => readFileSync(file, 'utf8').includes(INNER_HTML)).map(nameOf)).toEqual([]);
  });

  it('recognises each marker in any case, and lets the folder’s own words through', () => {
    for (const sample of ['success', 'toneText.success', 'onSuccess', 'text-emerald-300', 'bg-green-500', 'Green', '#14532d', '#BBF7D0'])
      expect(GREEN.test(sample)).toBe(true);
    for (const sample of ['amber or neutral only (INV-8)', 'toneText.warning', 'chipTone.neutral', 'border-rose-800'])
      expect(GREEN.test(sample)).toBe(false);
  });
});
