import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '../common/Button';
import { FIELD_CLASS, FIELD_HINT_CLASS, FIELD_LABEL_CLASS } from '../common/fieldStyles';
import { Modal, preventRepeatedEnter } from '../common/Modal';
import { codeClass, toneBox } from '../coding/ui';
import type { ModelCallEstimate, SpecSummary, SpecTrack, Track, TrackChange, TriageView } from '../../types/specs';
import { REASON_MAX, reasonProblem } from './editing';
import { decidedByText, humanCode, trackLabel } from './labels';

export const TRIAGE_TITLE_ID = 'spec-triage-title';
export const TRACK_DIALOG_ID = 'spec-track-dialog';
const TRIAGE_REASON_ID = 'spec-triage-reason';
const TRACK_BLOCKER_ID = 'spec-track-blocker';
const TRACK_REASON_HINT_ID = 'spec-track-reason-hint';

export const DIRECT_NOTE =
  'Builder creates no spec and makes no model call for a Direct task. Start coding works from the approved plan as before.';
export const NO_DECISION_TEXT = 'No track is recorded for this task yet. Direct is the default.';
export const QUESTION_TEXT =
  "The rules' score is close to a threshold, so a person chooses the track. The rules' track is listed first.";
export const KEEP_DIRECT_TEXT = 'Direct stays: no spec is created and no model is called. Nothing was recorded.';
export const TRIAGE_READ_ONLY = "Only this task's creator and assigned builder can choose its track.";
export const CHECK_TRACK = 'Check the track';
/** IR-1: once a decision is shown and no spec exists, the rules can run again (for example after 409 `triage_outdated`). */
export const CHECK_TRACK_AGAIN = 'Check the track again';
export const USE_OTHER_TRACK = 'Use a different track';
export const RECORD_TRACK = 'Record this track';
export const KEEP_TRACK = 'Keep the current track';
export const startLabel = (track: SpecTrack) => (track === 'full' ? 'Start the full spec' : 'Start the light spec');
/** FE-3: the label of the decision once a person changed the spec's track after it. */
export const STARTED_FROM_LABEL = 'Triage decision the spec started from';

/** The newest track change of the spec (GET .../events), as the panel loads it. */
export type TrackChangeLoad =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; change: TrackChange | null };

/** "Track changed later by <person>: <reason>", or what is known instead (FE-3). */
export function trackChangeText(load: TrackChangeLoad, actorName: (accountId: string) => string): string {
  if (load.status === 'loading') return 'Track changed later; loading who changed it…';
  if (load.status === 'error') return `Track changed later; who changed it could not load: ${load.message}`;
  if (!load.change) return 'Track changed later; the spec’s events hold no record of the change.';
  const who = actorName(load.change.actor_id);
  return load.change.reason ? `Track changed later by ${who}: ${load.change.reason}` : `Track changed later by ${who}.`;
}

/** B14: a newer triage decision chose another track than the spec's. Nothing changes by itself. */
export function triageConflictText(latest: Pick<TriageView, 'final_track'>, spec: Pick<SpecSummary, 'track'>): string {
  return `The latest triage decision chose ${trackLabel(latest.final_track)}, but this spec stays ${trackLabel(spec.track)} until a task editor changes it. Nothing changes by itself; the next steps say what to do.`;
}

const card = 'rounded-lg border border-surface-800 bg-surface-950 p-4';

/** The model calls of AI-drafting each track (REQ-32), shown before the full track is chosen. */
export function estimateText(estimate: ModelCallEstimate | null | undefined): string | null {
  if (!estimate || estimate.full === null) return null;
  const epics = estimate.epics_assumed
    ? 'the epic count is assumed until approved requirements name the epics'
    : `${estimate.epics ?? 0} epics`;
  const light = estimate.light === null ? '' : `; the light track about ${estimate.light}`;
  return `If every artifact is drafted with AI, the full track takes about ${estimate.full} model calls (${epics})${light}. Template and hand-written drafts make no model call.`;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap gap-x-1.5">
      <dt className="text-surface-400">{label}</dt>
      <dd className="min-w-0 break-words text-surface-200">{children}</dd>
    </div>
  );
}

