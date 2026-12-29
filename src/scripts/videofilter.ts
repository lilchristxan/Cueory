/** Video library filter: shows the filter buttons (they need JavaScript) and hides sections that don't match. */
export function initVideoFilter(root: ParentNode = document): void {
  const group = root.querySelector<HTMLElement>('[data-vl-filters]');
  if (!group) return;
  const buttons = [...group.querySelectorAll<HTMLButtonElement>('button[data-vl-filter]')];
  const sections = [...root.querySelectorAll<HTMLElement>('[data-vl-kind]')];
  const apply = (filter: string) => {
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.vlFilter === filter));
    for (const section of sections) section.hidden = !(filter === 'all' || section.dataset.vlKind === filter);
  };
  for (const button of buttons) button.addEventListener('click', () => apply(button.dataset.vlFilter ?? 'all'));
  group.hidden = false;
  apply('all');
}
