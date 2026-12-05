/** The modules of the top bar. */
export type WorkspaceKey = 'ops' | 'it' | 'master-data' | 'portfolio' | 'ai' | 'agents' | 'knowledge' | 'admin';

/** The workspace of an address, which the top bar highlights. */
export function workspaceOfPath(p: string): WorkspaceKey | 'home' {
  // A refusal of a section the person does not see belongs to none, as the home page.
  if (p === '/' || p === '/403') return 'home';
  if (p.startsWith('/admin')) return 'admin';
  if (p.startsWith('/ai')) return 'ai';
  if (p.startsWith('/agents')) return 'agents';
  if (p.startsWith('/master-data')) return 'master-data';
  if (p.startsWith('/portfolio')) return 'portfolio';
  if (p.startsWith('/knowledge')) return 'knowledge';
  if (p.startsWith('/it')) return 'it';
  if (p.startsWith('/settings')) return 'home';
  return 'ops';
}
