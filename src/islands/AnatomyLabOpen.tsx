import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import AnatomyTextRecall from './AnatomyTextRecall';
import { decodeAnatomySystem, type AnatomySystemProp } from './anatomy-island-data';
import { systemsForView } from './anatomylayers';
import { sameOriginReferrerOrHome } from './anatomyopen';
import type { AnatomyLabProps } from './AnatomyLab.tsx';

type AnatomyLabOpenProps = Omit<AnatomyLabProps, 'systems' | 'fixture'> & {
  systems: AnatomySystemProp[];
  fixture: AnatomySystemProp | null;
};

/**
 * The initial island for the anatomy lab page: it opens the 3D lab on its own, with no cover and no tap (Christian,
 * 2026-12-05). The small island downloads `AnatomyLab.tsx` (its logic, the study tools and the Supabase client) as soon as
 * the page loads; three.js follows inside the lab, which shows its own loading state. If that download fails, or the lab
 * cannot start 3D (no WebGL), the student gets the retry state and the text "name it" practice, so nobody is stuck. The
 * text practice is not shown on the normal path.
 */
export default function AnatomyLabOpen({ systems: encodedSystems, fixture: encodedFixture, ...props }: AnatomyLabOpenProps) {
  const systems = useMemo(() => encodedSystems.map(decodeAnatomySystem), [encodedSystems]);
  const fixture = useMemo(() => encodedFixture && decodeAnatomySystem(encodedFixture), [encodedFixture]);
  const [Lab, setLab] = useState<ComponentType<AnatomyLabProps> | null>(null);
  const [state, setState] = useState<'loading' | 'error'>('loading');
  const loading = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const focusErrorAfterRetry = useRef(false);

  const open = useCallback((focusError = false) => {
    if (loading.current) return;
    loading.current = true;
    setState('loading');
    import('./AnatomyLab.tsx').then(
      (module) => { loading.current = false; setLab(() => module.default); },
      () => { loading.current = false; focusErrorAfterRetry.current = focusError; setState('error'); },
    );
  }, []);

  // With no cover to go back to, the lab's back button returns to the page the student came from, or the home page.
  const leave = useCallback(() => {
    // Do not use history.back(): the skip-to-content link can add #main to the
    // history stack, which would leave the student on the lab after one back.
    window.location.assign(sameOriginReferrerOrHome(document.referrer, window.location.origin));
  }, []);

  useEffect(() => { open(false); }, [open]);
  useEffect(() => {
    if (state === 'error' && focusErrorAfterRetry.current) {
      headingRef.current?.focus();
      focusErrorAfterRetry.current = false;
    }
  }, [state]);

  if (Lab) return <Lab {...props} systems={systems} fixture={fixture} autoOpen onExit={leave} />;

  if (state === 'loading') {
    return <p role="status" className="text-sm text-ink-soft" data-testid="anatomy-opening">opening the anatomy lab…</p>;
  }

  const wantsFixture = fixture && new URLSearchParams(window.location.search).has('fixture');
  const textSystems = systemsForView(systems, false, wantsFixture ? fixture : null);
  return (
    <div className="space-y-6">
      <div className="space-y-3 rounded-lg border border-line bg-surface p-4">
        <div role="alert">
          <h2 ref={headingRef} tabIndex={-1} className="text-lg text-ink">The anatomy lab could not open.</h2>
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => open(true)} className="min-h-11 rounded-md border border-control px-3 py-2 text-sm text-ink">Try again</button>
          <a href="/learn" className="inline-flex min-h-11 items-center text-sm underline">Browse the lessons</a>
        </div>
      </div>
      <AnatomyTextRecall systems={textSystems} drafts={props.drafts} />
    </div>
  );
}
