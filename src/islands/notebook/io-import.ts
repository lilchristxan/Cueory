/** Reading notebook files: a Markdown page and the JSON backup. Apart from io.ts, so the page does not load it before a file is chosen. */
import type { JSONContent } from '@tiptap/core';
import { courses, untitled } from './pages';

/** The line that opens a code block. A line such as "```word``` and more" is a sentence with code in it. */
const FENCE = /^(`{3,})[^`]*$/;

function parseInlineMarkdown(text: string): JSONContent[] {
  const nodes: JSONContent[] = [];
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) nodes.push({ type: 'text', text: text.slice(last, index) });
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push({ type: 'text', text: token.slice(2, -2), marks: [{ type: 'bold' }] });
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push({ type: 'text', text: token.slice(1, -1), marks: [{ type: 'italic' }] });
    } else if (token.startsWith('`') && token.endsWith('`')) {
      // The notebook has no code style, and one it does not know would make the editor open the whole page empty.
      nodes.push({ type: 'text', text: token.slice(1, -1) });
    } else if (token.startsWith('[')) {
      const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (m) nodes.push({ type: 'text', text: m[1]!, marks: [{ type: 'link', attrs: { href: m[2]! } }] });
      else nodes.push({ type: 'text', text: token });
    }
    last = index + token.length;
  }
  if (last < text.length) nodes.push({ type: 'text', text: text.slice(last) });
  return nodes.length ? nodes : [];
}

/** Import Markdown text into a page title and TipTap JSONContent document. */
export function importMarkdown(markdown: string, fallbackTitle = untitled): { title: string; doc: JSONContent } {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let title = fallbackTitle.replace(/\.(md|markdown|txt)$/i, '').trim() || untitled;
  let start = 0;

  while (start < lines.length && lines[start]!.trim() === '') start++;
  const firstHeading = /^#\s+(.*)$/s.exec(lines[start] ?? '');
  if (firstHeading) {
    title = firstHeading[1]!.trim() || title;
    start++;
  }

  const content: JSONContent[] = [];
  let i = start;
  while (i < lines.length) {
    const line = lines[i]!;
    if (line.trim() === '') {
      i++;
      continue;
    }
    const fence = FENCE.exec(line)?.[1];
    if (fence) {
      // Only backticks close it, at least as many as opened it. Any other line is part of the code.
      const closes = (text: string) => /^`+\s*$/.test(text) && text.startsWith(fence);
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !closes(lines[i]!)) {
        codeLines.push(lines[i]!);
        i++;
      }
      if (i < lines.length) i++;
      // Plain text with its line breaks, for the same reason as code inside a sentence.
      if (codeLines.some((codeLine) => codeLine.trim() !== '')) {
        content.push({
          type: 'paragraph',
          content: codeLines.flatMap((codeLine, n): JSONContent[] => [
            ...(n > 0 ? [{ type: 'hardBreak' }] : []),
            ...(codeLine ? [{ type: 'text', text: codeLine }] : []),
          ]),
        });
      }
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      content.push({ type: 'horizontalRule' });
      i++;
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/s.exec(line);
    if (heading) {
      content.push({
        type: 'heading',
        attrs: { level: heading[1]!.length },
        content: parseInlineMarkdown(heading[2]!.trim()),
      });
      i++;
      continue;
    }
    if (/^>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i]!)) {
        quoteLines.push(lines[i]!.replace(/^>\s?/, ''));
        i++;
      }
      content.push({
        type: 'blockquote',
        content: [{ type: 'paragraph', content: parseInlineMarkdown(quoteLines.join(' ').trim()) }],
      });
      continue;
    }
    if (/^[-*]\s+\[[ xX]\]\s+/.test(line)) {
      const items: JSONContent[] = [];
      while (i < lines.length && /^[-*]\s+\[[ xX]\]\s+/.test(lines[i]!)) {
        const m = /^[-*]\s+\[([ xX])\]\s+(.*)$/s.exec(lines[i]!)!;
        items.push({
          type: 'taskItem',
          attrs: { checked: m[1]!.toLowerCase() === 'x' },
          content: [{ type: 'paragraph', content: parseInlineMarkdown(m[2]!.trim()) }],
        });
        i++;
      }
      content.push({ type: 'taskList', content: items });
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      const items: JSONContent[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i]!)) {
        items.push({
          type: 'listItem',
          content: [{ type: 'paragraph', content: parseInlineMarkdown(lines[i]!.replace(/^[-*]\s+/, '').trim()) }],
        });
        i++;
      }
      content.push({ type: 'bulletList', content: items });
      continue;
    }
    if (/^\d+\.\s+/.test(line)) {
      const items: JSONContent[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i]!)) {
        items.push({
          type: 'listItem',
          content: [{ type: 'paragraph', content: parseInlineMarkdown(lines[i]!.replace(/^\d+\.\s+/, '').trim()) }],
        });
        i++;
      }
      content.push({ type: 'orderedList', content: items });
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length
      && lines[i]!.trim() !== ''
      && !FENCE.test(lines[i]!)
      && !/^(#{1,3})\s+/.test(lines[i]!)
      && !/^>\s?/.test(lines[i]!)
      && !/^[-*]\s+/.test(lines[i]!)
      && !/^\d+\.\s+/.test(lines[i]!)
      && !/^(-{3,}|\*{3,})$/.test(lines[i]!.trim())
    ) {
      paraLines.push(lines[i]!.trim());
      i++;
    }
    content.push({
      type: 'paragraph',
      content: parseInlineMarkdown(paraLines.join(' ')),
    });
  }

  return {
    title,
    doc: {
      type: 'doc',
      content: content.length ? content : [{ type: 'paragraph' }],
    },
  };
}

/** Import a Notebook JSON backup file into validated page inputs. */
export function importNotebookJson(
  raw: string,
  defaultCourseId = courses[0]!.id,
): Array<{ title: string; courseId: string; doc: JSONContent | null }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('This JSON file could not be read.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('This JSON file does not match a Cueory notebook backup.');
  }
  const obj = parsed as { pages?: unknown; title?: unknown; doc?: unknown; courseId?: unknown };
  const rawPages = Array.isArray(obj.pages) ? obj.pages : ('title' in obj || 'doc' in obj ? [obj] : null);
  if (!rawPages || rawPages.length === 0) {
    throw new Error('No notebook pages were found in this JSON file.');
  }

  const validCourses = new Set(courses.map((c) => c.id));
  return rawPages.map((entry, idx) => {
    if (!entry || typeof entry !== 'object') {
      throw new Error(`Page ${idx + 1} in this JSON file is not valid.`);
    }
    const item = entry as { title?: unknown; courseId?: unknown; doc?: unknown };
    const title = typeof item.title === 'string' && item.title.trim() ? item.title.trim() : untitled;
    const courseId = typeof item.courseId === 'string' && validCourses.has(item.courseId) ? item.courseId : defaultCourseId;
    const doc = item.doc && typeof item.doc === 'object' && (item.doc as { type?: unknown }).type === 'doc'
      ? (item.doc as JSONContent)
      : null;
    return { title, courseId, doc };
  });
}
