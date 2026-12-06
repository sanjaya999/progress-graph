'use client';

import { ASSISTANT_PROVIDER_PRESETS } from '@progress-graph/core';
import type { AssistantConnectionTest, AssistantSettings } from '@progress-graph/core';
import { useId, useState } from 'react';
import { useToast } from '@/components/providers/toast-provider';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm';
import { ErrorNotice, Field, Input, PillGroup, SectionHeader, Skeleton } from '@/components/ui/controls';
import { api, ApiError, errorMessage } from '@/lib/api-client';
import { useApi } from '@/lib/use-api';

const PRESETS = [
  ...ASSISTANT_PROVIDER_PRESETS.map(({ id, label }) => ({ value: id, label })),
  { value: 'custom', label: 'Custom' },
];

function presetFor(baseUrl: string) {
  return ASSISTANT_PROVIDER_PRESETS.find((preset) => preset.baseUrl === baseUrl.trim().replace(/\/+$/, ''))?.id ?? 'custom';
}

function tokens(count: number) {
  return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(count);
}

/** Profile section: connect any OpenAI-compatible endpoint with the person's own key. */
export function AssistantSettingsSection() {
  const settings = useApi('assistant:settings', api.assistant.settings);
  return (
    <section id="assistant" aria-labelledby="assistant-heading" className="scroll-mt-24">
      <SectionHeader
        title={<span id="assistant-heading">AI assistant</span>}
        subtitle="Any OpenAI-compatible provider, with your own key. The key is encrypted and never shown again."
      />
      <div className="pt-5">
        {settings.data ? (
          <SettingsForm
            key={`${settings.data.settings.baseUrl}:${settings.data.settings.model}:${settings.data.settings.keyHint}`}
            settings={settings.data.settings}
            onSaved={(next) => settings.mutate(() => ({ settings: next }))}
            onRemoved={() => void settings.reload()}
          />
        ) : settings.error ? (
          <ErrorNotice message={errorMessage(settings.error)} onRetry={settings.reload} />
        ) : (
          <Skeleton className="h-64" />
        )}
      </div>
    </section>
  );
}

function SettingsForm({ settings, onSaved, onRemoved }: {
  settings: AssistantSettings;
  onSaved: (settings: AssistantSettings) => void;
  onRemoved: () => void;
}) {
  const toast = useToast();
  const ids = { url: useId(), key: useId(), model: useId(), models: useId() };
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl ?? ASSISTANT_PROVIDER_PRESETS[0].baseUrl);
  const [model, setModel] = useState(settings.model ?? ASSISTANT_PROVIDER_PRESETS[0].model);
  const [apiKey, setApiKey] = useState('');
  const [test, setTest] = useState<AssistantConnectionTest | null>(null);
  const [busy, setBusy] = useState<'test' | 'save' | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const key = apiKey.trim() ? { apiKey: apiKey.trim() } : {};

  function choose(id: string) {
    const preset = ASSISTANT_PROVIDER_PRESETS.find((entry) => entry.id === id);
    setTest(null);
    setBaseUrl(preset?.baseUrl ?? '');
    if (preset) setModel(preset.model);
  }

  async function run(kind: 'test' | 'save') {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'test') {
        setTest(await api.assistant.test({ baseUrl, ...key }));
      } else {
        const { settings: next } = await api.assistant.saveSettings({ baseUrl, model, ...key });
        toast('Assistant connected', { tone: 'success' });
        onSaved(next);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure : new Error(String(failure)));
    } finally {
      setBusy(null);
    }
  }

  const fieldError = (path: string) => (error instanceof ApiError ? error.fieldError(path) : undefined);
  const { usage } = settings;

  return (
    <div className="flex flex-col gap-5">
      <PillGroup label="Provider" options={PRESETS} value={presetFor(baseUrl)} onChange={choose} size="sm" />
      <Field label="Base URL" htmlFor={ids.url} error={fieldError('baseUrl')}>
        <Input
          id={ids.url}
          value={baseUrl}
          onChange={(event) => {
            setBaseUrl(event.target.value);
            setTest(null);
          }}
          placeholder="https://api.example.com/v1"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
        />
      </Field>
      <Field label="API key" htmlFor={ids.key} hint={settings.hasKey ? `Saved key ${settings.keyHint ?? ''}. Leave empty to keep it.` : undefined}>
        <Input
          id={ids.key}
          type="password"
          value={apiKey}
          onChange={(event) => {
            setApiKey(event.target.value);
            setTest(null);
          }}
          placeholder={settings.hasKey ? '••••••••' : 'Paste your key'}
          autoComplete="off"
        />
      </Field>
      <Field label="Model" htmlFor={ids.model} error={fieldError('model')}>
        <Input
          id={ids.model}
          value={model}
          onChange={(event) => setModel(event.target.value)}
          list={test?.ok ? ids.models : undefined}
          autoComplete="off"
          spellCheck={false}
        />
        {test?.ok ? <datalist id={ids.models}>{test.models.map((id) => <option key={id} value={id} />)}</datalist> : null}
      </Field>
      {test ? (
        <p role="status" className={test.ok ? 'text-[13px] font-medium text-done' : 'text-[13px] font-medium text-miss'}>
          {test.ok ? `Connected · ${test.models.length} models available` : test.error ?? 'Could not connect'}
        </p>
      ) : null}
      {error && !fieldError('baseUrl') && !fieldError('model') ? <ErrorNotice message={errorMessage(error)} /> : null}
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" loading={busy === 'test'} disabled={!baseUrl.trim() || busy !== null} onClick={() => run('test')}>
          Test connection
        </Button>
        <Button loading={busy === 'save'} disabled={!baseUrl.trim() || !model.trim() || busy !== null} onClick={() => run('save')}>
          Save
        </Button>
        {settings.configured ? (
          <Button variant="danger" className="ml-auto" onClick={() => setConfirmRemove(true)}>Disconnect</Button>
        ) : null}
      </div>

      {settings.configured ? (
        <div className="grid grid-cols-2 divide-x divide-line border-y border-line">
          <div className="py-4 pr-4">
            <p className="text-[13px] font-medium text-ink-2">Prompt cache hits</p>
            <p className="num mt-1 text-[26px] font-bold leading-none tracking-[-0.03em]">
              {usage.cacheHitRate === null ? '—' : `${Math.round(usage.cacheHitRate * 100)}%`}
            </p>
          </div>
          <div className="py-4 pl-4">
            <p className="text-[13px] font-medium text-ink-2">Tokens</p>
            <p className="num mt-1 text-[15px] text-ink">
              {tokens(usage.cachedTokens)} cached of {tokens(usage.promptTokens)} in · {tokens(usage.completionTokens)} out
            </p>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        title="Disconnect the assistant?"
        body="Your saved key is deleted. Chats stay until you delete them."
        confirmLabel="Disconnect"
        onConfirm={async () => {
          try {
            await api.assistant.removeSettings();
            onRemoved();
          } catch (failure) {
            toast(errorMessage(failure), { tone: 'error' });
            throw failure;
          }
        }}
      />
    </div>
  );
}
