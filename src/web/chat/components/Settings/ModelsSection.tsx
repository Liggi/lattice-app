import type { JSX } from 'react';
import { ProvidersSection } from './ProvidersSection';
import { EndpointsSection } from './EndpointsSection';

/** Settings → Models: the four providers, then the custom endpoints, on one column. */
export function ModelsSection(): JSX.Element {
  return (
    <>
      <ProvidersSection />
      <EndpointsSection />
    </>
  );
}
