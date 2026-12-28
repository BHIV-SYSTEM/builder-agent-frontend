import { REASON_CONTROL_TEXT } from './editing';
import { trackLabel } from './labels';
import type { StackRecord } from '../../types/coding';
import {
  SPEC_POLICY_KEYS,
  type FocusDecision,
  type PatchPreview,
  type PlannedStackEntry,
  type SpecCoverage,
  type SpecPolicy,
} from '../../types/specs';

/**
 * WS15 step B (architecture A-18, A-19 and A-20): the exact labels, texts and pure text helpers of
 * the step B surfaces: the focus monitor's notice and the switch, the impact report, the story
 * actions (report an intent gap, keep an acceptance), the stacked base and the patch series. The
 * components render them (plans P9 and P10); nothing here calls a service, decides anything or
 * chooses a colour. Each button label below is used nowhere else in Builder (never reuse an
 * existing button label, A-16). The server's own texts (statuses' reasons, blockers, the stack
 * plan, recommendations, the suggested switch reason) are shown as sent, never rebuilt here.
 */

// ------------------------------------------------------------------ button labels

export const REVIEW_RECOMMENDATION = 'Review the recommendation';
export const SWITCH_CONFIRM = 'Switch to this track';
export const KEEP_DIRECT = 'Keep Direct for this run';
export const SWITCH_CLOSE = 'Not now';
export const IMPACT_OPEN = 'What this approval changed';
export const IMPACT_CLOSE = 'Close the impact report';
export const REPORT_GAP = 'Report an intent gap';
export const KEEP_ACCEPTANCE = 'Keep the acceptance';
export const GAP_CONFIRM = 'Record the intent gap';
export const KEEP_CONFIRM = 'Keep it accepted';
export const ACTION_CLOSE = 'Leave the story as it is';
export const PATCH_PREVIEW = 'Preview the patch series';
export const PATCH_DOWNLOAD = 'Download accepted stories';
export const OPEN_SPEC_TAB = "Open this task's Spec tab";
/**
 * D-B104 (review F1-2, F2-1): an accepted_kept story's run link. The kept run is the one whose
 * acceptance a person kept (D-B83, D-B96), often not the story's latest run, so the link never
 * calls it the latest.
 */
export const KEPT_RUN_LINK = 'Open the run whose acceptance was kept';

// ------------------------------------------------------------------ texts

export const FOCUS_NOTE = 'It is a recommendation only: nothing changes until a person decides.';
export const LOWER_BOUND_NOTE = 'The context share is a lower bound: the task block a run sends is not stored.';
/** A-26 D-B45: a Direct task whose spec is abandoned points to the existing Reactivate spec button. */
export const ABANDONED_FOCUS_TEXT = 'This task has an abandoned spec. Reactivate it to plan with stories.';
export const SWITCH_TITLE = 'Switch this task to a spec?';
export const GAP_QUESTION = 'What does the story ask for that is wrong?';
export const KEEP_QUESTION = 'Why does the acceptance still hold without a new run?';
export const PATCH_FORMAT_MBOX = 'Patch series for git am (mbox)';
export const PATCH_FORMAT_DIFF = 'Combined diff for git apply';
export const SWITCHES_SUMMARY = 'Spec switches on this server';
/**
 * A-26 CR-13: Keep Direct needs the person's own reason, so it stays disabled while the reason is
 * still the server's suggested text (the switch tracks may keep the suggestion).
 */
export const KEEP_DIRECT_OWN_REASON = 'To keep Direct, replace the suggested text with your own reason.';
/** A-26 CR-5: the server's refusal of an intent-gap or keep reason outside 5 to 600 characters. */
export const GAP_REASON_TEXT = 'Give a reason of 5 to 600 characters.';

// ------------------------------------------------------------------ helpers

const GAP_REASON_MIN = 5;
const GAP_REASON_MAX = 600;
// The rule of editing.ts's reasonProblem (its helpers are private there): characters, not UTF-16
// units, and control characters other than tab, line feed and carriage return (the server's rule).
const chars = (value: string) => [...value].length;
const REASON_CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/;

/** "S-1.1", "S-1.1 and S-1.2", "S-1.1, S-1.2 and S-1.3"; '' for none. */
export function joinKeys(keys: readonly string[]): string {
  if (keys.length < 2) return keys.join('');
  return `${keys.slice(0, -1).join(', ')} and ${keys[keys.length - 1]}`;
}

