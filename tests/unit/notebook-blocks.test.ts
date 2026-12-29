import { describe, expect, it } from 'vitest';
import { blockOptions, filterBlocks, turnIntoOptions } from '../../src/islands/notebook/blocks';
import { matchShortcut, normalizeHref, slashContext } from '../../src/islands/notebook/shortcuts';

describe('notebook block catalogue', () => {
  it('lists the blocks of the approved menu in order', () => {
    expect(blockOptions.map((option) => option.label)).toEqual([
      'Text', 'Heading 1', 'Heading 2', 'Heading 3', 'Bulleted list', 'Numbered list', 'To-do', 'Toggle', 'Quote', 'Divider', 'Picture',
    ]);
  });

  it('offers only text-holding blocks in Turn into', () => {
    expect(turnIntoOptions.map((option) => option.kind)).not.toContain('divider');
    expect(turnIntoOptions.map((option) => option.kind)).not.toContain('picture');
    expect(turnIntoOptions).toHaveLength(9);
  });

  it('filters as you type', () => {
    expect(filterBlocks('').length).toBe(blockOptions.length);
    expect(filterBlocks('head').map((o) => o.label)).toEqual(['Heading 1', 'Heading 2', 'Heading 3']);
    expect(filterBlocks('heading 2').map((o) => o.label)).toEqual(['Heading 2']);
    expect(filterBlocks('NUM').map((o) => o.label)).toEqual(['Numbered list']);
    expect(filterBlocks('check').map((o) => o.label)).toEqual(['To-do']);
    expect(filterBlocks('zzz')).toEqual([]);
  });
});

describe('markdown shortcuts', () => {
  it('maps each marker to its block', () => {
    expect(matchShortcut('#')).toBe('h1');
    expect(matchShortcut('##')).toBe('h2');
    expect(matchShortcut('###')).toBe('h3');
    expect(matchShortcut('-')).toBe('bullet');
    expect(matchShortcut('1.')).toBe('number');
    expect(matchShortcut('12.')).toBe('number');
    expect(matchShortcut('[]')).toBe('todo');
    expect(matchShortcut('>')).toBe('quote');
  });

  it('ignores everything else', () => {
    for (const text of ['', '####', 'a #', '1', '1.5', 'x -', '- a', '[x]', '>>']) expect(matchShortcut(text), text).toBeNull();
  });
});

describe('slash menu context', () => {
  it('opens at the start of a line or after a space', () => {
    expect(slashContext('/')).toEqual({ query: '', length: 1 });
    expect(slashContext('/head')).toEqual({ query: 'head', length: 5 });
    expect(slashContext('note /to')).toEqual({ query: 'to', length: 3 });
    expect(slashContext('/heading 2')).toEqual({ query: 'heading 2', length: 10 });
  });

  it('stays closed inside words and addresses', () => {
    expect(slashContext('and/or')).toBeNull();
    expect(slashContext('https://x')).toBeNull();
    expect(slashContext('plain')).toBeNull();
    expect(slashContext('/a b c')).toBeNull();
  });
});

describe('link addresses', () => {
  it('accepts web and email addresses', () => {
    expect(normalizeHref('https://example.com/a')).toBe('https://example.com/a');
    expect(normalizeHref('example.com')).toBe('https://example.com/');
    expect(normalizeHref('me@example.com')).toBe('mailto:me@example.com');
  });

  it('rejects scripts, other schemes and junk', () => {
    for (const text of ['javascript:alert(1)', 'data:text/html,x', 'ftp://example.com', 'two words', '', '   ', 'localhost']) {
      expect(normalizeHref(text), text).toBeNull();
    }
  });
});
