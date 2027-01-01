import type { ReactNode } from 'react';
import { loyaltyCostAsString, tryParseLoyaltyAbility, type Rule } from '@kindred-paths/shared';
import { bulletText, parseBullet } from '@/core/editor/rule-fields';
import { RuleTextArea } from './rule-text-area';
import './rule-fields.css';

const costs = ['+X', ...Array.from({ length: 25 }, (_, i) => loyaltyCostAsString(12 - i)), '-X'];

type Props = {
  rule: Rule;
  number: number;
  next?: Rule;
  raw: boolean;
  walker: boolean;
  grip: ReactNode;
  onChange: (value: string, field?: string) => void;
};

export function RuleFields({ rule, next, number, raw, walker, grip, onChange }: Props) {
  const bullet = !raw && parseBullet(rule);
  const parsed = walker && !raw && tryParseLoyaltyAbility(rule);
  const loyalty = parsed && parsed.success ? parsed : undefined;
  const cost = loyalty && loyaltyCostAsString(loyalty.cost);
  const intro = !raw && rule.variant === 'ability' && !bullet && !loyalty && !!parseBullet(next);
  const dash = intro && rule.content.endsWith(' {-}');
  const value = bullet ? bullet.body : dash ? rule.content.slice(0, -4) : loyalty?.content ?? rule.content;
  const variant = bullet ? 'bullet' : loyalty ? 'loyalty' : intro ? 'lead-in' : rule.variant;
  const placeholder = rule.variant === 'flavor' ? 'Add flavor text…'
    : rule.variant === 'inline-reminder' ? 'Reminder text…'
      : bullet ? 'Describe this option…' : 'Write rules text…';
  return <>
    <div className="rule-label">
      {grip}
      {variant.replaceAll('-', ' ')}
      {intro && <div className="bullet-options">
        <label><input type="checkbox" checked={dash} aria-label={`End rule ${number} with a dash`}
          onChange={event => onChange(event.target.checked ? value + ' {-}' : value)} /> End with —</label>
      </div>}
      {bullet && <div className="bullet-options">
        {!bullet.label && <button className="text-button"
          aria-label={`${bullet.label === undefined ? 'Add' : 'Remove'} label for rule ${number}`}
          onClick={() => onChange(bulletText({ ...bullet, label: bullet.label === undefined ? '' : undefined }))}>
          {bullet.label === undefined ? '+ Label' : 'Remove label'}
        </button>}
        <label><input type="checkbox" checked={bullet.indent} aria-label={`Indent rule ${number}`}
          onChange={event => onChange(bulletText({ ...bullet, indent: event.target.checked }))} /> Indent</label>
      </div>}
    </div>
    <div className={cost ? 'loyalty-fields' : bullet ? 'bullet-fields' : undefined}>
      {cost && <select className="loyalty-cost" data-sign={cost[0]} aria-label={`Loyalty cost for rule ${number}`}
        value={cost} onChange={event => onChange(event.target.value + ': ' + value)}>
        {!costs.includes(cost) && <option>{cost}</option>}
        {costs.map(choice => <option key={choice}>{choice}</option>)}
      </select>}
      {bullet && <span aria-hidden="true">•</span>}
      <div>
        {bullet && bullet.label !== undefined && <input className="bullet-name" placeholder="Mode name"
          aria-label={`Label for rule ${number}`} value={bullet.label}
          onChange={event => onChange(bulletText({ ...bullet, label: event.target.value }), 'label')} />}
        <RuleTextArea
          rows={Math.max(1, Math.min(7, Math.ceil(value.length / 52)))}
          aria-label={`Rule ${number} ${variant}`}
          placeholder={placeholder}
          value={value}
          onChange={body => onChange(bullet ? bulletText({ ...bullet, body }) : cost ? cost + ': ' + body : dash ? body + ' {-}' : body, 'body')}
        />
      </div>
    </div>
  </>;
}
