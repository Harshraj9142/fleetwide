// Minimal builders for Atlassian Document Format (Jira descriptions and comments).
type Node = Record<string, unknown>;

export const doc = (...content: Node[]): Node => ({ type: 'doc', version: 1, content });
export const text = (t: string, marks?: Node[]): Node => (marks?.length ? { type: 'text', text: t, marks } : { type: 'text', text: t });
export const strong = (t: string) => text(t, [{ type: 'strong' }]);
export const code = (t: string) => text(t, [{ type: 'code' }]);
export const link = (t: string, href: string) => text(t, [{ type: 'link', attrs: { href } }]);
export const p = (...content: (Node | string)[]): Node => ({
  type: 'paragraph',
  content: content.map((c) => (typeof c === 'string' ? text(c) : c)).filter((c) => (c as any).text !== ''),
});
export const h = (level: number, t: string): Node => ({ type: 'heading', attrs: { level }, content: [text(t)] });
export const codeBlock = (language: string, t: string): Node => ({ type: 'codeBlock', attrs: { language }, content: [text(t || ' ')] });
export const bullets = (items: Node[][]): Node => ({
  type: 'bulletList',
  content: items.map((c) => ({ type: 'listItem', content: [{ type: 'paragraph', content: c }] })),
});
export const panel = (panelType: 'info' | 'note' | 'success' | 'warning' | 'error', ...content: Node[]): Node => ({
  type: 'panel',
  attrs: { panelType },
  content,
});

/** Render text with `code spans` as ADF inline nodes. */
export function inline(s: string): Node[] {
  return s.split(/(`[^`]+`)/).filter(Boolean).map((part) => (part.startsWith('`') ? code(part.slice(1, -1)) : text(part)));
}
