import type { BreakIdea } from './breakideas';

/** Public sample text only. Choices stay in memory; nothing is saved or sent. */
export default function BreakIdeasList({ ideas }: { ideas: readonly BreakIdea[] }) {
  const list = ideas;

  return <div className="text-ink">
    <h2 id="break-list-heading" className="mt-8 text-lg font-bold">all the ideas</h2>
    {list.length > 0 ? <ul aria-labelledby="break-list-heading" className="mt-4 grid gap-4 max-sm:gap-0 max-sm:border-t max-sm:border-line sm:grid-cols-2 lg:grid-cols-3">
      {list.map(idea => <li key={idea.id} className="rounded-lg border border-line bg-surface p-5 max-sm:rounded-none max-sm:border-0 max-sm:border-b max-sm:bg-transparent max-sm:px-0 max-sm:py-4">{idea.text}</li>)}
    </ul> : <p className="mt-4">there are no break ideas here yet.</p>}
  </div>;
}
