import type { JSONContent } from '@tiptap/core';
import { untitled, type NotebookPage } from './pages';

export { importMarkdown, importNotebookJson } from './io-import';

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
