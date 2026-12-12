import { Copy, Check, Ellipsis, Link2, Star } from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { generateCode, secondsRemaining } from "../lib/totp";
import type { MfaEntry } from "../types";

export function TokenRow({ entry, now, clockOffset, managing, favorite, onFavorite, onManage, onCopyError }: {
  entry: MfaEntry;
  now: number;
  clockOffset: number;
  managing: boolean;
  favorite: boolean;
  onFavorite: () => void;
  onManage: () => void;
  onCopyError: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const corrected = now + clockOffset;
  const intervalStart = Math.floor(corrected / (entry.period * 1000)) * entry.period * 1000;
  const code = useMemo(() => generateCode(entry, intervalStart), [entry, intervalStart]);
  const remaining = secondsRemaining(entry.period, corrected);
  const hue = [...entry.issuer].reduce((sum, char) => sum + char.codePointAt(0)!, 0) % 360;

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(generateCode(entry, Date.now() + clockOffset));
      setCopied(true);
    } catch {
      onCopyError();
    }
  }

  return (
    <article className="token-row">
      <div className="issuer-mark" style={{ "--issuer-hue": hue } as CSSProperties} aria-hidden="true">{[...entry.issuer.trim()].slice(0, 2).join("").toUpperCase()}</div>
      <div className="token-identity">
        <strong title={entry.issuer}>{entry.issuer}{entry.shareActive && <Link2 size={15} aria-label="正在分享" />}</strong>
        <span title={entry.accountName}>{entry.accountName}</span>
      </div>
      <button className="icon-button token-star" aria-pressed={favorite}
        aria-label={`${favorite ? "取消收藏" : "收藏"} ${entry.issuer}（${entry.accountName}）`}
        onClick={onFavorite}><Star size={18} /></button>
      <button className={`code-button ${copied ? "copied" : ""}`} onClick={copy} aria-label={`复制 ${entry.issuer}（${entry.accountName}）验证码`}>
        <span>{code.slice(0, code.length / 2)} {code.slice(code.length / 2)}</span>
        {copied ? <Check size={18} /> : <Copy size={17} />}
      </button>
      <div className={`timer ${remaining <= 5 ? "ending" : ""}`} style={{ "--progress": remaining / entry.period } as CSSProperties} aria-label={`剩余 ${remaining} 秒`}>
        <span>{remaining}</span>
      </div>
      <button className="icon-button token-more" disabled={!managing} onClick={onManage} aria-label={`管理 ${entry.issuer}（${entry.accountName}）`}>
        <Ellipsis size={21} />
      </button>
      <span className="sr-only" role="status">{copied ? "验证码已复制" : ""}</span>
    </article>
  );
}
