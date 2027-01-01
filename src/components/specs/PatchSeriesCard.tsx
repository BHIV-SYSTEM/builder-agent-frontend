import { useEffect, useRef, useState } from 'react';
import { Button } from '../common/Button';
import { codeClass, hintClass, toneText } from '../coding/ui';
import { errorText } from '../../services/coding';
import * as specsApi from '../../services/specs';
import type { PatchPreview, SpecPolicy } from '../../types/specs';
import { PATCH_DOWNLOAD, PATCH_FORMAT_DIFF, PATCH_FORMAT_MBOX, PATCH_PREVIEW, downloadSavedText, joinKeys, patchListText } from './stepB';

export const PATCH_SERIES_TITLE_ID = 'spec-patch-series-title';
export const PATCH_SERIES_TITLE = 'Patch series';
/** The server's words while SPEC_PATCH_EXPORT is false (backend app/specs/patches.py EXPORT_OFF_TEXT). */
export const PATCH_EXPORT_OFF_TEXT = 'Patch export is switched off on this server.';
/** The server's 409 nothing_to_export text (backend NOTHING_TEXT). */
export const NOTHING_TO_EXPORT_TEXT = 'No accepted story can be exported now. The preview lists why.';
/** A patch built on the offline test double says so (backend EVIDENCE_ORIGINS; doubles are named wherever they appear). */
export const DOUBLE_PATCH_SUFFIX = ' · offline test double (no container ran)';
/**
 * D-B106 (review F2-2): an exported acceptance that was not re-verified says so in the preview too,
 * in the combined diff's words (backend patches.py LINE_KEPT and LINE_ADVISORY): a story a person
 * kept, and a re-verify story the server exports under SPEC_REVERIFY_POLICY=advisory.
 */
export const KEPT_PATCH_SUFFIX = ' · kept by a person, not re-verified';
export const ADVISORY_PATCH_SUFFIX = ' · not re-verified (advisory)';
export const PREVIEW_LOADING_TEXT = 'Loading the patch series preview…';
export const DOWNLOAD_PREPARING_TEXT = 'Preparing the download…';
const OFF_ID = 'spec-patch-series-off';
const BLOCKER_ID = 'spec-patch-series-blocker';
const FORMATS: ['mbox' | 'diff', string][] = [
  ['mbox', PATCH_FORMAT_MBOX],
  ['diff', PATCH_FORMAT_DIFF],
];

/** "Already in the commit: S-1.1 and S-1.2." wording of the combined diff's header, keys joined with ", ". */
export const alreadyPresentText = (keys: readonly string[]) => `Already in the commit: ${keys.join(', ')}.`;

/**
 * Why the download would be refused, in the server's order and words (backend `patches.export`):
 * a left-out run the person cannot open (403 patch_runs_not_visible), else no patch to emit (409
 * nothing_to_export); null when the preview can be downloaded. The server checks again.
 */
export function downloadBlocker(preview: PatchPreview): string | null {
  const hidden = preview.left_out.filter((item) => item.code === 'not_visible').map((item) => item.story_key);
  if (hidden.length) return `You cannot open the accepted runs of ${joinKeys(hidden)}, so Builder does not export them.`;
  if (preview.patches.length === 0) return NOTHING_TO_EXPORT_TEXT;
  return null;
}

/**
 * One patch of the preview (B-11, D-B106): patchListText, the double named after it, then the label
 * of an acceptance that was not re-verified, as the server labels the downloaded patch (backend
 * patches.py Chosen.label): kept for a story whose status is accepted_kept, advisory for a reverify
 * story while the policy's reverify_policy is advisory. Without a known status, no label.
 */
export function patchItemText(
  patch: PatchPreview['patches'][number],
  total: number,
  status: string | undefined,
  policy: Pick<SpecPolicy, 'reverify_policy'>,
): string {
  const double = patch.evidence_origin === 'offline_test_double' ? DOUBLE_PATCH_SUFFIX : '';
  const label =
    status === 'accepted_kept'
      ? KEPT_PATCH_SUFFIX
      : status === 'reverify' && policy.reverify_policy === 'advisory'
        ? ADVISORY_PATCH_SUFFIX
        : '';
  return `${patchListText(patch, total)}${double}${label}`;
}

/**
 * The accepted stories as a patch series (A-15, A-19, P9 Amendment B-11): the preview lists what a
 * download holds, the stories already in the pinned commit and the stories left out with the
 * server's reasons (every code, `set_stale` included), and the apply note; the person chooses the
 * format and downloads a file. Builder applies it to no repository (INV-1): a download only hands
 * a file to the person. `initial` renders a preview, a refusal or a saved line for static tests.
 * The listing names a kept or advisory acceptance from the board's `statuses` (D-B106).
 */
