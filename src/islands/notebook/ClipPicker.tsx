import { useEffect, useRef, useState } from 'react';
import { defaultDestination, type Destination } from './clipdestination';
import { cleanText, type Clip } from './clips';
import { courses, topPagesOf, untitled, type NotebookPage } from './pages';

interface Props {
  clip: Clip;
  path: string;
  pages: readonly NotebookPage[];
  currentId: string | null;
  signedIn: boolean;
  signInHref: string;
  onSave: (destination: Destination) => void;
  onCancel: () => void;
}

/** "Save to notes": choose a notebook and a page (or a new page). Starts on the course's notebook, or the anatomy lab's. */
export function ClipPicker({ clip, path, pages, currentId, signedIn, signInHref, onSave, onCancel }: Props) {
  const start = defaultDestination(path, pages, currentId);
  const [courseId, setCourseId] = useState(start.courseId);
  const [pageId, setPageId] = useState<string>(start.pageId);
  const first = useRef<HTMLSelectElement>(null);
  const options = topPagesOf(pages, courseId);

  useEffect(() => {
    first.current?.focus();
  }, []);

  const preview = clip.kind === 'text' ? cleanText(clip.text).slice(0, 140) : clip.alt || 'Picture';

  return (
    <div
      className="notes-picker"
      role="dialog"
      aria-label="Save to notes"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <p className="notes-picker-preview">{preview}</p>
      {signedIn ? null : <p className="notes-picker-note"><a href={signInHref}>Sign in to save</a></p>}
      <label className="notes-picker-field">
        Notebook
        <select
          ref={first}
          value={courseId}
          onChange={(event) => {
            setCourseId(event.target.value);
            const last = topPagesOf(pages, event.target.value).at(-1);
            setPageId(last ? last.id : 'new');
          }}
        >
          {courses.map((course) => (
            <option key={course.id} value={course.id}>{course.name}</option>
          ))}
        </select>
      </label>
      <label className="notes-picker-field">
        Page
        <select value={pageId} onChange={(event) => setPageId(event.target.value)}>
          {options.map((page) => (
            <option key={page.id} value={page.id}>{page.title || untitled}</option>
          ))}
          <option value="new">New page</option>
        </select>
      </label>
      <div className="notes-picker-actions">
        <button type="button" className="nb-button nb-button-quiet" onClick={onCancel}>Cancel</button>
        <button type="button" className="nb-button" onClick={() => onSave({ courseId, pageId })}>Save</button>
      </div>
    </div>
  );
}
