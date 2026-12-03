'use client';

import { Check } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { useToast } from '@/components/providers/toast-provider';
import { Button } from '@/components/ui/button';
import { Field, Input, TextArea } from '@/components/ui/controls';
import { Sheet } from '@/components/ui/sheet';
import { api, ApiError, errorMessage } from '@/lib/api-client';
import type { CollectionRecord } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { invalidate } from '@/lib/use-api';
import { COLLECTION_SWATCHES, collectionColor } from './collection-parts';

interface Errors {
  name?: string;
  targetDate?: string;
}

export function CollectionEditor({
  open, onClose, collection, onSaved,
}: {
  open: boolean;
  onClose: () => void;
  collection?: CollectionRecord | null;
  onSaved?: (collection: CollectionRecord) => void;
}) {
  const toast = useToast();
  const formId = useId();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState<string>(COLLECTION_SWATCHES[0].value);
  const [startDate, setStartDate] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(collection?.name ?? '');
    setDescription(collection?.description ?? '');
    setColor(collection?.color ?? COLLECTION_SWATCHES[0].value);
    setStartDate(collection?.startDate ?? '');
    setTargetDate(collection?.targetDate ?? '');
    setErrors({});
    // Only re-seed when the drawer opens or the edited collection changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, collection?.id]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const next: Errors = {};
    if (!name.trim()) next.name = 'Give the collection a name';
    if (startDate && targetDate && targetDate < startDate) next.targetDate = 'Target date must be on or after the start date';
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      const input = {
        name: name.trim(),
        description: description.trim() || null,
        color,
        startDate: startDate || null,
        targetDate: targetDate || null,
      };
      const saved = collection
        ? (await api.collections.update(collection.id, input)).collection
        : (await api.collections.create(input)).collection;
      await invalidate('analytics', 'goals:');
      toast(collection ? 'Collection updated' : 'Collection created', { tone: 'success' });
      onSaved?.(saved);
      onClose();
    } catch (error) {
      if (error instanceof ApiError && error.status === 400) {
        setErrors({ name: error.fieldError('name'), targetDate: error.fieldError('targetDate') });
      }
      toast(errorMessage(error, 'Could not save collection'), { tone: 'error' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={collection ? 'Edit collection' : 'New collection'}
      description={collection ? undefined : 'Group goals into a focused sprint with its own graph and streak.'}
      footer={
        <div className="flex gap-3">
          <Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
          <Button type="submit" form={formId} className="flex-1" loading={saving}>
            {collection ? 'Save changes' : 'Create collection'}
          </Button>
        </div>
      }
    >
      <form id={formId} noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
        <Field label="Name" htmlFor={`${formId}-name`} error={errors.name}>
          <Input
            id={`${formId}-name`}
            data-autofocus
            placeholder="e.g. 20-day deep work sprint"
            value={name}
            maxLength={80}
            invalid={Boolean(errors.name)}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>

        <Field label="Description" htmlFor={`${formId}-description`} hint="Optional. What this collection is for.">
          <TextArea
            id={`${formId}-description`}
            value={description}
            maxLength={500}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Ship the portfolio before the end of the month."
            className="min-h-20"
          />
        </Field>

        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold">Color</span>
          <div role="radiogroup" aria-label="Collection color" className="flex flex-wrap gap-2.5">
            {COLLECTION_SWATCHES.map((swatch) => {
              const selected = swatch.value.toLowerCase() === color.toLowerCase();
              return (
                <button
                  key={swatch.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={swatch.label}
                  title={swatch.label}
                  onClick={() => setColor(swatch.value)}
                  className={cn(
                    'flex size-9 items-center justify-center rounded-full ring-offset-2 ring-offset-surface transition-[box-shadow,transform] duration-150 active:scale-[0.94]',
                    selected ? 'ring-2 ring-ink' : 'ring-1 ring-line hover:ring-line-strong',
                  )}
                >
                  <span className="flex size-7 items-center justify-center rounded-full" style={{ background: collectionColor(swatch.value) }}>
                    {selected ? (
                      <Check
                        className={cn('size-3.5', collectionColor(swatch.value) === 'var(--pg-ink)' ? 'text-canvas' : 'text-white')}
                        strokeWidth={3}
                        aria-hidden
                      />
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="border-t border-line pt-5">
          <p className="text-[15px] font-semibold">Sprint dates</p>
          <p className="text-[13px] text-ink-2">Optional. Adds a “Day 4 / 20” progress bar.</p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Field label="Start" htmlFor={`${formId}-start`}>
              <Input
                id={`${formId}-start`}
                type="date"
                className="num"
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
              />
            </Field>
            <Field label="Target" htmlFor={`${formId}-target`} error={errors.targetDate}>
              <Input
                id={`${formId}-target`}
                type="date"
                className="num"
                min={startDate || undefined}
                value={targetDate}
                invalid={Boolean(errors.targetDate)}
                onChange={(event) => setTargetDate(event.target.value)}
              />
            </Field>
          </div>
        </div>
      </form>
    </Sheet>
  );
}
