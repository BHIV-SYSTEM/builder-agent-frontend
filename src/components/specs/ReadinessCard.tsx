import { chipTone, codeClass, statusChipClass, toneText } from '../coding/ui';
import type { StorySetView } from '../../types/specs';
import { domId } from './board';
import { verdictText, verdictTone, versionStatus } from './labels';

export const NO_FINDINGS_TEXT = 'No findings.';

/**
 * One story set's readiness (REQ-15): the verdict, every finding in Builder's fixed words with its
 * severity, and the dependency waves. A PASS is a check of the plan, not verified work, so it is
 * never green; FAIL is rose and CONCERNS amber.
 */
export function ReadinessCard({ set }: { set: StorySetView }) {
  const headingId = domId('spec-readiness', set.epic_key || 'light');
  const verdict = set.readiness.verdict;
  const findings = set.readiness.findings;
  const stories = versionStatus({ status: set.stories_status, approvals: [] }).label.toLowerCase();
  return (
    <section aria-labelledby={headingId} className="rounded-lg border border-surface-800 bg-surface-950 p-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
        <h4 id={headingId} className="text-base font-semibold text-white">
          Readiness{set.epic_key ? ` for ${set.epic_key}` : ''}
        </h4>
        <span className={`${statusChipClass} ${chipTone[verdictTone(verdict)]}`}>{verdict}</span>
      </div>
      <p className="mt-1 max-w-prose text-sm text-surface-300">
        {verdictText(verdict)} Checked on stories version {set.stories_version} ({stories}).
      </p>
      {findings.length === 0 ? (
        <p className="mt-2 text-sm text-surface-300">{NO_FINDINGS_TEXT}</p>
      ) : (
        <ul className="mt-2 space-y-1 text-sm">
          {findings.map((finding, index) => (
            <li key={`${finding.code}-${index}`} className="break-words text-surface-200">
              <span className={`font-semibold ${toneText[finding.severity === 'FAIL' ? 'error' : 'warning']}`}>{finding.severity}</span>{' '}
              {finding.message}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 text-sm text-surface-300">
        <p>
          Waves:{' '}
          {set.waves.order.length
            ? set.waves.order.map((keys, index) => (
                <span key={index}>
                  {index > 0 && ' · '}
                  {index + 1}: <span className={`${codeClass} text-surface-100`}>{keys.join(', ')}</span>
                </span>
              ))
            : 'none yet.'}
        </p>
        {set.waves.external.length > 0 && (
          <p className="mt-1">
            Depends on stories in other epics: <span className={`${codeClass} text-surface-100`}>{set.waves.external.join(', ')}</span>.
          </p>
        )}
        {set.waves.cycle.length > 0 && (
          <p className="mt-1 text-rose-300">
            On a dependency cycle (no wave): <span className={codeClass}>{set.waves.cycle.join(', ')}</span>.
          </p>
        )}
      </div>
    </section>
  );
}