export function PatchSeriesCard({
  specId,
  policy,
  statuses,
  initial,
}: {
  specId: string;
  policy: SpecPolicy;
  /** D-B106: every story's status by key (board.ts storyStatuses), for the preview's labels. */
  statuses?: Record<string, string>;
  initial?: { preview?: PatchPreview | null; error?: string | null; saved?: string | null };
}) {
  const [preview, setPreview] = useState<PatchPreview | null>(() => initial?.preview ?? null);
  const [error, setError] = useState<string | null>(() => initial?.error ?? null);
  const [saved, setSaved] = useState<string | null>(() => initial?.saved ?? null);
  const [format, setFormat] = useState<'mbox' | 'diff'>(() => initial?.preview?.default_format ?? 'mbox');
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const off = policy.patch_export === false;
  const blocker = preview ? downloadBlocker(preview) : null;

  const loadPreview = async () => {
    if (off || loading || downloading) return;
    setLoading(true);
    setError(null);
    setSaved(null);
    try {
      const answer = await specsApi.patchPreview(specId);
      if (!live.current) return;
      setPreview(answer);
      setFormat(answer.default_format);
    } catch (failure) {
      // A refused preview (409 patch_repositories_differ among them) lists nothing and offers no download.
      if (live.current) {
        setPreview(null);
        setError(errorText(failure));
      }
    } finally {
      if (live.current) setLoading(false);
    }
  };

  const download = async () => {
    if (!preview || blocker || loading || downloading) return;
    setDownloading(true);
    setError(null);
    setSaved(null);
    try {
      const name = await specsApi.downloadPatches(specId, { format });
      if (live.current) setSaved(name);
    } catch (failure) {
      if (live.current) setError(errorText(failure));
    } finally {
      if (live.current) setDownloading(false);
    }
  };

  return (
    <section aria-labelledby={PATCH_SERIES_TITLE_ID} className="rounded-lg border border-surface-800 bg-surface-950 p-4">
      <h4 id={PATCH_SERIES_TITLE_ID} className="text-base font-semibold text-white">
        {PATCH_SERIES_TITLE}
      </h4>
      <div className="mt-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          loading={loading}
          disabled={off || downloading}
          aria-describedby={off ? OFF_ID : undefined}
          onClick={() => void loadPreview()}
        >
          {PATCH_PREVIEW}
        </Button>
        {off && (
          <p id={OFF_ID} className={`mt-1 ${hintClass}`}>
            {PATCH_EXPORT_OFF_TEXT}
          </p>
        )}
      </div>
      {loading && (
        <p role="status" className="mt-2 text-sm text-surface-300">
          {PREVIEW_LOADING_TEXT}
        </p>
      )}
      {preview && (
        <div className="mt-3 space-y-3 text-sm">
          {preview.patches.length > 0 && (
            <ol className="list-decimal space-y-1 pl-5 text-surface-200">
              {preview.patches.map((patch) => (
                <li key={`${patch.n}-${patch.story_key}`} className="break-words">
                  {patchItemText(patch, preview.patches.length, statuses?.[patch.story_key], policy)}
                </li>
              ))}
            </ol>
          )}
          {preview.already_present.length > 0 && (
            <p className="text-surface-200">{alreadyPresentText(preview.already_present.map((item) => item.story_key))}</p>
          )}
          {preview.left_out.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-surface-300">
              {preview.left_out.map((item, index) => (
                <li key={`${item.story_key}-${item.code}-${index}`} className="break-words">
                  <span className={`${codeClass} text-surface-100`}>{item.story_key}</span>
                  {` ${item.text}`}
                </li>
              ))}
            </ul>
          )}
          {preview.apply_note ? (
            // The server's note, as sent (inert text).
            <pre className="whitespace-pre-wrap break-words font-sans text-sm text-surface-300">{preview.apply_note}</pre>
          ) : null}
          <fieldset className="space-y-2" disabled={downloading}>
            <legend className="mb-1 text-sm font-semibold text-white">Format</legend>
            {FORMATS.map(([value, label]) => (
              <label key={value} className="flex cursor-pointer items-start gap-3 rounded-md border border-surface-700 px-3 py-2 text-sm">
                <input
                  type="radio"
                  name="spec-patch-format"
                  value={value}
                  checked={format === value}
                  onChange={() => setFormat(value)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-brand-600"
                />
                <span className="min-w-0 font-medium text-white">{label}</span>
              </label>
            ))}
          </fieldset>
          <div>
            <Button
              type="button"
              size="sm"
              loading={downloading}
              disabled={!!blocker || loading}
              aria-describedby={blocker ? BLOCKER_ID : undefined}
              onClick={() => void download()}
            >
              {PATCH_DOWNLOAD}
            </Button>
            {blocker && (
              <p id={BLOCKER_ID} className={`mt-1 ${hintClass}`}>
                {blocker}
              </p>
            )}
          </div>
        </div>
      )}
      {downloading && (
        <p role="status" className="mt-2 text-sm text-surface-300">
          {DOWNLOAD_PREPARING_TEXT}
        </p>
      )}
      {saved && (
        <p role="status" className="mt-2 text-sm text-surface-200">
          {downloadSavedText(saved)}
        </p>
      )}
      {error && (
        <p role="alert" className={`mt-2 break-words text-sm ${toneText.error}`}>
          {error}
        </p>
      )}
    </section>
  );
}
