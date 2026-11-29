import { useEffect, useState } from 'react';
import { pickIdea, type BreakIdea } from './breakideas';
import { order } from './cards';

/** Public sample text only. Choices stay in memory; nothing is saved or sent. */
export default function BreakIdeasList({ ideas }: { ideas: readonly BreakIdea[] }) {
  const [list, setList] = useState(() => [...ideas]);
  const [selected, setSelected] = useState<BreakIdea | null>(null);
  const [notice, setNotice] = useState('');
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  const shuffle = () => {
    const shuffled = order(list.map((_, index) => index), true).map(index => list[index]!);
    // A shuffle can draw the current order. Still give the student a visibly fresh list.
    if (shuffled.length > 1 && shuffled.every((idea, index) => idea.id === list[index]!.id)) {
      shuffled.push(shuffled.shift()!);
    }
    setList(shuffled);
    setNotice('the list is shuffled. all the same ideas are here in a new order.');
  };

  const showOne = () => {
    const idea = pickIdea(ideas, selected?.id, Math.random);
    setSelected(idea);
    setNotice(idea ? `one idea: ${idea.text}` : 'there are no break ideas here yet.');
  };

  return <div className="text-ink">
    <div className="flex flex-wrap gap-3">
      <button type="button" disabled={!ready || ideas.length === 0} onClick={showOne}
        aria-label="show me one"
        className="icon-button press bg-button text-on-button hover:bg-button-hover disabled:opacity-60">
        <svg viewBox="0 0 24 24" className="icon-line" aria-hidden="true" focusable="false"><path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z" /><path d="M18.5 16.5v4M16.5 18.5h4" /></svg>
      </button>
      <button type="button" disabled={!ready || list.length < 2} onClick={shuffle}
        aria-label="shuffle the ideas"
        className="icon-button press bg-page text-ink disabled:opacity-60">
        <svg viewBox="0 0 24 24" className="icon-line" aria-hidden="true" focusable="false"><path d="M4 7h3c5 0 5 10 10 10h3" /><path d="M4 17h3c1.6 0 2.7-.8 3.6-2" /><path d="M13.4 9c.9-1.2 2-2 3.6-2h3" /><path d="m17.5 4.5 2.5 2.5-2.5 2.5" /><path d="m17.5 14.5 2.5 2.5-2.5 2.5" /></svg>
      </button>
    </div>
    <p className="sr-only" role="status" aria-label="break idea update" aria-atomic="true">{notice}</p>
    {selected && <section className="mt-6 rounded-lg border border-control bg-surface p-6" aria-labelledby="one-idea-heading">
      <h2 id="one-idea-heading" className="text-sm font-bold">one idea to try</h2>
      <p className="mt-2 text-xl" data-testid="picked-break-idea">{selected.text}</p>
    </section>}
    <h2 id="break-list-heading" className="sr-only">all the ideas</h2>
    {list.length > 0 ? <ul aria-labelledby="break-list-heading" className="enter-list mt-4 grid gap-4 max-sm:gap-0 max-sm:border-t max-sm:border-line sm:grid-cols-2 lg:grid-cols-3">
      {list.map(idea => <li key={idea.id} className="rounded-lg border border-line bg-surface p-5 max-sm:rounded-none max-sm:border-0 max-sm:border-b max-sm:bg-transparent max-sm:px-0 max-sm:py-4">{idea.text}</li>)}
    </ul> : <p className="mt-4">there are no break ideas here yet.</p>}
  </div>;
}
