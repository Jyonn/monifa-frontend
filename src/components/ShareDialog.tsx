import { Check, Copy, Link2, ShieldAlert } from "lucide-react";
import { useState } from "react";
import * as api from "../lib/api";
import { shareExpiry, type MfaEntry } from "../types";
import { Dialog } from "./Dialog";

export function ShareDialog({ entry, onClose, onChange, onBusyChange }: {
  entry: MfaEntry;
  onClose: () => void;
  onChange: (result: { active: boolean; expiresAt: string | null }) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [duration, setDuration] = useState("3600");
  const [generated, setGenerated] = useState<{ url: string; expiresAt: string | null }>();
  const [step, setStep] = useState<"form" | "replace" | "revoke">("form");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  async function changeShare(revoke: boolean) {
    setBusy(true);
    onBusyChange(true);
    setError("");
    try {
      if (revoke) {
        await api.revokeShare(entry.id);
        onChange({ active: false, expiresAt: null });
        onClose();
      } else {
        const result = await api.createShare(entry.id, duration === "never" ? null : Number(duration));
        const url = `${window.location.origin}${window.location.pathname}#/share/${result.token}`;
        setGenerated({ url, expiresAt: result.expiresAt });
        setStep("form");
        onChange({ active: true, expiresAt: result.expiresAt });
      }
    } catch (cause) {
      setError(api.errorMessage(cause, revoke ? "撤销失败，请重试。" : "生成链接失败，请重试。"));
    } finally {
      onBusyChange(false);
      setBusy(false);
    }
  }

  return <Dialog title="分享验证码" onClose={onClose} busy={busy}>
    <div className="share-target"><strong>{entry.issuer}</strong><span>{entry.accountName}</span></div>
    <p className="callout"><ShieldAlert size={19} />持有链接的人可以查看实时验证码。请只发给你信任的人。</p>
    {step !== "form" ? <>
      <p className="dialog-copy">{step === "replace" ? "生成新链接会立即使旧链接失效。" : "撤销后，之前发出的链接将立即失效。"}</p>
      <div className="dialog-actions">
        <button className="secondary-button" disabled={busy} onClick={() => { setStep("form"); setError(""); }}>返回</button>
        <button className={step === "revoke" ? "danger-button" : "primary-button"} disabled={busy} onClick={() => void changeShare(step === "revoke")}>
          {busy ? "正在处理…" : step === "replace" ? "生成新链接" : "撤销链接"}
        </button>
      </div>
    </> : generated ? <>
      <label className="field"><span>分享链接</span><input value={generated.url} readOnly onFocus={(event) => event.currentTarget.select()} /></label>
      <p className="small-note">{shareExpiry(generated.expiresAt)}。关闭后可重新生成链接。</p>
      <button className="primary-button full-width" onClick={async () => {
        try {
          await navigator.clipboard.writeText(generated.url);
          setCopied(true);
          setError("");
        } catch {
          setError("无法访问剪贴板，请选中上方链接手动复制。");
        }
      }}>{copied ? <Check size={18} /> : <Copy size={18} />}{copied ? "已复制链接" : "复制链接"}</button>
    </> : <>
      {entry.shareActive && <p className="small-note">已有生效的链接。{shareExpiry(entry.shareExpiresAt)}。</p>}
      <label className="field"><span>有效期</span><select value={duration} disabled={busy} onChange={(event) => setDuration(event.target.value)}>
        <option value="3600">1 小时</option><option value="86400">24 小时</option><option value="604800">7 天</option><option value="never">直至手动撤销</option>
      </select></label>
      <button className="primary-button full-width" disabled={busy} onClick={() => entry.shareActive ? setStep("replace") : void changeShare(false)}>
        <Link2 size={18} />{busy ? "正在生成…" : entry.shareActive ? "生成新链接" : "生成分享链接"}
      </button>
    </>}
    {step === "form" && entry.shareActive && <button className="text-danger" disabled={busy} onClick={() => { setStep("revoke"); setError(""); }}>撤销现有链接</button>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </Dialog>;
}
