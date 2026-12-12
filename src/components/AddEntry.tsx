import { ArrowLeft, Camera, ChevronDown, Eye, EyeOff, ImagePlus, KeyRound, Link2, ScanLine } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ApiError, errorMessage } from "../lib/api";
import { normalizeManualDraft, parseOtpUri, type EntryDraft } from "../lib/parse";

const empty: EntryDraft = { issuer: "", accountName: "", secret: "", algorithm: "SHA1", digits: 6, period: 30 };
const modes = [
  { id: "qr", label: "二维码", icon: ScanLine },
  { id: "uri", label: "粘贴链接", icon: Link2 },
  { id: "key", label: "手动输入", icon: KeyRound },
] as const;

export function AddEntry({ onSave, onClose, canWrite }: {
  onSave: (draft: EntryDraft) => Promise<void>;
  onClose: () => void;
  canWrite: boolean;
}) {
  const [mode, setMode] = useState<(typeof modes)[number]["id"]>("qr");
  const [uri, setUri] = useState("");
  const [draft, setDraft] = useState<EntryDraft>(empty);
  const [advanced, setAdvanced] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [camera, setCamera] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [imported, setImported] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const uploadId = useRef(0);

  function importUri(value: string) {
    const parsed = parseOtpUri(value);
    setDraft(parsed);
    setUri("");
    setAdvanced(false);
    setShowKey(false);
    setImported(true);
    setMode("key");
    setCamera(false);
    setError("");
  }

  useEffect(() => {
    const video = videoRef.current;
    if (mode !== "qr" || !camera || !video) return;
    let cancelled = false;
    let destroy: (() => void) | undefined;
    async function start() {
      try {
        const { default: QrScanner } = await import("qr-scanner");
        if (cancelled || !video) return;
        const scanner = new QrScanner(video, ({ data }) => {
          if (cancelled) return;
          try {
            importUri(data);
          } catch {
            setError("这不是时符可读取的 TOTP 二维码，请检查服务的两步验证设置。");
          }
        }, { highlightScanRegion: true });
        destroy = () => scanner.destroy();
        await scanner.start();
      } catch {
        if (cancelled) return;
        setCamera(false);
        setError("无法开启摄像头。你可以检查权限，或上传二维码图片。");
      }
    }
    void start();
    return () => { cancelled = true; destroy?.(); };
  }, [mode, camera]);

  useEffect(() => () => { uploadId.current++; }, []);

  async function upload(file?: File) {
    if (!file) return;
    const id = ++uploadId.current;
    setError("");
    setCamera(false);
    setScanning(true);
    try {
      const { default: QrScanner } = await import("qr-scanner");
      const result = await QrScanner.scanImage(file, { returnDetailedScanResult: true });
      if (id === uploadId.current) importUri(result.data);
    } catch {
      if (id === uploadId.current) setError("无法读取二维码。请裁剪到单个清晰的 TOTP 二维码后重试。");
    } finally {
      if (id === uploadId.current) setScanning(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving || !canWrite || mode === "qr") return;
    setError("");
    try {
      if (mode === "uri") {
        importUri(uri);
        return;
      }
      const value = normalizeManualDraft(draft);
      setSaving(true);
      await onSave(value);
    } catch (cause) {
      setError(cause instanceof Error && !(cause instanceof ApiError) && !(cause instanceof TypeError) && !(cause instanceof DOMException)
        ? cause.message : errorMessage(cause, "保存失败，请重试。"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="add-panel" aria-labelledby="add-title">
      <button className="back-button" onClick={onClose} disabled={saving}><ArrowLeft size={17} />验证码</button>
      <header className="page-heading"><div><h1 id="add-title">添加条目</h1><p>在要绑定的服务中打开两步验证设置。</p></div></header>
      <div className="segmented" role="group" aria-label="添加方式">
        {modes.map(({ id, label, icon: Icon }) => <button key={id} aria-pressed={mode === id} disabled={saving}
          onClick={() => { uploadId.current++; setScanning(false); setCamera(false); setMode(id); setError(""); }}><Icon size={17} />{label}</button>)}
      </div>
      <form className="entry-form" onSubmit={submit}>
        <fieldset disabled={saving || !canWrite}>
          {mode === "qr" && <div className="scan-panel">
            {camera ? <video ref={videoRef} className="scanner" muted playsInline /> : <div className="scan-art"><ScanLine size={42} /></div>}
            <h2>{camera ? "对准二维码" : "导入验证二维码"}</h2>
            <p>识别完成后，你可以检查服务名称和账号再保存。</p>
            <div className="scan-actions">
              <button type="button" className="primary-button" disabled={scanning} onClick={() => { setCamera(!camera); setError(""); }}><Camera size={18} />{camera ? "关闭摄像头" : "打开摄像头"}</button>
              <label className={`secondary-button upload-button ${scanning ? "busy" : ""}`}><ImagePlus size={18} />{scanning ? "正在识别…" : "上传二维码"}<input type="file" accept="image/*" disabled={scanning}
                onChange={(event) => { void upload(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} /></label>
            </div>
          </div>}
          {mode === "uri" && <label className="field"><span>验证链接</span>
            <textarea value={uri} onChange={(event) => setUri(event.target.value)} placeholder="otpauth://totp/…" rows={4}
              required maxLength={4096} autoCapitalize="none" autoComplete="off" spellCheck={false} />
            <small>粘贴服务提供的完整 otpauth:// 链接。</small></label>}
          {mode === "key" && <div className="form-grid">
            {imported && <p className="inline-success full" role="status">已读取验证信息。确认名称和账号后即可保存。</p>}
            <label className="field"><span>服务名称</span><input required maxLength={160} value={draft.issuer}
              onChange={(event) => setDraft({ ...draft, issuer: event.target.value })} placeholder="例如 GitHub" /></label>
            <label className="field"><span>账号</span><input required maxLength={255} value={draft.accountName}
              onChange={(event) => setDraft({ ...draft, accountName: event.target.value })} placeholder="邮箱或用户名" /></label>
            <div className="field full"><label htmlFor="entry-secret">设置密钥</label><div className="secret-field">
              <input id="entry-secret" type={showKey ? "text" : "password"} required value={draft.secret}
                onChange={(event) => setDraft({ ...draft, secret: event.target.value })} autoComplete="off" spellCheck={false} placeholder="Base32 密钥" />
              <button type="button" className="icon-button" aria-label={showKey ? "隐藏密钥" : "显示密钥"} onClick={() => setShowKey(!showKey)}>{showKey ? <EyeOff size={18} /> : <Eye size={18} />}</button>
            </div></div>
            <button type="button" className="advanced-toggle full" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>
              <ChevronDown size={16} />验证码参数 <small>{draft.algorithm} · {draft.digits} 位 · {draft.period || "–"} 秒</small>
            </button>
            {advanced && <div className="advanced-grid full">
              <label className="field"><span>算法</span><select value={draft.algorithm} onChange={(event) => setDraft({ ...draft, algorithm: event.target.value as EntryDraft["algorithm"] })}><option>SHA1</option><option>SHA256</option><option>SHA512</option></select></label>
              <label className="field"><span>位数</span><select value={draft.digits} onChange={(event) => setDraft({ ...draft, digits: Number(event.target.value) as 6 | 8 })}><option value="6">6</option><option value="8">8</option></select></label>
              <label className="field"><span>周期（秒）</span><input type="number" min="5" max="300" required value={draft.period || ""} onChange={(event) => setDraft({ ...draft, period: Number(event.target.value) })} /></label>
            </div>}
          </div>}
        </fieldset>
        {error && <p className="form-error" role="alert">{error}</p>}
        {mode !== "qr" && <div className="form-actions">
          <button className="secondary-button" type="button" onClick={onClose} disabled={saving}>取消</button>
          <button className="primary-button" disabled={saving || !canWrite}>{saving ? "正在保存…" : mode === "uri" ? "读取链接" : "保存条目"}</button>
        </div>}
      </form>
    </section>
  );
}
