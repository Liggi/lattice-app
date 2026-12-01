import { type JSX, useCallback, useState } from 'react';
import { BackgroundRouting } from './BackgroundRouting';

/** Where background calls run and which features make them; a plan change reloads the routes. */
export function BackgroundSection({ onOpenEndpoints }: { onOpenEndpoints: () => void }): JSX.Element {
  const [planVersion, setPlanVersion] = useState(0);
  const onPlanChanged = useCallback(() => setPlanVersion((version) => version + 1), []);
  return <BackgroundRouting refreshKey={planVersion} onOpenEndpoints={onOpenEndpoints} onPlanChanged={onPlanChanged} />;
}
