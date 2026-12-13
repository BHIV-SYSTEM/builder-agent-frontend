import { RefreshCw } from 'lucide-react';
import { Button } from '../common/Button';
import { CHECK_AGAIN } from './jobs';

/**
 * "Check again" beside the document container's reason (review fix G30): reads GET
 * /documents/runtime again at once, for example after Docker was started. The server caches its
 * answer for 30 s, so a check soon after the last one can repeat the same answer.
 */
export function CheckAgain({
  id,
  describedBy,
  checking,
  onCheck,
}: {
  id: string;
  /** The reason the check is about. */
  describedBy: string;
  checking: boolean;
  onCheck: () => void;
}) {
  return (
    <Button
      id={id}
      type="button"
      size="sm"
      variant="ghost"
      icon={<RefreshCw aria-hidden="true" className="h-4 w-4" />}
      loading={checking}
      aria-describedby={describedBy}
      onClick={onCheck}
    >
      {CHECK_AGAIN}
    </Button>
  );
}