/**
 * The track of a task (REQ-1 to REQ-4, REQ-32): the decision on screen (the spec's own decision
 * once a spec exists, otherwise the newest one), its score and signals with the matched text,
 * and the choices. When the rules ask (REQ-2), the three tracks are listed with the rules' track
 * first; choosing another track asks a reason in a dialog (REQ-3). Direct is the default and
 * creates nothing (REQ-4).
 */
export function TriageCard({
  decision,
  spec,
  estimate,
  canEdit,
  archived,
  busy,
  latest = null,
  conflictsWithSpec = false,
  trackChange = null,
  actorName = (accountId) => `account ${accountId.slice(0, 8)}`,
  onCheck,
  onStart,
  onChoose,
  onKeepDirect,
}: {
  decision: TriageView | null;
  spec: Pick<SpecSummary, 'track' | 'status'> | null;
  estimate: ModelCallEstimate | null | undefined;
  canEdit: boolean;
  archived: boolean;
  busy: boolean;
  /** The task's newest triage decision (for the B14 note once a spec exists). */
  latest?: TriageView | null;
  /** The server reports that the newest decision chose another track than the spec's (B14). */
  conflictsWithSpec?: boolean;
  /** Who changed the spec's track after its decision, and why (FE-3); null when the tracks agree. */
  trackChange?: TrackChangeLoad | null;
  /** A person's name for an account id ("you", the task people's names, else the short id). */
  actorName?: (accountId: string) => string;
  /** POST /triage without an override: the rules' track. */
  onCheck: () => void;
  /** POST /specs for the decision on screen. */
  onStart: (track: SpecTrack) => void;
  /** Opens the reason dialog, with a track chosen already or not. */
  onChoose: (track: Track | null) => void;
  /** The rules chose Direct and the person keeps it: nothing is sent. */
  onKeepDirect: () => void;
}) {
  const current: Track = spec ? spec.track : decision ? decision.final_track : 'direct';
  const block = !canEdit ? TRIAGE_READ_ONLY : archived ? 'Restore the archived task first.' : null;
  const asking = !!decision && decision.question && decision.decided_by === 'rules' && !spec;
  const startable = !!decision && !spec && !asking && decision.final_track !== 'direct';
  // FE-3: the spec's track is not the decision's, so a person changed it after the decision.
  const changedLater = !!spec && !!decision && decision.final_track !== spec.track;
  const estimateLine = estimateText(estimate);
  const describedBy = block ? TRIAGE_REASON_ID : undefined;
  const choose = (track: Track) => {
    if (track !== decision?.rule_track) onChoose(track);
    else if (track === 'direct') onKeepDirect();
    else onStart(track);
  };
  return (
    <section aria-labelledby={TRIAGE_TITLE_ID} className={card}>
      <h4 id={TRIAGE_TITLE_ID} tabIndex={-1} className="text-base font-semibold text-white">
        Track
      </h4>
      <p className="mt-1 text-base font-medium text-white">{trackLabel(current)}</p>
      {current === 'direct' && <p className="mt-1 max-w-prose text-sm text-surface-300">{DIRECT_NOTE}</p>}
      {!decision && !spec && <p className="mt-1 max-w-prose text-sm text-surface-300">{NO_DECISION_TEXT}</p>}
      {decision && (
        <dl className="mt-3 grid gap-1 text-sm">
          <Fact label={changedLater ? STARTED_FROM_LABEL : 'Decision'}>
            {changedLater ? `${trackLabel(decision.final_track)}. ` : ''}
            {decidedByText(decision)}
            {decision.decided_by === 'user' && decision.override_reason ? `. Reason: ${decision.override_reason}` : '.'}
          </Fact>
          <Fact label="Rules' track">
            {trackLabel(decision.rule_track)} (score {decision.score ?? 'not reported'}, margin {decision.margin ?? 'not reported'}
            {decision.rules_version ? `, rules ${decision.rules_version}` : ''})
          </Fact>
        </dl>
      )}
      {changedLater && trackChange && (
        // The reason is a person's text: inert, with its line breaks kept.
        <p
          role={trackChange.status === 'loading' ? 'status' : undefined}
          className="mt-1 max-w-prose whitespace-pre-wrap break-words text-sm text-surface-200"
        >
          {trackChangeText(trackChange, actorName)}
        </p>
      )}
      {spec && conflictsWithSpec && latest && (
        <p role="note" className={`mt-3 max-w-prose rounded-md border p-3 text-sm ${toneBox.warning}`}>
          {triageConflictText(latest, spec)}
        </p>
      )}
      {decision && decision.signals.length > 0 && (
        <details className="mt-2 text-sm text-surface-300">
          <summary className="cursor-pointer font-medium text-brand-300">Signals the rules matched ({decision.signals.length})</summary>
          <ul className="mt-2 space-y-1 pl-1">
            {decision.signals.map((signal) => (
              <li key={signal.id} className="break-words">
                {humanCode(signal.id)}: counted {signal.count} × weight {signal.weight}
                {signal.matched.length > 0 && (
                  <>
                    {' '}
                    (matched{' '}
                    {signal.matched.map((phrase, index) => (
                      <span key={`${phrase}-${index}`}>
                        {index > 0 && ', '}
                        <span className={`${codeClass} text-surface-100`}>{phrase}</span>
                      </span>
                    ))}
                    )
                  </>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {asking && decision && (
        <div role="note" className="mt-3 rounded-md border border-amber-800 bg-amber-950/30 p-3 text-sm text-amber-200">
          <p>{QUESTION_TEXT}</p>
          <ol className="mt-2 space-y-2">
            {decision.options.map((track, index) => (
              <li key={track} className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={index === 0 ? 'secondary' : 'outline'}
                  disabled={!!block || busy}
                  aria-describedby={describedBy}
                  onClick={() => choose(track)}
                >
                  {trackLabel(track)}
                </Button>
                {index === 0 && <span className="text-surface-300">(the rules&apos; track)</span>}
              </li>
            ))}
          </ol>
        </div>
      )}
      {estimateLine && <p className="mt-3 max-w-prose text-sm text-surface-300">{estimateLine}</p>}
      {estimate?.basis && <p className="mt-1 max-w-prose text-sm text-surface-400">{estimate.basis}</p>}
      {canEdit ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {!decision && !spec && (
            <Button type="button" variant="secondary" disabled={!!block || busy} aria-describedby={describedBy} onClick={onCheck}>
              {CHECK_TRACK}
            </Button>
          )}
          {startable && decision && decision.final_track !== 'direct' && (
            <Button type="button" disabled={!!block || busy} aria-describedby={describedBy} onClick={() => onStart(decision.final_track as SpecTrack)}>
              {startLabel(decision.final_track as SpecTrack)}
            </Button>
          )}
          {decision && !spec && (
            // IR-1: the task may have changed since this decision (409 `triage_outdated`), so the
            // rules can run again on the task as it is now.
            <Button type="button" variant="outline" disabled={!!block || busy} aria-describedby={describedBy} onClick={onCheck}>
              {CHECK_TRACK_AGAIN}
            </Button>
          )}
          <Button type="button" variant="outline" disabled={!!block || busy} aria-describedby={describedBy} onClick={() => onChoose(null)}>
            {USE_OTHER_TRACK}
          </Button>
        </div>
      ) : null}
      {block && (
        <p id={TRIAGE_REASON_ID} className={`mt-2 ${FIELD_HINT_CLASS}`}>
          {block}
        </p>
      )}
    </section>
  );
}

/**
 * "Use a different track": a track and the required reason (REQ-3, 5 to 1000 characters). Without
 * a spec the choice is recorded with POST /triage as decided by the person (then a light or full
 * spec starts from that decision); with a spec, PATCH /specs/{id} switches it between light and
 * full. `onConfirm` resolves when done (the panel then closes the dialog) and throws on failure,
 * which is shown here while the dialog stays open.
 */
export function TrackDialog({
  current,
  choices,
  preset,
  estimate,
  existingSpec,
  onConfirm,
  onClose,
}: {
  current: Track;
  choices: Track[];
  preset: Track | null;
  estimate: ModelCallEstimate | null | undefined;
  existingSpec: boolean;
  onConfirm: (track: Track, reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const [track, setTrack] = useState<Track | ''>(preset && choices.includes(preset) ? preset : choices.length === 1 ? choices[0] : '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const blocker = !track ? 'Choose a track.' : reasonProblem(reason);
  const estimateLine = estimateText(estimate);
  async function confirm() {
    if (blocker || busy || !track) return;
    setBusy(true);
    setError('');
    try {
      await onConfirm(track, reason.trim());
    } catch (failure) {
      if (live.current) setError(failure instanceof Error ? failure.message : 'The track was not recorded.');
    } finally {
      if (live.current) setBusy(false);
    }
  }
  return (
    <Modal
      id={TRACK_DIALOG_ID}
      title={USE_OTHER_TRACK}
      description={
        existingSpec
          ? `This spec is on the ${current} track. Switching keeps every version; Builder records your reason.`
          : "Your choice replaces the rules' track. Builder records it as decided by you, with your reason and the rules' result."
      }
      busy={busy}
      onClose={onClose}
      returnFocus={() => [document.getElementById(TRIAGE_TITLE_ID)]}
    >
      <fieldset className="space-y-2" disabled={busy}>
        <legend className="mb-1 text-sm font-semibold text-white">Track</legend>
        {choices.map((choice) => (
          <label key={choice} className="flex cursor-pointer items-start gap-3 rounded-md border border-surface-700 px-3 py-2 text-sm">
            <input
              type="radio"
              name="spec-track"
              value={choice}
              checked={track === choice}
              onChange={() => {
                setTrack(choice);
                setError('');
              }}
              className="mt-0.5 h-4 w-4 shrink-0 accent-brand-600"
            />
            <span className="min-w-0">
              <span className="font-medium text-white">{trackLabel(choice)}</span>
              {choice === 'full' && estimateLine && <span className="block break-words text-surface-300">{estimateLine}</span>}
            </span>
          </label>
        ))}
      </fieldset>
      <div>
        <label className={FIELD_LABEL_CLASS}>
          Reason (required)
          <textarea
            rows={3}
            maxLength={REASON_MAX}
            className={`mt-1.5 ${FIELD_CLASS} py-2`}
            value={reason}
            disabled={busy}
            aria-describedby={TRACK_REASON_HINT_ID}
            onChange={(event) => {
              setReason(event.target.value);
              setError('');
            }}
          />
        </label>
        <p id={TRACK_REASON_HINT_ID} className={`mt-1 ${FIELD_HINT_CLASS}`}>
          5 to 1000 characters. Builder keeps it with the decision.
        </p>
      </div>
      {error && (
        <p role="alert" className="break-words text-sm text-rose-300">
          {error}
        </p>
      )}
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            loading={busy}
            disabled={!!blocker}
            aria-describedby={blocker ? TRACK_BLOCKER_ID : undefined}
            onKeyDown={preventRepeatedEnter}
            onClick={() => void confirm()}
          >
            {RECORD_TRACK}
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            {KEEP_TRACK}
          </Button>
        </div>
        {blocker && (
          <p id={TRACK_BLOCKER_ID} className={FIELD_HINT_CLASS}>
            {blocker}
          </p>
        )}
      </div>
    </Modal>
  );
}
