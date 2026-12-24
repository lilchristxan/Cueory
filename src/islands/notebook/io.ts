import type { JSONContent } from '@tiptap/core';
import { courses, untitled, type NotebookPage } from './pages';

export interface NotebookBackup {
  version: 1;
  exportedAt: string;
  pages: Array<{
    title: string;
    courseId: string;
    doc: JSONContent | null;
  }>;
}

export function safeFilename(title: string, ext: 'md' | 'json'): string {
  const slug = (title || untitled)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${slug || 'untitled'}.${ext}`;
}

function inlineToMarkdown(nodes: readonly JSONContent[] | undefined): string {
  if (!nodes) return '';
  return nodes
    .map((node) => {
      if (node.type === 'hardBreak') return '  \n';
      if (node.type !== 'text') return '';
      let text = node.text ?? '';
      for (const mark of node.marks ?? []) {
        if (mark.type === 'code') text = `\`${text}\``;
        else if (mark.type === 'bold') text = `**${text}**`;
        else if (mark.type === 'italic') text = `*${text}*`;
        else if (mark.type === 'strike') text = `~~${text}~~`;
        else if (mark.type === 'link' && typeof mark.attrs?.href === 'string') {
          text = `[${text}](${mark.attrs.href})`;
        }
      }
      return text;
    })
    .join('');
}

function listItemsToMarkdown(items: readonly JSONContent[] | undefined, ordered: boolean, task: boolean): string[] {
  if (!items) return [];
  return items.map((item, idx) => {
    const prefix = task
      ? `- [${item.attrs?.checked ? 'x' : ' '}] `
      : ordered
        ? `${idx + 1}. `
        : '- ';
    const content = (item.content ?? [])
      .map((child) => (child.type === 'paragraph' ? inlineToMarkdown(child.content) : nodeToMarkdown(child)))
      .filter(Boolean)
      .join('\n  ');
    return `${prefix}${content}`;
  });
}

function tableToMarkdown(node: JSONContent): string {
  const rows = (node.content ?? []).filter((r) => r.type === 'tableRow');
  if (!rows.length) return '';
  const matrix = rows.map((row) =>
    (row.content ?? []).map((cell) =>
      (cell.content ?? [])
        .map((c) => inlineToMarkdown(c.content))
        .join(' ')
        .replace(/[\\|]/g, '\\$&')
        .trim(),
    ),
  );
  const cols = Math.max(...matrix.map((r) => r.length), 1);
  const pad = (r: string[]) => Array.from({ length: cols }, (_, i) => r[i] ?? '');
  const header = `| ${pad(matrix[0]!).join(' | ')} |`;
  const sep = `| ${Array.from({ length: cols }, () => '---').join(' | ')} |`;
  const body = matrix.slice(1).map((r) => `| ${pad(r).join(' | ')} |`);
  return [header, sep, ...body].join('\n');
}

function nodeToMarkdown(node: JSONContent): string {
  switch (node.type) {
    case 'heading': {
      const level = Math.min(Math.max(Number(node.attrs?.level ?? 1), 1), 6);
      return `${'#'.repeat(level)} ${inlineToMarkdown(node.content)}`;
    }
    case 'paragraph':
      return inlineToMarkdown(node.content);
    case 'bulletList':
      return listItemsToMarkdown(node.content, false, false).join('\n');
    case 'orderedList':
      return listItemsToMarkdown(node.content, true, false).join('\n');
    case 'taskList':
      return listItemsToMarkdown(node.content, false, true).join('\n');
    case 'blockquote':
      return (node.content ?? [])
        .map((child) => nodeToMarkdown(child))
        .join('\n')
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n');
    case 'callout':
      return (node.content ?? [])
        .map((child) => nodeToMarkdown(child))
        .join('\n')
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n');
    case 'codeBlock': {
      const lang = typeof node.attrs?.language === 'string' ? node.attrs.language : '';
      const code = (node.content ?? []).map((n) => n.text ?? '').join('');
      return `\`\`\`${lang}\n${code}\n\`\`\``;
    }
    case 'horizontalRule':
      return '---';
    case 'table':
      return tableToMarkdown(node);
    default:
      return (node.content ?? []).map((child) => nodeToMarkdown(child)).filter(Boolean).join('\n\n');
  }
}

/** Export a single notebook page as Markdown. */
export function exportPageMarkdown(page: Pick<NotebookPage, 'title' | 'doc'>): string {
  const title = (page.title || untitled).trim();
  const blocks = (page.doc?.content ?? []).map(nodeToMarkdown).filter((b) => b.length > 0);
  return [`# ${title}`, ...blocks].join('\n\n') + '\n';
}

/** Export one or more notebook pages as a versioned JSON backup. */
export function exportPagesJson(pages: readonly NotebookPage[], now = new Date()): string {
  const backup: NotebookBackup = {
    version: 1,
    exportedAt: now.toISOString(),
    pages: pages
      .filter((p) => !p.trashed)
      .map((p) => ({
        title: p.title || untitled,
        courseId: p.courseId,
        doc: p.doc,
      })),
  };
  return JSON.stringify(backup, null, 2) + '\n';
}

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
  const firstHeading = /^#\s+(.+)$/.exec(lines[start] ?? '');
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
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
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
        const m = /^[-*]\s+\[([ xX])\]\s+(.*)$/.exec(lines[i]!)!;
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
