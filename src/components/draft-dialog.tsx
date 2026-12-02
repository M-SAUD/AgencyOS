import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";

type DraftDialogProps = {
  open: boolean;
  title: string;
  description: string;
  onClose: () => void;
  busy?: boolean;
  children: ReactNode;
};

export function DraftDialog({ open, ...props }: DraftDialogProps) {
  return open ? <DraftDialogBody {...props} /> : null;
}

function DraftDialogBody({ title, description, onClose, busy, children }: Omit<DraftDialogProps, "open">) {
  const [confirm, setConfirm] = useState(false);
  const dirty = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const keepEditing = useRef<HTMLButtonElement>(null);

  const requestClose = () => {
    if (busy || content.current?.querySelector('form[aria-busy="true"]')) return;
    if (!dirty.current) {
      onClose();
      return;
    }
    if (confirm) return;
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setConfirm(true);
  };
  useLayoutEffect(() => {
    if (confirm) keepEditing.current?.focus();
  }, [confirm]);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) requestClose(); }}>
      <DialogContent ref={content} className="studio-dialog draft-dialog" showCloseButton={false}
        onOpenAutoFocus={(event) => {
          opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          const firstField = Array.from(content.current?.querySelectorAll<HTMLElement>("input,select,textarea") ?? [])
            .find((field) => field.getClientRects().length && !field.matches(":disabled,[type=hidden]"));
          if (firstField) {
            event.preventDefault();
            firstField.focus();
          }
        }}
        onCloseAutoFocus={(event) => {
          if (!opener.current?.isConnected) return;
          event.preventDefault();
          opener.current.focus();
        }}>
        <div className="draft-dialog-heading">
          <div>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={requestClose} disabled={busy || confirm} aria-label="Close dialog">
            <X aria-hidden="true" />
          </Button>
        </div>
        {confirm && <div className="form-grid" role="group" aria-label="Discard unsaved changes">
          <p>Discard your unsaved changes?</p>
          <div className="form-action-row">
            <Button type="button" ref={keepEditing} onClick={() => {
              setConfirm(false);
              requestAnimationFrame(() => previousFocus.current?.focus());
            }}>Keep editing</Button>
            <Button type="button" variant="outline" onClick={onClose}>Discard changes</Button>
          </div>
        </div>}
        <div hidden={confirm} onChangeCapture={() => { dirty.current = true; }}>
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}
