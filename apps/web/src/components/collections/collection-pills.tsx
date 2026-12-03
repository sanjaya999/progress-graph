'use client';

import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { ColorDot } from './collection-parts';

export const ALL_COLLECTIONS = 'all';

const pill = 'inline-flex shrink-0 items-center gap-1.5 rounded-full border font-semibold transition-[background-color,border-color,color,transform,box-shadow] duration-150 active:scale-[0.97]';

/** `All · ●Collection · ●Collection · + New` — selected state is a solid ink pill. */
export function CollectionPills({
  collections, value, onChange, onNew, allLabel = 'All', size = 'sm', label = 'Filter by collection', className, counts,
}: {
  collections: Array<{ id: string; name: string; color: string }>;
  value: string;
  onChange: (value: string) => void;
  onNew?: () => void;
  allLabel?: ReactNode;
  size?: 'sm' | 'md';
  label?: string;
  className?: string;
  counts?: Record<string, number>;
}) {
  const sizing = size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-10 px-4 text-sm';
  const options = [{ id: ALL_COLLECTIONS, name: '', color: '' }, ...collections];
  return (
    <div className={cn('no-scrollbar -mx-1 flex items-center gap-2 overflow-x-auto px-1 py-1', className)}>
      <div role="radiogroup" aria-label={label} className="flex gap-2">
        {options.map((option) => {
          const selected = option.id === value;
          const isAll = option.id === ALL_COLLECTIONS;
          const count = counts?.[option.id];
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(option.id)}
              className={cn(
                pill,
                sizing,
                selected
                  ? 'border-primary bg-primary text-primary-ink'
                  : 'border-line bg-surface text-ink shadow-pill hover:border-line-strong',
              )}
            >
              {isAll ? null : <ColorDot color={option.color} className={cn('size-2', selected && 'ring-1 ring-primary-ink/40')} />}
              <span className="max-w-[180px] truncate">{isAll ? allLabel : option.name}</span>
              {count !== undefined ? <span className={cn('num text-xs', selected ? 'opacity-70' : 'text-ink-2')}>{count}</span> : null}
            </button>
          );
        })}
      </div>
      {onNew ? (
        <button
          type="button"
          onClick={onNew}
          className={cn(pill, sizing, 'border-dashed border-line-strong text-ink-2 hover:border-ink hover:text-ink')}
        >
          <Plus className="size-3.5" aria-hidden /> New
        </button>
      ) : null}
    </div>
  );
}
