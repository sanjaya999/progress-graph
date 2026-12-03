'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from './button';
import { Sheet } from './sheet';

export function ConfirmDialog({
  open, onClose, onConfirm, title, body, confirmLabel = 'Delete', destructive = true,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      variant="modal"
      size="sm"
      title={title}
      footer={
        <div className="flex gap-3">
          <Button variant="secondary" className="flex-1" onClick={onClose} data-autofocus>Cancel</Button>
          <Button
            variant={destructive ? 'danger' : 'primary'}
            className="flex-1"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
                onClose();
              } catch {
                // The caller reports the failure; keep the dialog open to retry.
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="text-[15px] text-ink-2">{body}</div>
    </Sheet>
  );
}
