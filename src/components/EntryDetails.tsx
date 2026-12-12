import { Link2, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { errorMessage } from "../lib/api";
import { shareExpiry, type MfaEntry } from "../types";
import { Dialog } from "./Dialog";

export function EntryDetails({ entry, onRename, onShare, onDelete, onClose }: {
  entry: MfaEntry;
  onRename: (labels: Pick<MfaEntry, "issuer" | "accountName">) => Promise<void>;
  onShare: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [issuer, setIssuer] = useState(entry.issuer);
  const [accountName, setAccountName] = useState(entry.accountName);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  return <Dialog title="管理条目" onClose={onClose} busy={busy}>
    {editing ? <form onSubmit={async (event) => {
      event.preventDefault();
      if (busy || !issuer.trim() || !accountName.trim()) return;
      setBusy(true);
      setError("");
      try {
        await onRename({ issuer: issuer.trim(), accountName: accountName.trim() });
        onClose();
      } catch (cause) {
        setError(errorMessage(cause, "修改名称失败，请重试。"));
        setBusy(false);
      }
    }}>
      <fieldset className="edit-fields" disabled={busy}>
        <label className="field"><span>服务名称</span><input required maxLength={160} value={issuer} onChange={(event) => setIssuer(event.target.value)} /></label>
        <label className="field"><span>账号</span><input required maxLength={255} value={accountName} onChange={(event) => setAccountName(event.target.value)} /></label>
      </fieldset>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="secondary-button" onClick={() => { setEditing(false); setError(""); }} disabled={busy}>返回</button>
        <button className="primary-button" disabled={busy || !issuer.trim() || !accountName.trim()}>{busy ? "正在保存…" : "保存名称"}</button>
      </div>
    </form> : <>
      <div className="share-target"><strong>{entry.issuer}</strong><span>{entry.accountName}</span></div>
      <p className="small-note">{entry.algorithm} · {entry.digits} 位 · 每 {entry.period} 秒更新</p>
      <div className="entry-actions">
        <button className="secondary-button" onClick={() => setEditing(true)}><Pencil size={17} />修改名称和账号</button>
        <button className="secondary-button" onClick={onShare}><Link2 size={17} />{entry.shareActive ? "管理分享链接" : "分享验证码"}</button>
      </div>
      {entry.shareActive && <p className="small-note">正在分享 · {shareExpiry(entry.shareExpiresAt)}</p>}
      <button className="text-danger" onClick={onDelete}><Trash2 size={17} />删除条目</button>
    </>}
  </Dialog>;
}
