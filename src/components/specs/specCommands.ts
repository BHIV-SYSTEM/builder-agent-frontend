import { useEffect, useRef, useSyncExternalStore } from 'react';
import { focusWhenReady } from '../docs/documentCommands';

/*
 * The `ui` commands /triage, /spec and /stories (WS15 step A, architecture A-14 and A-16; REQ-31).
 * They run in the browser, like the document commands (src/components/docs/documentCommands.ts): a
 * task page registers itself as their target while it is mounted, and a command from the task
 * command bar, the palette or a message box opens that task's Spec tab and moves focus to its
 * heading. Anywhere else they are refused with "Open a task first." They never send a prompt: text
 * typed after them is not sent anywhere, not to the model and not to the command API.
 */

export const SPEC_COMMANDS = ['triage', 'spec', 'stories'] as const;
export type SpecCommand = (typeof SPEC_COMMANDS)[number];
export const isSpecCommand = (name: string): name is SpecCommand => (SPEC_COMMANDS as readonly string[]).includes(name);

/** Why a spec command cannot act here: no task page is open (exact, architecture A-16). */
export const SPEC_COMMAND_REFUSAL = 'Open a task first.';

/** Shown when text follows a spec command: it was not sent anywhere. */
export const SPEC_PROMPT_NOTE =
  'The spec commands open the Spec tab and never send a prompt: the text after the command was not sent anywhere.';

/** What a spec command does, beside its Run button in the palette. */
export const SPEC_COMMAND_NOTE = "Runs in your browser: it opens this task's Spec tab and never sends a prompt.";

/** A spec command typed where no task page handles it (for example the Builder Workspace box). */
export const specCommandRefusal = (prompt = '') =>
  `${SPEC_COMMAND_REFUSAL}${prompt.trim() ? ` ${SPEC_PROMPT_NOTE}` : ''}`;

interface Target {
  handle: (name: SpecCommand) => void;
}

let targets: Target[] = [];
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

/** Registers a task page as the target of the spec commands; returns the unregister. The newest wins. */
export function registerSpecTarget(handle: (name: SpecCommand) => void): () => void {
  const target: Target = { handle };
  targets = [...targets, target];
  notify();
  return () => {
    targets = targets.filter((item) => item !== target);
    notify();
  };
}

/** Whether a task page handles the spec commands now (they are refused elsewhere). */
export const hasSpecTarget = (): boolean => targets.length > 0;

/** Hands a spec command to the current task page; false when no task page is open. Sends nothing. */
export function runSpecCommand(name: SpecCommand): boolean {
  const target = targets[targets.length - 1];
  if (!target) return false;
  target.handle(name);
  return true;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Whether a task page handles the spec commands, kept up to date as pages mount and unmount. */
export function useSpecTarget(): boolean {
  return useSyncExternalStore(subscribe, hasSpecTarget, hasSpecTarget);
}

/**
 * A task page as the target of /triage, /spec and /stories while it is mounted (and `enabled`):
 * each one selects the Spec tab (`open`) and moves focus to the Spec heading (`headingId`).
 */
export function useTaskSpecCommands(open: () => void, headingId: string, enabled = true) {
  const latest = useRef({ open, headingId });
  latest.current = { open, headingId };
  useEffect(() => {
    if (!enabled) return;
    return registerSpecTarget(() => {
      latest.current.open();
      focusWhenReady(latest.current.headingId);
    });
  }, [enabled]);
}

export interface SpecInputMessage {
  kind: 'notice' | 'error';
  text: string;
}

/**
 * A spec command typed in a message box: the open task page shows its Spec tab; elsewhere it is
 * refused. With a prompt, the note says the text was not sent. Returns whether the box may be
 * cleared (a prompt stays in the box, since it was not used).
 */
export function handleSpecInput(
  name: SpecCommand,
  prompt: string,
  report: (message: SpecInputMessage | null) => void,
): boolean {
  if (!runSpecCommand(name)) {
    report({ kind: 'error', text: specCommandRefusal(prompt) });
    return false;
  }
  if (prompt.trim()) {
    report({ kind: 'notice', text: SPEC_PROMPT_NOTE });
    return false;
  }
  report(null);
  return true;
}
