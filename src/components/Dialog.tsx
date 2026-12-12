import { X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { errorMessage } from "../lib/api";

export function Dialog({ title, onClose, busy = false, children }: {
  title: string;
  onClose: () => void;
  busy?: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => { node?.close(); };
  }, []);

  return (
    <dialog ref={dialog} className="dialog" aria-labelledby={titleId} onCancel={(event) => {
      event.preventDefault();
      if (!busy) onClose();
    }}>
      <header className="dialog-header">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="icon-button" onClick={onClose} disabled={busy} aria-label="关闭">
          <X size={20} />
        </button>
      </header>
      {children}
    </dialog>
  );
}

export function ConfirmDialog({ title, description, action, onConfirm, onClose, typed = false }: {
  title: string;
  description: string;
  action: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
  typed?: boolean;
}) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  return (
    <Dialog title={title} onClose={onClose} busy={busy}>
      <form onSubmit={async (event) => {
        event.preventDefault();
        if (busy || (typed && value !== "DELETE")) return;
        setError("");
        setBusy(true);
        try {
          await onConfirm();
          onClose();
        } catch (cause) {
          setError(errorMessage(cause, "操作未完成，请重试。"));
          setBusy(false);
        }
      }}>
        <p className="dialog-copy">{description}</p>
        {typed && <label className="field"><span>输入 DELETE 以确认</span><input value={value} onChange={(event) => setValue(event.target.value)} autoComplete="off" /></label>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="secondary-button" onClick={onClose} disabled={busy}>取消</button>
          <button className="danger-button" disabled={busy || (typed && value !== "DELETE")}>{busy ? "正在处理…" : action}</button>
        </div>
      </form>
    </Dialog>
  );
}
