import { Check, Copy, Link2Off, RefreshCw, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import * as api from "../lib/api";
import { shareExpiry, type SharedOtp } from "../types";
import { Brand } from "./Brand";

type ShareState =
  | { status: "loading" | "missing" }
  | { status: "retry"; until: number }
  | { status: "ready"; otp: SharedOtp; deadline: number };

export function SharedOtpPage({ token }: { token: string }) {
  const [state, setState] = useState<ShareState>({ status: "loading" });
  const [now, setNow] = useState(performance.now());
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    const abort = new AbortController();
    let timer: number;
    let pending = false;
    let retryAt = 0;
    let deadline = 0;
    let missing = false;

    async function load() {
      if (pending || missing || abort.signal.aborted) return;
      window.clearTimeout(timer);
      pending = true;
      const before = performance.now();
      try {
        const otp = await api.getSharedOtp(token, abort.signal);
        if (abort.signal.aborted) return;
        const receivedAt = performance.now();
        const validFor = otp.codeExpiresInMs ?? Math.max(0, otp.remaining - 1) * 1000;
        deadline = before + validFor;
        const expiresAt = otp.expiresAt ? before + Date.parse(otp.expiresAt) - (otp.serverTime + 1) * 1000 : Infinity;
        deadline = Math.min(deadline, expiresAt);
        retryAt = 0;
        setNow(receivedAt);
        setCopy("idle");
        setState({ status: "ready", otp, deadline });
        const refreshDelay = Math.max(500, receivedAt + (otp.codeExpiresInMs ?? otp.remaining * 1000) - performance.now());
        timer = window.setTimeout(load, Math.min(refreshDelay, Math.max(250, expiresAt - receivedAt + 1000), 60_000));
      } catch (cause) {
        if (abort.signal.aborted) return;
        if (cause instanceof api.ApiError && cause.status === 404) {
          missing = true;
          setState({ status: "missing" });
          return;
        }
        retryAt = performance.now() + 1000 * Math.max(5, cause instanceof api.ApiError ? cause.retryAfter ?? 0 : 0);
        setState({ status: "retry", until: retryAt });
        timer = window.setTimeout(load, retryAt - performance.now());
      } finally {
        pending = false;
      }
    }

    const refresh = () => {
      setNow(performance.now());
      if (document.visibilityState === "visible" && performance.now() >= Math.max(deadline, retryAt)) void load();
    };
    void load();
    const tick = window.setInterval(() => setNow(performance.now()), 200);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      abort.abort();
      window.clearTimeout(timer);
      window.clearInterval(tick);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [token]);

  const ready = state.status === "ready" ? state : null;
  const remaining = ready ? Math.max(0, Math.ceil((ready.deadline - now) / 1000)) : 0;

  return <main className="shared-page">
    <a className="brand-link" href="#/tokens"><Brand /></a>
    {ready ? <section className="shared-otp" aria-labelledby="shared-title">
      <p className="shared-label">共享验证码</p>
      <h1 id="shared-title">{ready.otp.issuer}</h1>
      <p>{ready.otp.accountName}</p>
      <button className="shared-code" disabled={!remaining} aria-label="复制共享验证码" onClick={async () => {
        if (performance.now() >= ready.deadline) return;
        try {
          await navigator.clipboard.writeText(ready.otp.code);
          setCopy("copied");
        } catch {
          setCopy("failed");
        }
      }}>
        {remaining ? <><span>{ready.otp.code.slice(0, ready.otp.code.length / 2)} {ready.otp.code.slice(ready.otp.code.length / 2)}</span>{copy === "copied" ? <Check /> : <Copy />}</> : <span>— — —</span>}
      </button>
      <div className="shared-progress" aria-hidden="true"><span style={{ transform: `scaleX(${remaining / ready.otp.period})` }} /></div>
      <small>{remaining ? `${remaining} 秒后更新` : "正在更新验证码…"}</small>
      <small>{shareExpiry(ready.otp.expiresAt)}</small>
      <p className="shared-copy-status" role="status">{copy === "copied" ? "验证码已复制" : copy === "failed" ? "复制失败，请手动输入屏幕上的验证码。" : ""}</p>
    </section> : <section className="shared-missing" role="status">
      {state.status === "missing" ? <><Link2Off size={34} /><h1>此链接已失效</h1><p>请向分享者索取新的验证码链接。</p></>
        : state.status === "retry" ? <><WifiOff size={34} /><h1>暂时无法获取验证码</h1><p>请检查网络。{Math.max(0, Math.ceil((state.until - now) / 1000))} 秒后会自动重试。</p></>
        : <><RefreshCw size={30} className="spin" /><h1>正在获取验证码</h1></>}
    </section>}
    <p className="shared-security">请在你信任的服务中使用此验证码。</p>
  </main>;
}