/** The planned stack in words (the Spec tab and the intake), or null without a planned stack. */
export function stackPlanText(stack: PlannedStackEntry[] | null | undefined): string | null {
  if (!Array.isArray(stack) || stack.length === 0) return null;
  const keys = stack.map((entry) => entry.story_key);
  return `Starts from: the pinned commit plus ${joinKeys(keys)} (Builder-local; nothing is written to your repository).`;
}

/**
 * A stacked run's base in words, each dependency with its run; null without stacked runs. An entry
 * whose run was accepted on the offline test double names it, "S-1.1 (run 1a2b3c4d, offline test
 * double)" (D-B108: A-18's words with A-23's rule that doubles are named wherever they appear);
 * an entry with real evidence keeps A-18's exact text.
 */
export function stackRunText(record: StackRecord | null | undefined): string | null {
  const runs = record?.runs;
  if (!Array.isArray(runs) || runs.length === 0) return null;
  const items = runs.map(
    (run) => `${run.story_key} (run ${String(run.run_id).slice(0, 8)}${run.evidence_origin === 'offline_test_double' ? ', offline test double' : ''})`,
  );
  return `The pinned commit plus Builder's copy of the accepted changes of ${joinKeys(items)}. Nothing was written to the repository.`;
}

/** The Source fact's suffix of a stacked run, " + S-1.1, S-1.2 (stacked)", or '' without stacked runs. */
export function stackedSourceSuffix(record: StackRecord | null | undefined): string {
  const runs = record?.runs;
  if (!Array.isArray(runs) || runs.length === 0) return '';
  return ` + ${runs.map((run) => run.story_key).join(', ')} (stacked)`;
}

/**
 * Why the server would refuse an intent-gap or keep reason (A-26 CR-5): editing.ts's
 * reasonProblem with the bounds 5 and 600. Null when the reason is valid; the server checks again.
 */
export function gapReasonProblem(reason: string): string | null {
  const value = reason.trim();
  const length = chars(value);
  if (length < GAP_REASON_MIN || length > GAP_REASON_MAX) return GAP_REASON_TEXT;
  if (REASON_CONTROLS.test(value)) return REASON_CONTROL_TEXT;
  return null;
}

/**
 * A recorded decision on a run's recommendation: "Decided for run 1a2b3c4d: <track label> by
 * Ana: <reason>". A decision holds no run id, so the view's run id is given. Without a reason the
 * text ends after the name. The reason is the person's text: show it inert.
 */
export function focusDecisionText(runId: string, decision: Pick<FocusDecision, 'final_track' | 'reason'>, name: string): string {
  const head = `Decided for run ${runId.slice(0, 8)}: ${trackLabel(decision.final_track)} by ${name}`;
  return decision.reason && decision.reason.trim() ? `${head}: ${decision.reason}` : head;
}

/** The done gate's coverage (its text has no final full stop), or null while the gate does not apply. */
export function coverageText(coverage: SpecCoverage | null | undefined): string | null {
  if (!coverage || coverage.applies !== true || typeof coverage.text !== 'string' || !coverage.text) return null;
  return `Done (verified run): ${coverage.text}.`;
}

/** One patch of the preview: "1/2 S-1.1 · run 1a2b3c4d · 1 file". */
export function patchListText(
  patch: Pick<PatchPreview['patches'][number], 'n' | 'story_key' | 'run_id' | 'files'>,
  total: number,
): string {
  const count = patch.files.length;
  return `${patch.n}/${total} ${patch.story_key} · run ${patch.run_id.slice(0, 8)} · ${count}${count === 1 ? ' file' : ' files'}`;
}

/** After a download: the saved file's name, and that Builder applied it to no repository (INV-1). */
export const downloadSavedText = (name: string) => `Saved ${name}. Builder applied it to no repository.`;

/**
 * The server's step B switches as rows with their setting names, in A-7's order:
 * `{setting: 'SPEC_STACKED_BASE', value: 'true'}`. Only the keys the server sent; [] without a policy.
 * (The terminal's policyRows in components/terminal/terminal.ts is another function.)
 */
export function policyRows(policy: SpecPolicy | null | undefined): { setting: string; value: string }[] {
  if (!policy) return [];
  const rows: { setting: string; value: string }[] = [];
  for (const key of SPEC_POLICY_KEYS) {
    const value = policy[key];
    if (value !== undefined) rows.push({ setting: `SPEC_${key.toUpperCase()}`, value: String(value) });
  }
  return rows;
}
