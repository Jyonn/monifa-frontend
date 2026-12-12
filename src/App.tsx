import { ArrowRight, Check, Clock3, Github, KeyRound, LogOut, RefreshCw, Settings, ShieldCheck, Unlink, UserRound, WifiOff, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AddEntry } from "./components/AddEntry";
import { Brand } from "./components/Brand";
import { ConfirmDialog } from "./components/Dialog";
import { EntryDetails } from "./components/EntryDetails";
import { ShareDialog } from "./components/ShareDialog";
import { SharedOtpPage } from "./components/SharedOtpPage";
import { TokenVault } from "./components/TokenVault";
import * as api from "./lib/api";
import type { EntryDraft } from "./lib/parse";
import { cacheEntries, clearCache, loadCachedEntries, loadClockOffset, loadOfflineUser } from "./lib/storage";
import type { Identity, LoginProvider, MfaEntry, User } from "./types";

type View = "tokens" | "add" | "settings";
type Connection = "online" | "offline" | "retry";
type EntryAction = { type: "manage" | "share" | "delete"; id: number };
type AccountAction = { type: "logout" | "delete" } | { type: "unlink"; provider: Identity["provider"] };

const identityLabels: Record<Identity["provider"], string> = {
  qitian: "齐天簿", github: "GitHub（已停用）", frienden: "友间"
};
const oauthErrors = new Map([
  ["identity_in_use", "该登录身份或手机号已绑定到其他账户。"],
  ["frienden_phone_unverified", "请先在友间验证手机号，再重新授权。"],
  ["frienden_phone_changed", "手机号已变更。请登录原账户，在设置中同步友间手机号。"]
]);

function useHash() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const update = () => setHash(window.location.hash);
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return hash;
}

