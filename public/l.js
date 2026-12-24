// Locks the page behind the open site menu and puts it back when the menu closes (same rules as src/scripts/scrolllock.ts:
// overflow hidden on the page and the body fixed at its offset, restored exactly). The site menu's script loads this on the
// first open only, so it is not part of the script every page loads; after that it watches the menu itself.
// A menu link releases the page before the browser follows it, so a same-page link scrolls after the release.
const dialog = document.querySelector('#site-menu');
let undo;
const root = document.documentElement;
const body = document.body;
const keys = ['position', 'top', 'left', 'right', 'width', 'overflow', 'overscrollBehavior'];

function lock() {
  if (!dialog || !dialog.open || undo) return;
  const x = window.scrollX;
  const y = window.scrollY;
  const rootBefore = [root.style.overflow, root.style.overscrollBehavior];
  const bodyBefore = keys.map((key) => body.style[key]);
  root.style.overflow = 'hidden';
  root.style.overscrollBehavior = 'none';
  Object.assign(body.style, { position: 'fixed', top: `${-y}px`, left: `${-x}px`, right: '0', width: '100%', overflow: 'hidden', overscrollBehavior: 'none' });
  undo = () => {
    [root.style.overflow, root.style.overscrollBehavior] = rootBefore;
    keys.forEach((key, index) => { body.style[key] = bodyBefore[index]; });
    window.scrollTo(x, y);
  };
}

function release() {
  const done = undo;
  undo = undefined;
  if (done) done();
}

if (dialog) {
  dialog.addEventListener('toggle', () => (dialog.open ? lock() : release()));
  dialog.addEventListener('close', release);
  // Delegated, so result links the search draws later release the page too.
  dialog.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('a')) release();
  });
  lock();
}
