'use client';

import { useEffect, useState } from 'react';
import { Check, Copy, KeyRound } from 'lucide-react';
import { appFetch } from '@/lib/app-fetch';
import { EditorDialog } from './editor/dialog';
import './mcp-keys.css';

type AccessKey = { id: string; name: string; role: 'viewer' | 'editor'; hint: string; created: string };
type Result = { keys: AccessKey[]; token?: string };

async function request(action?: object): Promise<Result> {
  const response = await appFetch('/api/mcp/keys', action ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action),
  } : { cache: 'no-store' });
  const result = await response.json();
  if (!response.ok || !Array.isArray(result.keys)) throw new Error(result.error || 'Sign in again to manage keys.');
  return result;
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [status, setStatus] = useState('');
  return <button type="button" aria-label={'Copy ' + label} className="mcp-copy" onClick={async () => {
    try { await navigator.clipboard.writeText(value); setStatus('Copied'); }
    catch { setStatus('Select text to copy'); }
    setTimeout(() => setStatus(''), 2400);
  }}>{status === 'Copied' ? <Check size={14} /> : <Copy size={14} />} {status || 'Copy'}</button>;
}

function Setup() {
  const [tab, setTab] = useState('Codex');
  const endpoint = location.origin + '/mcp';
  const command = tab === 'Codex'
    ? 'codex mcp add kindred-paths-pilot --url ' + endpoint + ' --bearer-token-env-var KINDRED_PATHS_CODEX_KEY'
    : 'claude mcp add --transport http kindred-paths-pilot ' + endpoint + ' --header "Authorization: Bearer $KINDRED_PATHS_CLAUDE_KEY"';
  return <section>
    <div className="mcp-tabs">
      {['Codex', 'Claude', 'Claude Code'].map(name =>
        <button key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}
    </div>
    {tab === 'Claude' ? <p>In Settings → Connectors, add a custom connector with the server URL above.
      Choose <strong>API key</strong> and <strong>Authorization: Bearer</strong>. Paste only the key.</p> : <>
      {tab === 'Codex'
        ? <p>Set <code>KINDRED_PATHS_CODEX_KEY</code> in the environment that starts Codex.
          Run this once in your terminal, then restart Codex.</p>
        : <p>Set <code>KINDRED_PATHS_CLAUDE_KEY</code> in your shell. Run this in the project where you use Claude Code.
          The expanded key is stored in your local Claude configuration.</p>}
      <div className="mcp-copy-row"><code>{command}</code><CopyButton key={tab} label="command" value={command} /></div>
    </>}
  </section>;
}

function KeyManager({ close }: { close: () => void }) {
  const [keys, setKeys] = useState<AccessKey[]>();
  const [name, setName] = useState('');
  const [role, setRole] = useState('viewer');
  const [secret, setSecret] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    request().then(result => setKeys(result.keys)).catch(() => setError('Could not load keys. Sign in again or reopen this dialog.'));
  }, []);

  async function submit(action: object) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await request(action);
      setKeys(result.keys);
      setConfirm('');
      if (result.token) {
        setSecret(result.token);
        setName('');
        setRole('viewer');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change keys. Reopen this dialog to check.');
    } finally { setBusy(false); }
  }

  return <EditorDialog title="MCP keys" onClose={() => { if (!busy) close(); }} initialFocus="name">
    <div className="mcp-manager">
      <section>
        <p>Connect an assistant to all saved cards, including private sets. Use a separate key for each connection.</p>
        <div className="mcp-copy-row"><code>{location.origin}/mcp</code><CopyButton label="server URL" value={location.origin + '/mcp'} /></div>
      </section>
      {secret ? <section className="mcp-secret">
        <strong>Save the key for {keys?.[0]?.name} now</strong>
        <p>You’ll only see it once. Keep it out of chats and source files.</p>
        <div className="mcp-copy-row"><code>{secret}</code><CopyButton label="key" value={secret} /></div>
        <button className="mcp-primary" onClick={() => setSecret('')}>I’ve saved it</button>
      </section> : <section>
        <form onSubmit={event => {
          event.preventDefault();
          void submit({ action: 'create', name, role });
        }}>
          <label>Key name<input data-dialog-field="name" value={name} placeholder="e.g. Codex on Mac"
            autoComplete="off" maxLength={60} required onChange={event => setName(event.target.value)} /></label>
          <label>Access<select value={role} onChange={event => setRole(event.target.value)}>
            <option value="viewer">Read only</option><option value="editor">Editor</option>
          </select></label>
          <button className="mcp-primary" disabled={busy || !keys || !name.trim()} type="submit">Create key</button>
        </form>
        {role === 'editor' ? <p className="mcp-warning">Can also read saved chats and directly create, update and soft-delete cards.
          Changes to public cards go live immediately.</p> : <p>Can search, read, render and validate cards. Cannot save changes.</p>}
      </section>}
      {error && <p role="alert">{error}</p>}
      <Setup />
      {!secret && <section>
        <strong>Active keys{keys && ' · ' + keys.length}</strong>
        {!keys && !error && <p>Loading keys…</p>}
        {keys?.map(key => <div className="mcp-item" key={key.id}>
          <div><strong>{key.name}</strong><p>{key.role === 'viewer' ? 'Read only' : 'Editor'} · ••••{key.hint} ·
            {' '}{new Date(key.created).toLocaleDateString()}</p></div>
          {confirm === key.id ? <>
            <button disabled={busy} onClick={() => setConfirm('')}>Cancel</button>
            <button className="mcp-warning" disabled={busy} onClick={() => void submit({ action: 'revoke', id: key.id })}>Revoke now</button>
          </> : <button disabled={busy} onClick={() => setConfirm(key.id)}>Revoke</button>}
        </div>)}
      </section>}
    </div>
  </EditorDialog>;
}

export function McpKeys() {
  const [open, setOpen] = useState(false);
  return <>
    <button className="mcp-open" title="MCP keys" aria-label="MCP keys" onClick={() => setOpen(true)}>
      <KeyRound size={15} /><span>MCP</span>
    </button>
    {open && <KeyManager close={() => setOpen(false)} />}
  </>;
}
