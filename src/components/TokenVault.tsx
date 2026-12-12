import { ArrowDownUp, KeyRound, Plus, RefreshCw, Search, SearchX, Star, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { MfaEntry } from "../types";
import { TokenRow } from "./TokenRow";

function readFavorites(userId: string): number[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(`monifa:favorites:${userId}`) || "[]");
    return Array.isArray(saved) ? saved.filter((value): value is number => Number.isInteger(value)) : [];
  } catch {
    return [];
  }
}

export function TokenVault({ userId, entries, clockOffset, canWrite, loading, onAdd, onManage, onNotice }: {
  userId: string;
  entries: MfaEntry[];
  clockOffset: number;
  canWrite: boolean;
  loading: boolean;
  onAdd: () => void;
  onManage: (entry: MfaEntry) => void;
  onNotice: (message: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<"all" | "favorites">("all");
  const [order, setOrder] = useState<"name" | "new">("name");
  const [favorites, setFavorites] = useState(() => readFavorites(userId));
  const [now, setNow] = useState(Date.now());
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 250);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, []);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && !document.querySelector("dialog[open]") && search.current) {
        event.preventDefault();
        search.current.focus();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  function toggleFavorite(id: number) {
    const next = favorites.includes(id) ? favorites.filter((item) => item !== id) : [...favorites, id];
    setFavorites(next);
    try {
      localStorage.setItem(`monifa:favorites:${userId}`, JSON.stringify(next));
    } catch {
      onNotice("此浏览器无法保存收藏。");
    }
  }

  const favoriteCount = entries.filter((entry) => favorites.includes(entry.id)).length;
  const needle = query.normalize("NFKC").trim().toLocaleLowerCase();
  const filtered = useMemo(() => entries.filter((entry) =>
    (scope === "all" || favorites.includes(entry.id)) &&
    `${entry.issuer} ${entry.accountName}`.normalize("NFKC").toLocaleLowerCase().includes(needle)
  ).sort((a, b) => order === "new"
    ? Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id
    : a.issuer.localeCompare(b.issuer, "zh-CN", { numeric: true }) || a.accountName.localeCompare(b.accountName, "zh-CN")),
    [entries, favorites, needle, order, scope]);

  return (
    <section aria-labelledby="vault-title">
      <header className="page-heading">
        <div><h1 id="vault-title">验证码</h1>{entries.length > 0 && <p>{`已保存 ${entries.length} 个验证条目`}</p>}</div>
        <button className="primary-button" onClick={onAdd} disabled={!canWrite}><Plus size={19} />添加条目</button>
      </header>
      {entries.length > 0 && <>
        <div className="vault-toolbar">
          <div className="search-box">
            <Search size={18} aria-hidden="true" />
            <input ref={search} type="search" value={query} onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Escape") setQuery(""); }} placeholder="搜索服务或账号" aria-label="搜索服务或账号" />
            {query ? <button className="icon-button" onClick={() => { setQuery(""); search.current?.focus(); }} aria-label="清空搜索"><X size={17} /></button>
              : <kbd aria-hidden="true">{/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl"} K</kbd>}
          </div>
          <label className="sort-box"><ArrowDownUp size={16} /><select aria-label="条目排序" value={order}
            onChange={(event) => setOrder(event.target.value === "new" ? "new" : "name")}>
            <option value="name">按名称</option><option value="new">最近添加</option>
          </select></label>
        </div>
        <div className="vault-filters" aria-label="筛选验证码">
          <button aria-pressed={scope === "all"} onClick={() => setScope("all")}>全部 <small>{entries.length}</small></button>
          <button aria-pressed={scope === "favorites"} onClick={() => setScope("favorites")}><Star size={15} />收藏 <small>{favoriteCount}</small></button>
        </div>
      </>}
      {filtered.length ? <div className="token-list">
        {filtered.map((entry) => <TokenRow key={entry.id} entry={entry} now={now} clockOffset={clockOffset} managing={canWrite}
          favorite={favorites.includes(entry.id)} onFavorite={() => toggleFavorite(entry.id)} onManage={() => onManage(entry)}
          onCopyError={() => onNotice("无法访问剪贴板，请手动选取验证码。")} />)}
      </div> : <div className="empty-state">
        <span className="empty-icon">{loading ? <RefreshCw size={26} className="spin" /> : needle ? <SearchX size={26} /> : scope === "favorites" ? <Star size={26} /> : <KeyRound size={26} />}</span>
        <h2>{loading ? "正在同步验证码" : needle ? "没有找到匹配的条目" : scope === "favorites" ? "还没有收藏" : canWrite ? "还没有验证码" : "此设备没有离线条目"}</h2>
        {!loading && <p>{needle ? "试试服务名称或登录账号的另一部分。" : scope === "favorites" ? "点亮条目旁的星标，就能在这里快速找到它。" : canWrite ? "扫描服务提供的二维码，或使用设置密钥添加。" : "连接时符后即可同步账户中的验证码。"}</p>}
        {needle && <button className="secondary-button" onClick={() => setQuery("")}>清空搜索</button>}
      </div>}
    </section>
  );
}
