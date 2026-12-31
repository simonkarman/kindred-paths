'use client';
import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

export function CopyChat({ id, compact = false }: { id: string; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  const reference = 'chat:' + id;
  return <button type="button" className="copy-chat-id" aria-label={copied ? 'Copied chat ID' : 'Copy chat ID'}
    title="Copy chat ID to reference this conversation in Kindred, Codex or Claude" onClick={async () => {
      try {
        await navigator.clipboard.writeText(reference);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        window.prompt('Copy this chat reference', reference);
      }
    }}>{copied ? <Check size={14} /> : <Copy size={14} />}
    {!compact && (copied ? 'Copied' : 'Copy ID')}
  </button>;
}
