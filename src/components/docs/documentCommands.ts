import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

/*
 * The `ui` commands /docx, /pdf, /ocr and /html (WS7 step 1b; deviation D1: no agent runtime yet).
 * They run in the browser: a page that has document tools registers itself as the target while it
 * is mounted (a task page: its Documents tab; the Code Editor: its document actions), and a command
 * from the task command bar or the palette acts on that page. Anywhere else they are refused
 * locally. A prompt after them is never sent anywhere until the agent runtime exists.
 */

export const DOCUMENT_COMMANDS = ['docx', 'pdf', 'ocr', 'html'] as const;
export type DocumentCommand = (typeof DOCUMENT_COMMANDS)[number];
export const isDocumentCommand = (name: string): name is DocumentCommand =>
  (DOCUMENT_COMMANDS as readonly string[]).includes(name);

/** Shown whenever a prompt follows a document command (exact; the contract's note). Nothing is sent. */
export const DOCUMENT_PROMPT_NOTE = 'Document prompts need the agent runtime (WS0). Use the buttons for now.';

/** Why a document command cannot act on this page (the palette shows it beside its disabled Run). */
export const documentCommandPlace = (name: string) =>
  `/${name} works on a task page (its Documents tab) or in the Code Editor.`;

/** A document command typed where no page handles it (for example the Builder Workspace box). */
export const documentCommandRefusal = (name: string, prompt = '') =>
  `${documentCommandPlace(name)} Nothing was sent.${prompt.trim() ? ` ${DOCUMENT_PROMPT_NOTE}` : ''}`;

/** The filters of the task Documents panel (contract 7; the commands set them). */
export type DocumentFilter = 'all' | 'pdf' | 'docx' | 'images' | 'images_pdfs' | 'html';
export const DOCUMENT_FILTERS: [DocumentFilter, string][] = [
  ['all', 'All'],
  ['pdf', 'PDF'],
  ['docx', 'DOCX'],
  ['images', 'Images'],
  ['images_pdfs', 'Images and PDFs'],
  ['html', 'HTML'],
];
/** /docx shows DOCX, /pdf PDF, /ocr images and PDFs (what OCR reads), /html HTML. */
export const COMMAND_FILTERS: Record<DocumentCommand, DocumentFilter> = {
  docx: 'docx',
  pdf: 'pdf',
  ocr: 'images_pdfs',
  html: 'html',
};

/** The task Documents panel's heading, where the commands move focus on a task page. */
export const DOCUMENTS_HEADING_ID = 'documents-title';

export type DocumentTargetKind = 'task' | 'editor';
interface Target {
  kind: DocumentTargetKind;
  handle: (name: DocumentCommand) => void;
}

let targets: Target[] = [];
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

/** Registers a page as the target of document commands; returns the unregister. The newest wins. */
export function registerDocumentTarget(kind: DocumentTargetKind, handle: (name: DocumentCommand) => void): () => void {
  const target: Target = { kind, handle };
  targets = [...targets, target];
  notify();
  return () => {
    targets = targets.filter((item) => item !== target);
    notify();
  };
}

/** The kind of page that handles document commands now, or null (they are refused there). */
export const currentDocumentTarget = (): DocumentTargetKind | null =>
  targets.length ? targets[targets.length - 1].kind : null;

/** Hands a document command to the current page; returns the page kind, or null when none handles it. */
export function runDocumentCommand(name: DocumentCommand): DocumentTargetKind | null {
  const target = targets[targets.length - 1];
  if (!target) return null;
  target.handle(name);
  return target.kind;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The current target, kept up to date as pages mount and unmount. */
export function useDocumentTarget(): DocumentTargetKind | null {
  return useSyncExternalStore(subscribe, currentDocumentTarget, currentDocumentTarget);
}

/** Makes the calling page the target of document commands while it is mounted (and `enabled`). */
export function useDocumentCommands(kind: DocumentTargetKind, handle: (name: DocumentCommand) => void, enabled = true) {
  const latest = useRef(handle);
  latest.current = handle;
  useEffect(() => {
    if (!enabled) return;
    return registerDocumentTarget(kind, (name) => latest.current(name));
  }, [kind, enabled]);
}

/**
 * A task page as the target of the document commands: each one selects the Documents tab (`open`),
 * sets the panel's type filter (/docx DOCX, /pdf PDF, /ocr Images and PDFs, /html HTML) and moves
 * focus to the panel heading. Returns the filter the page passes to its Documents panel.
 */
export function useTaskDocumentCommands(open: () => void, enabled = true) {
  const [filter, setFilter] = useState<DocumentFilter>('all');
  useDocumentCommands(
    'task',
    (name) => {
      open();
      setFilter(COMMAND_FILTERS[name]);
      focusWhenReady(DOCUMENTS_HEADING_ID);
    },
    enabled,
  );
  return { filter, setFilter };
}

/**
 * Moves keyboard focus to an element once it exists and can take focus (a tab switch or a closing
 * dialog renders first; a kept-mounted panel is hidden until its tab shows), trying for about a
 * third of a second. Nothing happens without a DOM.
 */
export function focusWhenReady(id: string, tries = 20) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const attempt = (left: number) => {
    const element = document.getElementById(id);
    if (element && !element.closest('[inert]')) {
      element.focus();
      // A hidden element does not take focus: try again after the next render.
      if (document.activeElement === element) return;
    }
    if (left > 0) window.setTimeout(() => attempt(left - 1), 16);
  };
  attempt(tries);
}

export interface DocumentInputMessage {
  kind: 'notice' | 'error';
  text: string;
}

/**
 * A document command typed in a message box (the task command bar): the current page acts on it;
 * with a prompt, the note says prompts are not sent. Returns whether the box may be cleared (a
 * prompt stays in the box, since it was not used).
 */
export function handleDocumentInput(
  name: DocumentCommand,
  prompt: string,
  report: (message: DocumentInputMessage | null) => void,
): boolean {
  if (!runDocumentCommand(name)) {
    report({ kind: 'error', text: documentCommandRefusal(name, prompt) });
    return false;
  }
  if (prompt.trim()) {
    report({ kind: 'notice', text: DOCUMENT_PROMPT_NOTE });
    return false;
  }
  report(null);
  return true;
}
