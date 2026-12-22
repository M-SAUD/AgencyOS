import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog as AccessibleDialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

export function Modal({
  title,
  description,
  children,
  onClose,
  saving,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  onClose: () => void;
  saving: boolean;
}) {
  const [dirty, setDirty] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const previousField = useRef<HTMLElement | null>(null);
  const close = () => {
    if (saving) return;
    if (dirty && !confirm) {
      previousField.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setConfirm(true);
    } else if (!confirm) onClose();
  };
  useEffect(() => {
    if (confirm) keepEditing.current?.focus();
  }, [confirm]);
  return (
    <AccessibleDialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        className="modal-card"
        showCloseButton={false}
        aria-labelledby="modal-title"
        aria-describedby={description ? "modal-description" : undefined}
        onOpenAutoFocus={() => {
          opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={(event) => {
          if (opener.current?.isConnected) {
            event.preventDefault();
            opener.current.focus();
          }
        }}
      >
        <header className="modal-heading">
          <div>
            <DialogTitle id="modal-title">{title}</DialogTitle>
            {description && (
              <DialogDescription id="modal-description">{description}</DialogDescription>
            )}
          </div>
          <DialogClose asChild>
            <button className="icon-button" aria-label="Close dialog" disabled={saving || confirm}>
              <X size={18} />
            </button>
          </DialogClose>
        </header>
        {confirm && (
          <div className="modal-body form-grid">
            <h3>Discard your changes?</h3>
            <p>Anything you entered in this form will be lost.</p>
            <div className="form-action-row">
              <Button ref={keepEditing} onClick={() => {
                setConfirm(false);
                requestAnimationFrame(() => previousField.current?.focus());
              }}>Keep editing</Button>
              <Button variant="outline" onClick={onClose}>Discard changes</Button>
            </div>
          </div>
        )}
        <div className="modal-body" style={confirm ? { display: "none" } : undefined}
          onChange={(event) => {
            if (event.target instanceof HTMLElement && event.target.closest("form")) setDirty(true);
          }}>{children}</div>
      </DialogContent>
    </AccessibleDialog>
  );
}
