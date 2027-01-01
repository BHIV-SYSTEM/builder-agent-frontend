import { useId } from 'react';
import { Button, type ButtonSize, type ButtonVariant } from '../common/Button';
import { reasonsText } from './parse';
import { openCommandPalette } from './paletteEvents';
import { LOADING_REASON, useCommandList, type CommandListState } from './useCommandList';
import type { CommandContextRef, CommandInfo } from '../../types/commands';

/**
 * Where registry buttons appear (contract 2.16.1 placements), with the labels shown before the
 * registry has answered. The registry decides what is listed and whether it is available; these
 * defaults only keep the layout stable while it loads (always disabled then).
 */
export const PLACEMENT_DEFAULTS: Record<string, { name: string; label: string }[]> = {
  'task_bar.today': [
    { name: 'start', label: 'Start today' },
    { name: 'stop', label: 'Stop for today' },
  ],
  'task_bar.session': [
    { name: 'pause', label: 'Pause' },
    { name: 'resume', label: 'Resume' },
  ],
  'task_bar.checks': [
    { name: 'review', label: 'Review' },
    { name: 'security', label: 'Security' },
    { name: 'audit', label: 'Audit' },
  ],
  'intake.agent_version': [
    { name: 'uiux', label: 'UI/UX mode' },
    { name: 'backend', label: 'Backend mode' },
  ],
  'workspace.toolbar': [
    { name: 'uiux', label: 'UI/UX mode' },
    { name: 'backend', label: 'Backend mode' },
  ],
  // Stage 2 part 3 (D-R23): the Coding run page's Checks tab, laid out while the registry loads.
  'coding_run.checks': [
    { name: 'review', label: 'Review' },
    { name: 'security', label: 'Security' },
    { name: 'audit', label: 'Audit' },
  ],
  // Stage 2 part 1b: /docx, /pdf, /ocr and /html have no registry button (button: null). Their
  // controls are the Exports sheet's Brief as PDF and the Editor's document actions, so the
  // handover.exports and editor.top_bar placements are gone.
};

export interface PlacedCommand {
  name: string;
  label: string;
  available: boolean;
  /** Why it is disabled, in the server's words ('' when available). */
  reason: string;
  command: CommandInfo | null;
}

/**
 * The commands of one placement: the registry's (in its order) once it has answered, otherwise the
 * defaults, disabled with "checking" or the reason the list did not load.
 */
export function placedCommands(state: CommandListState, placement: string): PlacedCommand[] {
  if (state.status === 'ready')
    return state.list.commands
      .filter((command) => command.button?.placements.includes(placement))
      .map((command) => ({
        name: command.name,
        label: command.button?.label ?? `/${command.name}`,
        available: command.available,
        reason: command.available ? '' : reasonsText(command) || 'Not available here.',
        command,
      }));
  const reason = state.status === 'loading' ? LOADING_REASON : state.message;
  return (PLACEMENT_DEFAULTS[placement] ?? []).map((item) => ({ ...item, available: false, reason, command: null }));
}

/**
 * Groups the disabled reasons of a row of buttons, so one line explains them all:
 * "needs WS5 (UI/UX mode, Backend mode)".
 */
export function groupedReasons(items: PlacedCommand[]): string[] {
  const groups = new Map<string, string[]>();
  for (const item of items) {
    if (item.available || !item.reason) continue;
    groups.set(item.reason, [...(groups.get(item.reason) ?? []), item.label]);
  }
  return [...groups].map(([reason, labels]) => (labels.length === items.length ? reason : `${reason} (${labels.join(', ')})`));
}

/**
 * The ids a registry button names in aria-describedby: its reason's while it is unavailable, then a
 * running line's while a check waits for its answer (D-R116 item 3); none otherwise.
 */
export function commandDescribedBy(available: boolean, describedBy?: string, runningId?: string): string | undefined {
  return [available ? undefined : describedBy, runningId].filter((id): id is string => !!id).join(' ') || undefined;
}

/** One registry button. An available one opens the palette on its command (to add a prompt and run it). */
export function CommandButton({
  item,
  describedBy,
  runningId,
  variant = 'outline',
  size = 'sm',
  onRun,
  disabled = false,
}: {
  item: PlacedCommand;
  describedBy?: string;
  /** The running line's id while a check waits for its answer (D-R116 item 3), available or not. */
  runningId?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  onRun?: (name: string) => void;
  disabled?: boolean;
}) {
  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      disabled={disabled || !item.available}
      aria-describedby={commandDescribedBy(item.available, describedBy, runningId)}
      data-command={item.name}
      onClick={() => (onRun ? onRun(item.name) : openCommandPalette({ query: `/${item.name}` }))}
    >
      {item.label}
    </Button>
  );
}

/** The buttons of a placement with one reason line for the disabled ones. No hooks: tests render it directly. */
export function PlacementButtonsView({
  items,
  idBase,
  label,
  className = '',
}: {
  items: PlacedCommand[];
  idBase: string;
  /** Names the group for assistive technology, for example "Document tools". */
  label: string;
  className?: string;
}) {
  if (!items.length) return null;
  const reasons = groupedReasons(items);
  const reasonId = `${idBase}-reason`;
  return (
    <div role="group" aria-label={label} className={`flex flex-wrap items-center gap-2 ${className}`.trim()}>
      {items.map((item) => (
        <CommandButton key={item.name} item={item} describedBy={reasons.length ? reasonId : undefined} />
      ))}
      {reasons.length > 0 && (
        <span id={reasonId} className="text-sm text-surface-400">
          {reasons.join('; ')}
        </span>
      )}
    </div>
  );
}

/**
 * The registry's buttons for one placement (intake.agent_version, workspace.toolbar), disabled
 * with their reasons until their workstream ships.
 */
export function PlacementButtons({
  placement,
  context,
  label,
  className,
  enabled = true,
}: {
  placement: string;
  context: CommandContextRef | null;
  label: string;
  className?: string;
  /** False renders nothing and asks nothing (for example for candidate accounts). */
  enabled?: boolean;
}) {
  const idBase = `placement-${placement.replace(/[^a-z0-9]+/gi, '-')}-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  const state = useCommandList(context, enabled);
  if (!enabled) return null;
  return <PlacementButtonsView items={placedCommands(state, placement)} idBase={idBase} label={label} className={className} />;
}
