import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '../common/Button';
import { ButtonLink } from '../common/ButtonLink';
import { toneText } from '../coding/ui';
import { errorText } from '../../services/coding';
import * as specsApi from '../../services/specs';
import type { ImpactView } from '../../types/specs';
import { domId } from './board';
import { IMPACT_CLOSE, IMPACT_OPEN } from './stepB';

export const IMPACT_LOADING_TEXT = 'Loading the impact report…';
export const NO_EARLIER_VERSION_TEXT = 'No earlier approved version: every item is new.';
export const comparedWithText = (version: number) => `Compared with version ${version}.`;
const listText = (items: readonly string[]) => (items.length ? items.join(', ') : 'none');

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
      <dt className="text-surface-400">{label}</dt>
      <dd className="min-w-0 break-words text-surface-200">{children}</dd>
    </div>
  );
}

/** One run of the report: "S-1.2 · run 1a2b3c4d · stack_outdated", the code as the server sent it. */
function RunItems({ items }: { items: { story_key: string; run_id: string; code: string }[] }) {
  if (!items.length) return <p className="mt-1 text-surface-300">none</p>;
  return (
    <ul className="mt-1 space-y-1">
      {items.map((item, index) => (
        <li key={`${item.story_key}-${item.run_id}-${index}`} className="break-words text-surface-200">
          {item.story_key} ·{' '}
          <ButtonLink to={`/coding?run=${encodeURIComponent(item.run_id)}`} size="sm" variant="ghost">
            run {item.run_id.slice(0, 8)}
          </ButtonLink>{' '}
          · {item.code}
        </li>
      ))}
    </ul>
  );
}

/** The impact report itself (A-14, A-26 CR-2 and CR-7), in the server's records; it changes nothing. */
function ImpactReport({ view }: { view: ImpactView }) {
  const stories = view.stories;
  return (
    <div className="space-y-3 text-sm">
      <p className="text-surface-200">{view.replaces ? comparedWithText(view.replaces.version) : NO_EARLIER_VERSION_TEXT}</p>
      <dl className="grid gap-1">
        <Fact label="Added">{listText(view.ids.added)}</Fact>
        <Fact label="Changed">{listText(view.ids.changed)}</Fact>
        <Fact label="Removed">{listText(view.ids.removed)}</Fact>
        <Fact label="Sections changed">{listText(view.ids.sections)}</Fact>
        <Fact label="Intent changed">{listText(stories.intent_changed.map((item) => item.story_key))}</Fact>
        <Fact label="Removed with their epic">
          {listText((stories.removed_with_epic ?? []).map((item) => `${item.story_key} (${item.epic_key})`))}
        </Fact>
        <Fact label="Stale versions">{listText(stories.stale)}</Fact>
      </dl>
      <div>
        <h5 className="text-sm font-semibold text-surface-200">Needs refresh</h5>
        <RunItems items={stories.needs_refresh.map((item) => ({ story_key: item.story_key, run_id: item.run_id, code: item.stops_with }))} />
      </div>
      <div>
        <h5 className="text-sm font-semibold text-surface-200">Re-verify</h5>
        <RunItems items={stories.reverify.map((item) => ({ story_key: item.story_key, run_id: item.run_id, code: item.reason }))} />
      </div>
      {/* The server's note, as sent (inert text). */}
      <pre className="whitespace-pre-wrap break-words font-sans text-sm text-surface-300">{view.note}</pre>
    </div>
  );
}

/**
 * What an approved or superseded version changed (A-19, P9 Amendment B-10): one toggle that opens
 * the server's impact report (GET .../artifacts/{id}/impact, read on demand) and closes it again.
 * It lists the changed ids, the stories whose intent changed, the open runs that stop at their next
 * step and the accepted stories to verify again (each with its run link and the server's code), the
 * stories removed with an epic, the stale versions and the server's note. Builder reopens, closes
 * and approves nothing here. `initial` renders a report or a refusal for static tests.
 */
export function ImpactPanel({
  specId,
  artifactId,
  describedBy,
  initial,
}: {
  specId: string;
  artifactId: string;
  /** The card's heading id, so the toggle names its version. */
  describedBy?: string;
  initial?: { view?: ImpactView | null; error?: string | null };
}) {
  const [open, setOpen] = useState(() => !!initial?.view || !!initial?.error);
  const [view, setView] = useState<ImpactView | null>(() => initial?.view ?? null);
  const [error, setError] = useState<string | null>(() => initial?.error ?? null);
  const [loading, setLoading] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const panelId = domId('spec-impact', artifactId);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    // Read once: a loaded report is shown again; a failed read is tried again on the next open.
    if (view || loading) return;
    setLoading(true);
    setError(null);
    specsApi
      .impact(specId, artifactId)
      .then((answer) => {
        if (live.current) setView(answer);
      })
      .catch((failure: unknown) => {
        if (live.current) setError(errorText(failure));
      })
      .finally(() => {
        if (live.current) setLoading(false);
      });
  };

  return (
    <div className="mt-2">
      <Button type="button" size="sm" variant="outline" aria-expanded={open} aria-controls={panelId} aria-describedby={describedBy} onClick={toggle}>
        {open ? IMPACT_CLOSE : IMPACT_OPEN}
      </Button>
      <div id={panelId} className={open ? 'mt-2 rounded-md border border-surface-800 bg-surface-900 p-3' : undefined}>
        {open && loading && (
          <p role="status" className="text-sm text-surface-300">
            {IMPACT_LOADING_TEXT}
          </p>
        )}
        {open && error && (
          <p role="alert" className={`break-words text-sm ${toneText.error}`}>
            {error}
          </p>
        )}
        {open && view && <ImpactReport view={view} />}
      </div>
    </div>
  );
}
