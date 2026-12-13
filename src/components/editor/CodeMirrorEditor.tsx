import React, { useEffect, useRef, useState } from 'react';
import { Annotation, Compartment, EditorState, Transaction, type Extension, type TransactionSpec } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLineGutter, highlightSpecialChars } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { oneDark } from '@codemirror/theme-one-dark';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { useTheme } from '../../context/ThemeContext';

interface CodeMirrorEditorProps {
  value: string;
  onChange?: (val: string) => void;
  language?: string;
  readOnly?: boolean;
  onSave?: () => void;
  className?: string;
}

/**
 * The theme-dependent editor extensions: the gutter colours, plus One Dark in the dark theme. The
 * editor holds them in a Compartment and swaps them with `compartment.reconfigure(...)` when the app
 * theme changes, so the same view keeps its document, selection and undo history.
 *
 * Line numbers (13px) stay at or above 4.5:1:
 * - light: slate-500 on slate-50 (4.55:1) and slate-900 on slate-200 on the active line (14.5:1),
 *   the colours of the upstream light editor (89bf44d); CodeMirror's default active-line gutter
 *   (#e2f2ff) would otherwise show through;
 * - dark: One Dark's gutter backgrounds (#282c34, active line #2c313a) with slate-400 numbers
 *   (5.5:1 and 5.1:1) instead of One Dark's #7d8799 (3.9:1). This theme is listed before One Dark
 *   because, at equal specificity, CodeMirror gives the extension that comes first precedence.
 */
export function editorTheme(light: boolean): Extension {
  if (light)
    return EditorView.theme({
      '.cm-gutters': { backgroundColor: '#f8fafc', color: '#64748b', borderRight: '1px solid #e2e8f0' },
      '.cm-activeLineGutter': { backgroundColor: '#e2e8f0', color: '#0f172a' },
    });
  return [EditorView.theme({ '.cm-gutters': { color: '#94a3b8' } }), oneDark];
}

/** The transaction spec that switches an existing editor to the given theme in place. */
export const themeSwitch = (compartment: Compartment, light: boolean) => ({
  effects: compartment.reconfigure(editorTheme(light)),
});

/**
 * Marks the transaction that loads the parent's `value` into an existing view (another file of the
 * same language, or a refreshed file). It is not an edit by the person, so it is not reported
 * through `onChange`: otherwise opening a file would read as "Unsaved changes".
 */
export const externalSync = Annotation.define<boolean>();

/**
 * The transaction that loads the parent's `value` over the editor's `current` text: marked as an
 * external sync, and kept out of the undo history (Transaction.addToHistory false), so Ctrl+Z after
 * opening another file never brings back the previous file's text.
 */
export const externalSyncSpec = (current: string, value: string): TransactionSpec => ({
  changes: { from: 0, to: current.length, insert: value },
  annotations: [externalSync.of(true), Transaction.addToHistory.of(false)],
});

/** Whether these transactions change the document by the person's own editing (not an external sync). */
export const isUserEdit = (transactions: readonly Transaction[]) =>
  transactions.some((transaction) => transaction.docChanged) &&
  !transactions.some((transaction) => transaction.annotation(externalSync));

export const CodeMirrorEditor: React.FC<CodeMirrorEditorProps> = ({
  value,
  onChange,
  language = 'python',
  readOnly = false,
  onSave,
  className = '',
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const { theme } = useTheme();
  const light = theme === 'light';
  // One compartment per editor instance holds the theme, so a theme change never rebuilds the view.
  const [themeCompartment] = useState(() => new Compartment());
  const appliedLight = useRef(light);

  // Helper to determine language extension
  const getLanguageExtension = (lang: string) => {
    switch (lang.toLowerCase()) {
      case 'js':
      case 'javascript':
      case 'ts':
      case 'typescript':
      case 'json':
        return javascript({ typescript: true });
      case 'py':
      case 'python':
        return python();
      case 'html':
        return html();
      case 'css':
        return css();
      default:
        return python();
    }
  };

  useEffect(() => {
    if (!editorRef.current) return;

    // Custom save keybinding
    const saveKeymap = keymap.of([
      {
        key: 'Mod-s',
        run: () => {
          if (onSave) onSave();
          return true;
        },
      },
    ]);

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        saveKeymap,
        getLanguageExtension(language),
        // Uses the theme current at (re)creation; later theme changes go through the compartment.
        themeCompartment.of(editorTheme(light)),
        EditorView.editable.of(!readOnly),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && onChange && isUserEdit(update.transactions)) {
            onChange(update.state.doc.toString());
          }
        }),
        EditorView.theme({
          '&': {
            height: '100%',
            fontSize: '13px',
          },
          // The app's self-hosted mono (src/main.tsx), which keeps 0/O and 1/l/I apart. It goes on
          // .cm-scroller: CodeMirror's base theme sets `font-family: monospace` there, which would
          // otherwise win over a font set on the editor wrapper (Courier New on Windows).
          '.cm-scroller': {
            overflow: 'auto',
            fontFamily: '"Atkinson Hyperlegible Mono Variable", ui-monospace, "Cascadia Mono", Consolas, monospace',
          },
          // The focus colour of the theme (brand-400): 7.8:1 on the light editor, 4.3:1 on One Dark.
          '&.cm-focused .cm-cursor': {
            borderLeftColor: 'rgb(var(--c-brand-400))',
          },
        }),
      ],
    });

    const view = new EditorView({
      state,
      parent: editorRef.current,
    });

    viewRef.current = view;
    appliedLight.current = light;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // The theme is deliberately not a dependency: rebuilding would drop undo history and selection.
  }, [language, readOnly]);

  // Switch the theme of the existing view in place.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || appliedLight.current === light) return;
    view.dispatch(themeSwitch(themeCompartment, light));
    appliedLight.current = light;
  }, [light, themeCompartment]);

  // Sync external document changes
  useEffect(() => {
    if (viewRef.current) {
      const currentValue = viewRef.current.state.doc.toString();
      if (value !== currentValue) viewRef.current.dispatch(externalSyncSpec(currentValue, value));
    }
  }, [value]);

  return (
    <div
      ref={editorRef}
      className={`h-full w-full overflow-hidden bg-surface-950 font-mono rounded-lg border border-surface-800 ${className}`}
    />
  );
};
