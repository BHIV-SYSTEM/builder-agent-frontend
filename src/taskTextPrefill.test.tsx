import { expect, it } from 'vitest';
import { taskPrefill } from './components/coding/intake';
import { TASK_TEXT_WITHHELD_NOTE, taskTextAllowed } from './components/coding/IntakeForm';
import type { DataUseView } from './types/agentRuntime';
import { emptyPlan, type BuilderTask } from './types/tasks';

// Decision 9a (10 Dec 2026): the Gemini key's tier is not confirmed, so task text must not be copied
// into a run's assignment (which is sent to the model) unless the operator allows it.

const task = (overrides: Partial<BuilderTask & { project_id: string | null; external_ref: string | null }> = {}) => ({
  id: 'task-1', title: 'Fix addition', description: 'Addition returns the sum for all inputs.', owner: 'Owner', module_ids: [], due_date: null,
  creator_id: 'owner-1', assignee_id: null, mentor_id: 'mentor-1', status: 'in_progress', archived: false, revision: 7,
  plan: { ...emptyPlan(), execution_plan: 'Edit calculator.py and keep the tests unchanged.', what_not_to_do: 'Do not edit the tests.' },
  review_status: 'approved', active_generation_id: null, created_at: '', updated_at: '', project_id: 'project-9', external_ref: null, ...overrides,
}) as BuilderTask & { project_id: string | null; external_ref: string | null };

const view = (overrides: Partial<DataUseView> = {}): DataUseView => ({
  provider: 'gemini', paid_tier_attested: false, attestation: null, external_data_classes: [], gate_scope: 'all_gemini_calls',
  synthetic_repositories: ['arithmetic'], synthetic_data_classes: [], notice: '', ...overrides,
});

it('copies only the task title when task text is withheld, and says so', () => {
  const result = taskPrefill(task(), 'owner-1', { includeTaskText: false });
  if (!result.ok) throw new Error('expected a linked prefill');
  expect(result.goal).toBe('Fix addition');
  expect(result.goal).not.toContain('Approved execution plan');
  expect(result.acceptanceCriteria).toBe('');
  expect(result.nonGoals).toBeNull();
  expect(result.taskTextWithheld).toBe(true);
  expect(TASK_TEXT_WITHHELD_NOTE).toContain('decision 9a');
});

it('keeps today\'s full prefill when task text is allowed (the default)', () => {
  const result = taskPrefill(task(), 'owner-1');
  if (!result.ok) throw new Error('expected a linked prefill');
  expect(result.goal).toContain('Approved execution plan:');
  expect(result.taskTextWithheld).toBe(false);
});

it('allows task text only with the paid-tier attestation or an operator synthetic mark', () => {
  expect(taskTextAllowed(null)).toBe(false); // the data-use view could not be read: withhold
  expect(taskTextAllowed(view())).toBe(false); // tier not attested, nothing marked synthetic
  expect(taskTextAllowed(view({ paid_tier_attested: true }))).toBe(true);
  expect(taskTextAllowed(view({ synthetic_data_classes: ['task_text'] }), null)).toBe(true);
  // A Niyantran import also needs Niyantran text to be allowed.
  expect(taskTextAllowed(view({ synthetic_data_classes: ['task_text'] }), 'niyantran:6b19')).toBe(false);
  expect(taskTextAllowed(view({ synthetic_data_classes: ['task_text', 'niyantran_text'] }), 'niyantran:6b19')).toBe(true);
  // An older server without the field is treated as nothing marked synthetic.
  expect(taskTextAllowed(view({ synthetic_data_classes: undefined }), null)).toBe(false);
});

it('copies a Niyantran task under the paid tier only with the niyantran_text consent or its synthetic mark (D-W73)', () => {
  // Niyantran text is a consent class: the paid tier alone does not allow it (the server would withhold it).
  expect(taskTextAllowed(view({ paid_tier_attested: true }), 'niyantran:6b19')).toBe(false);
  expect(taskTextAllowed(view({ paid_tier_attested: true, external_data_classes: ['niyantran_text'] }), 'niyantran:6b19')).toBe(true);
  expect(taskTextAllowed(view({ paid_tier_attested: true, synthetic_data_classes: ['niyantran_text'] }), 'niyantran:6b19')).toBe(true);
  // Another consent class is not Niyantran's, and a task that did not come from Niyantran needs none.
  expect(taskTextAllowed(view({ paid_tier_attested: true, external_data_classes: ['documents'] }), 'niyantran:6b19')).toBe(false);
  expect(taskTextAllowed(view({ paid_tier_attested: true }), 'PMC-17')).toBe(true);
});
