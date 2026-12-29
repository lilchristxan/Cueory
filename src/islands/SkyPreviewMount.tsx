import { lazy, Suspense } from 'react';

const SkyPreview = lazy(() => import('./SkyPreview.tsx'));

export default function SkyPreviewMount({ locationEnabled = false }: { locationEnabled?: boolean }) {
  return (
    <Suspense fallback={null}>
      <SkyPreview locationEnabled={locationEnabled} />
    </Suspense>
  );
}