export function App() {
  const hash = useHash();
  const shareToken = hash.match(/^#\/share\/([^?]+)/)?.[1];
  return shareToken ? <SharedOtpPage key={shareToken} token={shareToken} /> : <Workspace hash={hash} />;
}

function Workspace({ hash }: { hash: string }) {
  const route = hash.split("?")[0];
  const view: View = route === "#/add" ? "add" : route === "#/settings" ? "settings" : "tokens";
  const [user, setUser] = useState<User | null>(null);
  const [entries, setEntries] = useState<MfaEntry[]>([]);
  const [connection, setConnection] = useState<Connection>(navigator.onLine ? "retry" : "offline");
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [booting, setBooting] = useState(true);
  const [initializing, setInitializing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState("");
  const [loginError, setLoginError] = useState("");
  const [entryAction, setEntryAction] = useState<EntryAction>();
  const [accountAction, setAccountAction] = useState<AccountAction>();
  const [linking, setLinking] = useState<LoginProvider>();
  const activeId = useRef<string | undefined>(undefined);
  const data = useRef<MfaEntry[]>([]);
  const revision = useRef(0);
  const mutations = useRef(0);
  const syncPending = useRef(false);
  const resumePending = useRef(false);
  const didBoot = useRef(false);
  const preview = useRef(import.meta.env.DEV && route === "#/preview").current;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

  function navigate(next: View) {
    window.location.hash = `#/${next}`;
  }

  const showEntries = useCallback((items: MfaEntry[]) => {
    data.current = items;
    setEntries(items);
  }, []);

  const sync = useCallback(async (id: string) => {
    if (syncPending.current || mutations.current || id !== activeId.current) return;
    if (!navigator.onLine) { setConnection("offline"); return; }
    syncPending.current = true;
    setSyncing(true);
    const version = revision.current;
    const before = Date.now();
    try {
      const result = await api.listEntries();
      if (activeId.current !== id || revision.current !== version) return;
      const offset = result.serverTime * 1000 + 500 - (before + Date.now()) / 2;
      setClockOffset(offset);
      showEntries(result.entries);
      setConnection("online");
      setLastSync(new Date());
      await cacheEntries(id, result.entries, offset).catch(() => setNotice("此浏览器无法更新离线缓存。"));
    } catch (cause) {
      if (activeId.current !== id || revision.current !== version) return;
      if (cause instanceof api.ApiError && cause.status === 401) {
        if (cause.code !== "session_changed") api.clearSession();
        activeId.current = undefined;
        setUser(null);
        showEntries([]);
        setLastSync(null);
        setLoginError("登录已过期，请重新登录。");
        if (!api.hasSession()) await clearCache(id).catch(() => undefined);
      } else {
        setConnection(navigator.onLine ? "retry" : "offline");
      }
    } finally {
      syncPending.current = false;
      setSyncing(false);
    }
  }, [showEntries]);

  const activate = useCallback(async (account: User) => {
    activeId.current = account.id;
    const [cached, offset] = await Promise.all([loadCachedEntries(account.id), loadClockOffset(account.id)]).catch(() => [[], 0] as const);
    setClockOffset(offset);
    setUser(account);
    showEntries([...cached]);
    setBooting(false);
    await sync(account.id);
  }, [showEntries, sync]);

  const resume = useCallback(async () => {
    if (resumePending.current) return;
    if (!api.hasSession()) {
      activeId.current = undefined;
      setUser(null);
      showEntries([]);
      setBooting(false);
      return;
    }
    resumePending.current = true;
    setInitializing(true);
    try {
      if (!navigator.onLine) throw new TypeError("offline");
      await activate(await api.refreshSession());
    } catch (cause) {
      if (cause instanceof api.ApiError && cause.status === 401) {
        activeId.current = undefined;
        setUser(null);
        showEntries([]);
        setLoginError("登录已过期，请重新登录。");
        if (!api.hasSession()) await clearCache(await loadOfflineUser().catch(() => undefined)).catch(() => undefined);
      } else {
        const id = api.storedUserId() ?? await loadOfflineUser().catch(() => undefined);
        const cached = id ? await loadCachedEntries(id).catch(() => null) : null;
        if (id && cached) {
          activeId.current = id;
          setUser({ id, displayName: "离线账户", avatarUrl: "", identities: [] });
          showEntries(cached);
          setClockOffset(await loadClockOffset(id).catch(() => 0));
        } else {
          setLoginError("暂时无法恢复登录，请检查网络后重试。");
        }
        setConnection(navigator.onLine ? "retry" : "offline");
      }
    } finally {
      resumePending.current = false;
      setBooting(false);
      setInitializing(false);
    }
  }, [activate, showEntries]);

  useEffect(() => {
    if (didBoot.current) return;
    didBoot.current = true;
    if (preview) {
      activeId.current = "preview";
      setUser({ id: "preview", displayName: "时符体验账户", avatarUrl: "", identities: [{ provider: "frienden", username: "预览账号", email: "" }] });
      showEntries([
        { id: 1, issuer: "GitHub", accountName: "demo@example.com", secret: "JBSWY3DPEHPK3PXP", algorithm: "SHA1", digits: 6, period: 30, createdAt: "2026-11-01" },
        { id: 2, issuer: "齐天簿", accountName: "demo", secret: "GEZDGNBVGY3TQOJQ", algorithm: "SHA1", digits: 6, period: 30, createdAt: "2026-11-10" },
        { id: 3, issuer: "Cloudflare", accountName: "workspace@example.com", secret: "MZXW6YTBOI", algorithm: "SHA256", digits: 8, period: 30, createdAt: "2026-12-01" },
        { id: 4, issuer: "个人邮箱", accountName: "hello@example.com", secret: "MFRGGZDFMZTWQ", algorithm: "SHA1", digits: 6, period: 30, createdAt: "2026-12-03" }
      ]);
      setConnection("online");
      setBooting(false);
      return;
    }
    if (window.location.hash.startsWith("#/auth/callback?")) {
      const params = new URLSearchParams(window.location.hash.split("?")[1]);
      const ticket = params.get("ticket");
      const error = params.get("error");
      const linked = params.get("link") === "frienden";
      window.history.replaceState(null, "", linked ? "#/settings" : "#/tokens");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
      if (ticket) {
        void api.exchangeTicket(ticket).then(async (account) => {
          if (linked) setNotice("友间身份已更新。");
          await activate(account);
        }).catch(() => {
          setLoginError("登录凭证已失效，请重新授权。");
          void resume();
        });
        return;
      }
      if (error) {
        const message = oauthErrors.get(error) ?? "授权未完成，请重试。";
        setLoginError(message);
        if (api.hasSession()) setNotice(message);
      }
    }
    void resume();
  }, [activate, preview, resume, showEntries]);

  const retry = useCallback(() => {
    if (preview || initializing || !user) return;
    if (!user.identities.length) void resume();
    else void sync(user.id);
  }, [initializing, preview, resume, sync, user]);

  useEffect(() => {
    if (!user || preview) return;
    function visible() {
      if (document.visibilityState === "visible") retry();
    }
    const timer = window.setInterval(visible, 30_000);
    const offline = () => setConnection("offline");
    const sessionChanged = (event: StorageEvent) => {
      if (event.key === "monifa:session-user" && event.newValue !== user.id) {
        activeId.current = undefined;
        window.location.reload();
      }
    };
    window.addEventListener("online", retry);
    window.addEventListener("offline", offline);
    window.addEventListener("storage", sessionChanged);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", retry);
      window.removeEventListener("offline", offline);
      window.removeEventListener("storage", sessionChanged);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [preview, retry, user]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function changeEntries<T>(action: () => Promise<T>, update: (items: MfaEntry[], result: T) => MfaEntry[]) {
    const id = activeId.current;
    revision.current++;
    mutations.current++;
    try {
      const result = await action();
      if (!id || id !== activeId.current) return;
      const next = update(data.current, result);
      showEntries(next);
      if (!preview) await cacheEntries(id, next).catch(() => setNotice("此浏览器无法更新离线缓存。"));
    } finally {
      mutations.current--;
    }
  }

  async function add(draft: EntryDraft) {
    await changeEntries(() => preview ? Promise.resolve({ ...draft, id: Date.now(), createdAt: new Date().toISOString() }) : api.createEntry(draft),
      (items, created) => [...items, created]);
    navigate("tokens");
    setNotice("条目已保存。");
  }

  async function finishSession(deleting: boolean) {
    const id = activeId.current;
    if (deleting && !preview) await api.deleteAccount();
    revision.current++;
    activeId.current = undefined;
    if (deleting || preview) api.clearSession();
    else await api.logout();
    await clearCache(id).catch(() => setNotice("无法清理离线缓存，请清除该站点的浏览器数据。"));
    if (deleting && id) {
      try { localStorage.removeItem(`monifa:favorites:${id}`); } catch { /* The server-side deletion has completed. */ }
    }
    showEntries([]);
    setUser(null);
    setLastSync(null);
    setLoginError("");
    navigate("tokens");
  }

  async function linkIdentity(provider: LoginProvider) {
    setLinking(provider);
    try {
      await api.startIdentityLink(provider);
    } catch (cause) {
      setNotice(api.errorMessage(cause, `无法发起${identityLabels[provider]}授权，请重试。`));
    } finally {
      setLinking(undefined);
    }
  }

  const toast = notice && <div className="toast" role="status"><span>{notice}</span><button className="icon-button" aria-label="关闭提示" onClick={() => setNotice("")}><X size={17} /></button></div>;

  if (booting) return <main className="splash"><Brand /><p><RefreshCw size={17} className="spin" />正在打开时符</p></main>;

  if (!user) return <main className="login-page">
    <section className="login-copy">
      <Brand />
      <div className="login-intro">
        <h1>随手取用<br />每一枚验证码</h1>
        <p>把常用账号的两步验证码集中在一处。<br />同步后，即使断网也能查看。</p>
      </div>
      <div className="login-dial" aria-hidden="true"><div className="dial-ticks" /><div className="dial-face"><Clock3 /></div></div>
    </section>
    <section className="login-actions" aria-labelledby="login-title">
      <div className="login-form">
        <h2 id="login-title">登录时符</h2>
        {loginError && <p className="form-error" role="alert">{loginError}</p>}
        <a className="login-option login-primary" href={api.authStartUrl("frienden")}><UserRound size={21} /><span>使用友间登录</span><ArrowRight size={19} /></a>
        <a className="login-option" href={api.authStartUrl("qitian")}><span className="qitian-symbol">齐</span><span>使用齐天簿登录</span><ArrowRight size={19} /></a>
        <p>已有齐天簿账户？请先用齐天簿登录，再到设置中绑定友间，即可继续使用原有条目。</p>
        {loginError && api.hasSession() && <button className="secondary-button" disabled={initializing} onClick={() => void resume()}><RefreshCw size={16} />重试连接</button>}
      <p className="login-footer"><ShieldCheck size={17} />验证码在此设备上生成</p>
      </div>
    </section>
    {toast}
  </main>;

  const canWrite = connection === "online";
  const entry = entries.find((item) => item.id === entryAction?.id);
  const accountName = user.displayName || "时符账户";
  const syncLabel = preview ? "演示数据" : connection === "offline" ? "离线" : syncing ? "同步中…" : connection === "retry" ? "重试同步" : "已同步";

  return <div className="app-shell">
    <header className="app-bar">
      <a className="brand-link" href="#/tokens" aria-label="Monifa · 时符首页"><Brand /></a>
      <nav aria-label="主导航">
        <a href="#/tokens" aria-current={view !== "settings" ? "page" : undefined}><KeyRound size={18} />验证码</a>
        <a href="#/settings" aria-current={view === "settings" ? "page" : undefined}><Settings size={18} />设置</a>
      </nav>
      <button className="sync-button" onClick={retry} disabled={preview || syncing || initializing || connection === "offline"}
        title={lastSync ? `上次同步 ${lastSync.toLocaleTimeString("zh-CN")}` : "同步验证码"}
        aria-label={`${syncLabel}，同步验证码`}>
        {connection === "offline" ? <WifiOff size={16} /> : connection === "online" && !syncing ? <Check size={16} /> : <RefreshCw size={16} className={syncing ? "spin" : ""} />}{syncLabel}
      </button>
    </header>
    <main className="workspace" id="main">
      {!canWrite && <div className="connection-note" role="status"><WifiOff size={18} /><span>
        {connection === "offline" ? "当前离线。已同步的验证码仍可使用。" : syncing ? "正在连接时符…" : "暂时无法同步。你可以继续使用此设备上已保存的验证码。"}
      </span></div>}
      {view === "tokens" && <TokenVault key={user.id} userId={user.id} entries={entries} clockOffset={clockOffset} canWrite={canWrite}
        loading={syncing && !lastSync}
        onAdd={() => navigate("add")} onManage={(item) => setEntryAction({ type: "manage", id: item.id })} onNotice={setNotice} />}
      {view === "add" && <AddEntry onSave={add} onClose={() => navigate("tokens")} canWrite={canWrite} />}
      {view === "settings" && <section className="settings-page">
        <header className="page-heading"><div><h1>账户设置</h1><p>{accountName}</p></div></header>
        <section className="settings-section" aria-labelledby="identity-title">
          <h2 id="identity-title">登录方式</h2>
          <p>将友间绑定到此账户，以后可使用已验证的手机号登录。</p>
          {user.identities.map((identity) => <div className="identity-row" key={identity.provider}>
            <span className={`identity-icon ${identity.provider}`}>{identity.provider === "github" ? <Github size={19} /> : identity.provider === "frienden" ? <UserRound size={19} /> : "齐"}</span>
            <div><strong>{identityLabels[identity.provider]}</strong><span>{identity.username || identity.email || "已绑定"}</span></div>
            <button className="icon-button" disabled={!canWrite || preview || !user.identities.some((item) => item.provider !== "github" && item.provider !== identity.provider)}
              onClick={() => setAccountAction({ type: "unlink", provider: identity.provider })} aria-label={`解绑${identityLabels[identity.provider]}`}><Unlink size={18} /></button>
          </div>)}
          <div className="binding-actions">
            <button className="secondary-button" disabled={!canWrite || preview || Boolean(linking)} onClick={() => void linkIdentity("frienden")}><UserRound size={17} />
              {linking === "frienden" ? "正在打开友间…" : user.identities.some((item) => item.provider === "frienden") ? "同步友间手机号" : "绑定友间"}</button>
            {!user.identities.some((item) => item.provider === "qitian") && <button className="secondary-button" disabled={!canWrite || preview || Boolean(linking)} onClick={() => void linkIdentity("qitian")}><span className="qitian-symbol">齐</span>{linking === "qitian" ? "正在打开齐天簿…" : "绑定齐天簿"}</button>}
          </div>
        </section>
        <section className="settings-section" aria-labelledby="device-title">
          <h2 id="device-title">此设备</h2>
          <p>已同步的验证码保存在此浏览器，可在离线时使用。请在共用设备上退出登录。</p>
          <button className="secondary-button" onClick={() => setAccountAction({ type: "logout" })}><LogOut size={17} />退出并清理离线数据</button>
        </section>
        <section className="settings-section" aria-labelledby="delete-title">
          <h2 id="delete-title">注销账户</h2>
          <p>注销会永久移除账户、所有验证条目及分享链接。</p>
          <button className="text-danger" disabled={!canWrite || preview} onClick={() => setAccountAction({ type: "delete" })}>永久注销账户</button>
        </section>
      </section>}
    </main>
    {toast}
    {entry && entryAction?.type === "manage" && <EntryDetails entry={entry}
      onClose={() => setEntryAction(undefined)} onShare={() => preview ? setNotice("演示条目无法创建公开链接。") : setEntryAction({ type: "share", id: entry.id })}
      onDelete={() => setEntryAction({ type: "delete", id: entry.id })}
      onRename={async (labels) => {
        await changeEntries(() => preview ? Promise.resolve({ ...entry, ...labels }) : api.renameEntry(entry.id, labels),
          (items, updated) => items.map((item) => item.id === entry.id ? updated : item));
        setNotice("条目名称已更新。");
      }} />}
    {entry && entryAction?.type === "share" && <ShareDialog entry={entry} onClose={() => setEntryAction(undefined)}
      onBusyChange={(busy) => { if (busy) revision.current++; mutations.current += busy ? 1 : -1; }}
      onChange={({ active, expiresAt }) => {
        void changeEntries(() => Promise.resolve(), (items) => items.map((item) => item.id === entry.id ? { ...item, shareActive: active, shareExpiresAt: expiresAt } : item));
      }} />}
    {entry && entryAction?.type === "delete" && <ConfirmDialog title="删除条目？" action="删除条目"
      description={`「${entry.issuer} · ${entry.accountName}」将从账户移除，其分享链接也会失效。请确认你仍有该服务的备用验证方式。`}
      onClose={() => setEntryAction(undefined)} onConfirm={async () => {
        await changeEntries(() => preview ? Promise.resolve() : api.deleteEntry(entry.id), (items) => items.filter((item) => item.id !== entry.id));
        setNotice("条目已删除。");
      }} />}
    {accountAction?.type === "logout" && <ConfirmDialog title="退出此设备？" action="退出登录" description="此浏览器里的离线验证码会被清除。重新登录即可同步账户中的条目。" onClose={() => setAccountAction(undefined)} onConfirm={() => finishSession(false)} />}
    {accountAction?.type === "delete" && <ConfirmDialog title="永久注销账户？" action="注销账户" description="此操作将永久删除所有验证条目和分享链接。请先为各服务准备备用验证方式。" typed onClose={() => setAccountAction(undefined)} onConfirm={() => finishSession(true)} />}
    {accountAction?.type === "unlink" && <ConfirmDialog title={`解绑${identityLabels[accountAction.provider]}？`} action="确认解绑"
      description="解绑后，可通过账户中其他已绑定的方式登录。" onClose={() => setAccountAction(undefined)} onConfirm={async () => {
        await api.unlinkIdentity(accountAction.provider);
        setUser((current) => current && { ...current, identities: current.identities.filter((identity) => identity.provider !== accountAction.provider) });
        setNotice("登录方式已解绑。");
      }} />}
  </div>;
}
