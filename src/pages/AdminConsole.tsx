import { TextsPanel } from '@/components/texts-admin';
import { StoreSettingsPanel } from '@/components/store-admin';
import { AchievementSettingsPanel } from '@/components/achievement-admin';
import { WheelSettingsPanel, WheelSpinsGrant } from '@/components/wheel-admin';
import { Children, cloneElement, isValidElement, useEffect, useRef, useState, type ReactElement } from 'react';
import { Activity, CircleDollarSign, Copy, Eye, Megaphone, Search, ShieldCheck, Trash2, Users, Wallet, X, Plus, Code2, RefreshCw, Pencil, Check, Monitor, Layers, ImagePlus, BellRing, ArrowLeft, Send } from 'lucide-react';
import { notifyPricingUpdated, usePackagePricing, type LocalPricing, type PricingPlatform } from '@/legacy/pricing';
import { getEmbedUrl } from '@/legacy/shared';
import { ApiError, apiDelete, apiGet, apiPatch, apiPost } from '@/lib/api';
import { buildAdsteraDocument, useAdsteraAds, type AdProvider, type AdsteraAd, type AdsteraFormat } from '@/lib/adsteraAds';
import { useLanguage, type Language } from '@/i18n';
import { SITE_IMAGE_SLOTS, refreshSiteImages, siteImageSrc, useSiteImages, type SiteImageSlot } from '@/lib/siteImages';

type User = { id: number; name: string; username: string; avatar: string; photoUrl?: string; advertiserBalance: number; earnedBalance: number; status: 'نشط' | 'محظور'; bannedBySystem?: boolean; joinedAt: string; lastLogin: string; lastActive: string; invitedBy: string };
type Row = { id: string; userId?: number; amount?: number; createdAt?: string; status?: string; [key: string]: any };
type State = { users: User[]; deposits: Row[]; withdrawals: Row[]; campaigns: Row[]; proofs: Row[]; ads: Row[]; suspicious: Row[]; adminAudit: Row[]; settings: Record<string, any>; reports: Row[] };
type AdStats = { day: string; monetag: { viewedToday: number; viewedTotal: number; pairsToday: number; pairsTotal: number; usersToday: number }; browsing: { tasksToday: number; tasksTotal: number; usersToday: number; usersTotal: number }; daily: Array<{ day: string; monetagAds: number; monetagPairs: number; browseTasks: number }> };
type NotifyResult = { queued?: boolean; targeted: number; sent: number; failed: number; skipped?: number; withImage?: boolean; errors?: Array<{ reason: string; count: number }> };
const MAX_SITE_IMAGE_CHARS = 2_400_000;
const SETTINGS_KEY = 'vidreward.admin.settings.v1';
const defaultSettings: Record<string, any> = { binanceWithdrawMin: 1, web3WithdrawMin: 1, starsDepositMin: 1, web3DepositMin: 1, taskReward: 0.02, youtubeViewerShare: 30, telegramTaskReward: 0.003, tiktokTaskReward: 0.01, monetagDailyLimit: 500, monetagReward: 0.0001, monetagAdsPerReward: 2, adsteraDailyLimit: 100, adsteraReward: 0.0001, browseCardCount: 10, browseSeconds: 30, browseRefreshSeconds: 5, referralPercent: 20, maintenance: false };
const emptyState: State = { users: [], deposits: [], withdrawals: [], campaigns: [], proofs: [], ads: [], suspicious: [], adminAudit: [], settings: defaultSettings, reports: [] };
const labels: Record<string, string> = { store: 'متجر الإطارات', overview:'نظرة عامة', users:'مستخدمو Telegram', banned:'المستخدمون المحظورون', deposits:'الإيداعات', 'deposit-detail':'تفاصيل المعاملة', withdrawals:'السحوبات', campaigns:'الحملات', proofs:'إثباتات المهام', ads:'مخزون Adstera', 'ad-stats':'إحصائيات الإعلانات', settings:'الإعدادات', maintenance:'الصيانة', images:'صور المنصة', notifications:'الإشعارات', 'notification-preview':'معاينة إشعارات البوت', 'notification-images':'صور الإشعارات', suspicious:'مستخدمون مشبوهون', audit:'سجل إجراءات الإدارة' };
const cx = (...classes: Array<string | undefined>) => classes.filter(Boolean).join(' ');
const cell = 'px-4 py-1.5 text-right align-middle';
const btn = 'inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition hover:-translate-y-px disabled:opacity-40';
const primary = `${btn} bg-[#1557ee] text-white`;
const soft = `${btn} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`;
function getState(): State {
 try {
  const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<State>;
  return { ...emptyState, settings: { ...defaultSettings, ...stored.settings }, reports: Array.isArray(stored.reports) ? stored.reports : [] };
 } catch {
  return emptyState;
 }
}
type Overview = { users: number; activeCampaigns: number; budgetStopped: number; depositsUsdt: number; userEarnings: number; bannedBySystem: number; platformShare: number | null; tiktokReward: number; telegramReward: number; net: { youtube: number; tiktok: number; telegram: number; total: number } };
const emptyOverview: Overview = { users: 0, activeCampaigns: 0, budgetStopped: 0, depositsUsdt: 0, userEarnings: 0, bannedBySystem: 0, platformShare: null, tiktokReward: 0, telegramReward: 0, net: { youtube: 0, tiktok: 0, telegram: 0, total: 0 } };
const usd = (value: number) => `$${(Number(value) || 0).toFixed(3)}`;
function Field({ label, ...props }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) { return <label className="grid gap-1.5 text-xs font-bold text-slate-600">{label}<input {...props} className={cx('w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100', props.className)} /></label>; }
function Badge({ children }: { children: React.ReactNode }) { const good = ['نشط','ناجح','معتمد','مفعّل','تمت المراجعة'].includes(String(children)); const bad = ['محظور','فاشل','مرفوض','موقوف'].includes(String(children)); return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ${good?'bg-emerald-50 text-emerald-700':bad?'bg-rose-50 text-rose-700':'bg-amber-50 text-amber-700'}`}>{children}</span>; }

export function AdminConsole({ activeScreen, onPageChange }: { activeScreen: string; onPageChange: (page: string) => void }) {
 const { language: appLanguage } = useLanguage();
 const [data, setData] = useState<State>(getState);
 const [overview, setOverview] = useState<Overview>(emptyOverview);
 const pricing = usePackagePricing();
 const [page, setPage] = useState(() => activeScreen.startsWith('admin-') ? activeScreen.slice(6) : 'overview');
 const [selectedDepositId, setSelectedDepositId] = useState<string | null>(null);
  const adstera = useAdsteraAds();
  const [adDraft, setAdDraft] = useState<AdsteraAd | null>(null);
  const [adPreview, setAdPreview] = useState<AdsteraAd | null>(null);
  const [adPreviewKey, setAdPreviewKey] = useState(0);
  const [adQuery, setAdQuery] = useState('');
  const [adStatus, setAdStatus] = useState<'all' | 'enabled' | 'disabled'>('all');
 const [query, setQuery] = useState('');
 const [pageNo, setPageNo] = useState(1);
 const [dialog, setDialog] = useState<{kind:string; id?:string|number}|null>(null);
 const [pendingAction, setPendingAction] = useState<(()=>Promise<boolean|void>|boolean|void)|null>(null);
 const [pendingSuccessMessage, setPendingSuccessMessage] = useState('تم تطبيق الإجراء');
 const [filter, setFilter] = useState('الكل');
 const [toast, setToast] = useState('');
 const [adStats, setAdStats] = useState<AdStats | null>(null);
 const [adStatsError, setAdStatsError] = useState(false);
 const loadAdStats = async () => { try { setAdStats(await apiGet<AdStats>('admin/ad-stats')); setAdStatsError(false); } catch { setAdStatsError(true); } };
 useEffect(() => {
  if (page !== 'ad-stats') return;
  void loadAdStats();
  const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void loadAdStats(); }, 30_000);
  return () => window.clearInterval(timer);
 }, [page]);
 useEffect(() => {
  const nextPage = activeScreen.startsWith('admin-') ? activeScreen.slice(6) : 'overview';
  if (nextPage in labels) {
   setPage(nextPage);
   setQuery('');
   setFilter('الكل');
   setPageNo(1);
  }
 }, [activeScreen]);
 useEffect(() => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify({ settings: data.settings, reports: data.reports })); } catch {} }, [data.settings, data.reports]);
 const navigateToPage = (nextPage: string) => {
  setPage(nextPage);
  setQuery('');
  setFilter('الكل');
  setPageNo(1);
  onPageChange(nextPage);
 };
 const loadRemote = async (silent = false) => {
  try {
    const remote = await apiGet<Pick<State, 'users' | 'deposits' | 'withdrawals' | 'campaigns' | 'proofs' | 'suspicious' | 'adminAudit'> & { maintenance?: boolean; withdrawalSettings?: Pick<State['settings'], 'binanceWithdrawMin' | 'web3WithdrawMin'>; depositSettings?: Pick<State['settings'], 'starsDepositMin' | 'web3DepositMin'>; adSettings?: Record<string, number>; taskRewardSettings?: Record<string, number>; youtubeSettings?: { viewerShare?: number } }>('admin/state');
   if ((remote as { overview?: Overview }).overview) setOverview((remote as { overview?: Overview }).overview!);
   setData(d => ({
    ...d,
     users: (remote.users ?? []).map(user => ({ ...user, avatar: String(user.name ?? '').trim().slice(0, 2) || '—' })),
     settings: { ...d.settings, ...remote.withdrawalSettings, ...remote.depositSettings, ...remote.adSettings, ...remote.taskRewardSettings, youtubeViewerShare: remote.youtubeSettings?.viewerShare ?? d.settings.youtubeViewerShare, maintenance: Boolean(remote.maintenance) },
    deposits: remote.deposits ?? [],
    withdrawals: remote.withdrawals ?? [],
    campaigns: remote.campaigns ?? [],
    proofs: remote.proofs ?? [],
    suspicious: remote.suspicious ?? [],
    adminAudit: remote.adminAudit ?? [],
   }));
  } catch {
   if (!silent) announce('تعذر تحديث البيانات من الخادم');
  }
 };
 useEffect(() => {
  void loadRemote();
  const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void loadRemote(true); }, 20_000);
  return () => window.clearInterval(timer);
 }, []);
 // يحفظ التعديل على الخادم أولًا؛ لا يُعتبر ناجحًا إلا بعد ردّ الخادم، ثم تُحدَّث الواجهة من القيم المحفوظة فعلًا.
 const updateRows = async (key: keyof State, id: string|number, patch: Record<string, any>): Promise<boolean> => {
  const remoteKey = key === 'users' || key === 'deposits' || key === 'withdrawals' || key === 'proofs' || key === 'campaigns' || key === 'suspicious';
  if (!remoteKey) {
   setData(d => ({...d, [key]: (d[key] as any[]).map(x => x.id===id ? {...x,...patch}:x)}));
   return true;
  }
  setData(d => ({...d, [key]: (d[key] as any[]).map(x => x.id===id ? {...x,...patch}:x)}));
  try {
   const saved = await apiPatch<Record<string, any> | null>(`admin/${key}/${id}`, patch);
   if (key === 'users' && saved && typeof saved === 'object' && typeof saved.id === 'number') {
    setData(d => ({...d, users: d.users.map(u => u.id === saved.id ? { ...u, ...(saved as Partial<User>), avatar: String(saved.name ?? u.name ?? '').trim().slice(0, 2) || '—' } : u)}));
   }
   void loadRemote(true);
   return true;
  } catch (error) {
   announce(error instanceof ApiError && error.message && error.message !== 'Request failed' ? `تعذر حفظ الإجراء: ${error.message}` : 'تعذر حفظ الإجراء على الخادم');
   await loadRemote(true);
   return false;
  }
 };
 const saveUserPatch = async (id: number, patch: Record<string, any>): Promise<boolean> => {
  const payload: Record<string, any> = {};
  if (patch.status !== undefined) payload.status = patch.status;
  for (const key of ['advertiserBalance', 'earnedBalance'] as const) {
   if (patch[key] === undefined) continue;
   const raw = String(patch[key]).trim();
   const value = raw === '' ? NaN : Number(raw);
   if (!Number.isFinite(value) || value < 0) { announce('أدخل رصيدًا صحيحًا (رقم صفر أو أكبر)'); return false; }
   payload[key] = value;
  }
  if (patch.name !== undefined) {
   const name = String(patch.name).trim();
   if (!name) { announce('الاسم لا يمكن أن يكون فارغًا'); return false; }
   payload.name = name;
  }
  if (patch.username !== undefined) payload.username = String(patch.username).trim().replace(/^@/, '');
  if (!Object.keys(payload).length) { announce('لا توجد تغييرات للحفظ'); return false; }
  return updateRows('users', id, payload);
 };
 const deleteCampaign = async (id:string): Promise<boolean> => {
  const numericId=Number(String(id).replace(/^CMP-/,''));
  if(!Number.isSafeInteger(numericId)||numericId<=0){announce('معرّف الحملة غير صالح');return false;}
  try {
   await apiDelete(`admin/campaigns/${numericId}`);
   setData(d=>({...d,campaigns:d.campaigns.filter(c=>c.id!==id)}));
   void loadRemote(true);
   return true;
  } catch (error) {
   announce(error instanceof ApiError && error.message && error.message!=='Request failed' ? error.message : 'تعذر حذف الحملة');
   return false;
  }
 };
 const deleteUser = async (id:number): Promise<boolean> => {
  try {
   await apiDelete(`admin/users/${id}`);
   setData(d=>({...d,users:d.users.filter(u=>u.id!==id)}));
   void loadRemote(true);
   return true;
  } catch (error) {
   announce(error instanceof ApiError && error.message && error.message!=='Request failed' ? error.message : 'تعذر حذف المستخدم');
   return false;
  }
 };
 const userBy = (id:number|undefined) => data.users.find(u=>u.id===id);
 const announce = (s:string) => { setToast(s); window.setTimeout(()=>setToast(''),2300); };
 const title = labels[page] || 'نظرة عامة';
 const filteredUsers = data.users.filter(u => !query || [u.id,u.name,u.username].some(v=>String(v).toLowerCase().includes(query.toLowerCase())));
 const pageSize = 100;
 const visibleUsers = filteredUsers.slice((pageNo-1)*pageSize,pageNo*pageSize);
  const rowData = (key: 'deposits'|'withdrawals'|'campaigns'|'proofs'|'suspicious') => data[key].filter(r=>(filter==='الكل'||r.status===filter)&&(!query||[r.id,...(key==='deposits'?[r.memoTag,r.txId]:[]),r.destination,r.title,r.taskId,r.attempt,userBy(r.userId)?.name,userBy(r.userId)?.username].some(x=>String(x??'').toLowerCase().includes(query.toLowerCase()))));
  const search = <div className="relative min-w-0 flex-1"><Search className="absolute right-3 top-3 h-4 w-4 text-slate-400"/><input value={query} onChange={e=>{setQuery(e.target.value);setPageNo(1)}} placeholder={page==='withdrawals'?'ابحث بالمعرّف أو الاسم أو الوجهة…':'ابحث بالمعرّف أو الاسم أو الوسم…'} className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pe-10 ps-3 text-sm outline-none focus:border-blue-400" /></div>;
 const statusSelect = (statuses:string[]) => <select value={filter} onChange={e=>setFilter(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold"><option>الكل</option>{statuses.map(x=><option key={x}>{x}</option>)}</select>;
   const header = <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><div><div className="mb-0.5 text-[10px] font-bold tracking-wide text-[#1557ee]">VIDREWARD / OPERATIONS</div><h1 className="text-xl font-extrabold tracking-tight text-[#12234b] sm:text-2xl">{title}</h1></div></div>;
  const panel = (children:React.ReactNode, cls='') => <section className={`rounded-2xl bg-white/90 p-4 md:p-5 ${cls}`}>{children}</section>;
  const table = (head:string[], rows:React.ReactNode[]) => {
   const labeledRows=rows.map((row,rowIndex)=>{if(!isValidElement(row))return row;const element=row as ReactElement<{children?:React.ReactNode}>;const cells=Children.toArray(element.props.children).map((child,index)=>isValidElement(child)?cloneElement(child as ReactElement<Record<string,unknown>>,{ 'data-label':head[index] }):child);return cloneElement(element,{key:element.key??rowIndex},...cells);});
   return panel(<div className="admin-table-wrap"><table className="admin-table w-full border-collapse text-sm"><thead><tr className="border-b border-slate-100 bg-slate-50/80 text-[11px] text-slate-500">{head.map(x=><th className={cell} key={x}>{x}</th>)}</tr></thead><tbody>{labeledRows}</tbody></table></div>);
  };
 const confirm = (message:string, onConfirm:()=>Promise<boolean|void>|boolean|void, successMessage='تم تطبيق الإجراء') => { setPendingAction(()=>onConfirm); setPendingSuccessMessage(successMessage); setDialog({kind:'confirm', id:message}); };
 const action = (text:string, cb:()=>void, danger=false) => <button onClick={cb} className={`${btn} ${danger?'bg-rose-50 text-rose-700':'bg-slate-100 text-slate-700'}`}>{text}</button>;

 const content = () => {
   if(page==='overview') {
    const net = overview.net;
    return <div className="space-y-4">
    <div className="grid grid-cols-2 gap-x-4 rounded-2xl bg-white px-4 sm:grid-cols-3">{[
    ['مستخدمون مسجلون',overview.users,Users],
    ['حملات نشطة',overview.activeCampaigns,Megaphone],
    ['حملات أوقفتها الميزانية',overview.budgetStopped,Activity],
    ['إيداعات ناجحة · USDT',usd(overview.depositsUsdt),CircleDollarSign],
    ['إجمالي أرباح المستخدمين',usd(overview.userEarnings),Wallet],
    ['صافي أرباح المنصة',usd(net.total),CircleDollarSign],
    ['مستخدمون حظرهم النظام',overview.bannedBySystem,ShieldCheck]
     ].map(([l,v,I]:any)=><div key={l} className="flex min-h-[74px] items-center justify-between gap-2 border-b border-slate-100 py-2.5"><div className="min-w-0"><div className="text-[10px] font-bold leading-4 text-slate-500">{l}</div><div className="mt-0.5 flex flex-wrap items-baseline gap-x-2"><span className="text-xl font-extrabold text-[#12234b]">{v}</span></div></div><I className="h-4 w-4 shrink-0 text-[#1557ee]"/></div>)}</div>
    {panel(<div className="grid gap-3 sm:grid-cols-3" data-testid="platform-net-breakdown">
      {[['YouTube',net.youtube,`${overview.platformShare ?? '—'}% من ميزانية حملات الفيديو`],['TikTok',net.tiktok,`بعد مكافأة ${overview.tiktokReward}$ لكل مهمة مكتملة`],['Telegram',net.telegram,`الميزانية − (${overview.telegramReward}$ × عدد المشتركين المستهدف)`]].map(([platform,amount,description])=><div key={String(platform)} className="rounded-xl bg-[#f7f9fc] p-3"><div className="text-xs font-extrabold">{platform}</div><div className="mt-1 font-mono text-lg font-bold text-[#1557ee]">{usd(Number(amount))}</div><p className="mt-1 text-[10px] leading-4 text-slate-500">{description}</p></div>)}
    </div>)}
    {panel(<><div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#edf3ff] text-[#1557ee]"><ShieldCheck size={20}/></span><div><h2 className="font-extrabold">مركز العمليات</h2><p className="mt-1 text-sm leading-6 text-slate-500">تابع الطلبات والإثباتات وإشارات المخاطر من مساحة واحدة.</p></div></div><div className="mt-5 grid gap-3 md:grid-cols-2">{[['طلبات السحب',data.withdrawals.filter(x=>x.status==='قيد المراجعة').length,'withdrawals'],['إثباتات المهام',data.proofs.filter(x=>x.status==='قيد المراجعة').length,'proofs'],['إشارات المخاطر',data.suspicious.filter(x=>x.status==='مفتوح').length,'suspicious'],['تقارير الإرسال',data.reports.length,'notifications']].map(([a,b,c])=><button key={c} onClick={()=>navigateToPage(String(c))} className="flex items-center justify-between rounded-xl bg-[#f7f9fc] p-4 text-right"><span className="text-sm font-bold">{a}</span><span className="font-mono text-lg font-bold text-[#1557ee]">{b}</span></button>)}</div></>)}
  </div>;
   }
  if(page==='users') return <div className="space-y-4">{panel(<div className="flex flex-wrap gap-3">{search}<span className="self-center text-xs text-slate-400">حد أقصى 100 مستخدم في الصفحة</span></div>)}{table(['المستخدم','Telegram ID','رصيد المعلن','الأرباح','الحالة','آخر نشاط',''],visibleUsers.map(u=><tr key={u.id} className="border-b border-slate-50 hover:bg-slate-50/70"><td className={cell}><div className="flex items-center gap-2"><span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-[#edf3ff] text-xs font-extrabold text-[#1557ee] ring-1 ring-slate-200">{u.photoUrl ? <img src={u.photoUrl} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover"/> : u.avatar}</span><div><b>{u.name}</b><div className="text-xs text-slate-400">@{u.username}</div></div></div></td><td className={`${cell} font-mono`}>{u.id}</td><td className={`${cell} font-mono`}>{u.advertiserBalance.toFixed(2)} $</td><td className={`${cell} font-mono`}>{u.earnedBalance.toFixed(3)} $</td><td className={cell}><Badge>{u.status}</Badge></td><td className={cell}>{u.lastActive}</td><td className={cell}><button className={soft} onClick={()=>setDialog({kind:'user',id:u.id})}>التفاصيل</button></td></tr>))}{panel(<div className="flex items-center justify-between text-xs text-slate-500"><span>{filteredUsers.length} مستخدم</span><div className="flex gap-2"><button className={soft} disabled={pageNo<=1} onClick={()=>setPageNo(n=>n-1)}>السابق</button><span className="px-2 py-2">صفحة {pageNo} / {Math.max(1,Math.ceil(filteredUsers.length/pageSize))}</span><button className={soft} disabled={pageNo>=Math.ceil(filteredUsers.length/pageSize)} onClick={()=>setPageNo(n=>n+1)}>التالي</button></div></div>)}</div>;
   if(page==='banned') {
    const blockedUsers = data.users.filter(user => user.status === 'محظور' && (!query || [user.id,user.name,user.username].some(value=>String(value).toLowerCase().includes(query.toLowerCase()))));
    return <div className="space-y-4">{panel(<div className="flex items-center gap-3"><ShieldCheck className="h-5 w-5 text-rose-600"/><p className="text-sm text-slate-600">إدارة الحسابات المحظورة. إلغاء الحظر يعيد للمستخدم إمكانية الدخول؛ تعديل الأرصدة متاح من ملفه.</p></div>)}{panel(<div className="flex gap-3">{search}<span className="self-center whitespace-nowrap text-xs text-slate-400">{blockedUsers.length} محظور</span></div>)}{table(['المستخدم','Telegram ID','الأرصدة','الحالة','آخر نشاط','الإجراء'],blockedUsers.map(user=><tr key={user.id} className="border-b border-slate-50"><td className={cell}><div className="flex items-center gap-2"><span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-rose-50 text-xs font-bold text-rose-700">{user.photoUrl?<img src={user.photoUrl} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover"/>:user.avatar}</span><span><b>{user.name}</b><small className="block text-slate-400">@{user.username}</small></span></div></td><td className={`${cell} font-mono`}>{user.id}</td><td className={`${cell} font-mono`}>{user.advertiserBalance.toFixed(2)} / {user.earnedBalance.toFixed(3)} $</td><td className={cell}><Badge>محظور</Badge></td><td className={cell}>{user.lastActive}</td><td className={cell}><button className={soft} onClick={()=>confirm('إلغاء حظر هذا المستخدم؟',()=>updateRows('users',user.id,{status:'نشط'}),'تم إلغاء الحظر')}>إلغاء الحظر</button></td></tr>))}</div>;
   }
   if(page==='deposits') return <div className="space-y-4">{panel(<div className="flex flex-wrap gap-3">{search}{statusSelect(['ناجح','فاشل'])}</div>)}{table(['العملية / المعاملة','المستخدم','الطريقة','المبلغ','Memo / Tag','المحفظة','الحالة / الوقت'],rowData('deposits').map(r=><tr key={r.id} tabIndex={0} role="button" onClick={()=>{setSelectedDepositId(r.id);setPage('deposit-detail')}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelectedDepositId(r.id);setPage('deposit-detail')}}} className="cursor-pointer border-b border-slate-50 hover:bg-blue-50/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1557ee]"><td className={cell}><b>{r.id}</b><div className="text-[11px] text-slate-400">{r.txId}</div></td><td className={cell}><span data-no-translate>{userBy(r.userId)?.name}</span></td><td className={cell}>{r.method}</td><td className={`${cell} font-mono`}>{r.amount} {r.method==='Stars'?'XTR':'USDT'}</td><td className={`${cell} font-mono`}>{r.memoTag}</td><td className={`${cell} font-mono`}>{r.wallet||'—'}</td><td className={cell}><Badge>{r.status}</Badge><div className="mt-1 text-[10px] text-slate-400">{r.createdAt}</div>{r.reason&&<div className="mt-1 max-w-40 text-[10px] text-rose-600">{r.reason}</div>}</td></tr>))}</div>;
   if(page==='deposit-detail') {
    const deposit=data.deposits.find(row=>row.id===selectedDepositId);
    const user=userBy(deposit?.userId);
    if(!deposit) return <div className="space-y-4">{panel(<><p className="font-bold">تعذر العثور على المعاملة.</p><button className={`${soft} mt-3`} onClick={()=>navigateToPage('deposits')}>العودة إلى الإيداعات</button></>)}</div>;
    const balanceBefore=Number(deposit.balanceBefore ?? (deposit.credited ? (user?.advertiserBalance ?? 0)-Number(deposit.amount??0) : user?.advertiserBalance ?? 0));
    const markFailed=()=>{void updateRows('deposits',deposit.id,{status:'فاشل',reason:deposit.reason||'تم وضع علامة فاشل يدويًا'}).then(saved=>{if(saved)announce('تم وضع علامة فاشل وعكس الرصيد المضاف')});};
    return <div className="space-y-4">{panel(<div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold text-slate-400">معاملة إيداع</p><h2 className="mt-1 font-mono text-xl font-extrabold">{deposit.id}</h2></div><button className={soft} onClick={()=>navigateToPage('deposits')}>العودة إلى الإيداعات</button></div>)}{panel(<div className="grid gap-4 sm:grid-cols-2"><div><div className="text-xs text-slate-400">المستخدم</div><div className="mt-1 font-bold">{user?.name ?? 'مستخدم غير معروف'} · {deposit.userId}</div></div><div><div className="text-xs text-slate-400">الطريقة والمبلغ</div><div className="mt-1 font-bold">{deposit.method} · {deposit.amount} {deposit.method==='Stars'?'XTR':'USDT'}</div></div><div><div className="text-xs text-slate-400">Memo / Tag</div><div className="mt-1 font-mono text-sm">{deposit.memoTag||'—'}</div></div><div><div className="text-xs text-slate-400">معرّف التحويل</div><div className="mt-1 font-mono text-sm">{deposit.txId||'—'}</div></div><div><div className="text-xs text-slate-400">المحفظة</div><div className="mt-1 font-mono text-sm" dir="ltr">{deposit.wallet||'—'}</div></div><div><div className="text-xs text-slate-400">التاريخ</div><div className="mt-1 text-sm">{deposit.createdAt||'—'}</div></div><div><div className="text-xs text-slate-400">الرصيد قبل الإيداع</div><div className="mt-1 font-mono text-lg font-bold">{balanceBefore.toFixed(2)} USDT</div></div><div><div className="text-xs text-slate-400">الرصيد الحالي</div><div className="mt-1 font-mono text-lg font-bold">{Number(user?.advertiserBalance??0).toFixed(2)} USDT</div></div><div><div className="text-xs text-slate-400">الحالة</div><div className="mt-1"><Badge>{deposit.status}</Badge></div></div>{deposit.reason&&<div className="sm:col-span-2 text-sm text-rose-600">{deposit.reason}</div>}</div>)}{panel(<div className="flex flex-wrap items-center justify-between gap-3"><div className="text-xs leading-5 text-slate-500">عكس الرصيد يحدث فقط إذا كان هذا الإيداع قد أضافه فعلًا.</div><div className="flex gap-2"><button className={soft} onClick={()=>{navigateToPage('users');setDialog({kind:'user',id:deposit.userId})}} disabled={!user}>فتح تفاصيل المستخدم</button>{deposit.status!=='فاشل'&&<button className={`${btn} bg-rose-50 text-rose-700`} onClick={markFailed}>وضع علامة فاشل</button>}</div></div>)}</div>;
   }
   if(page==='withdrawals') return <div className="space-y-4">{panel(<div className="flex gap-3">{search}{statusSelect(['قيد المراجعة','معتمد','مرفوض'])}</div>)}{table(['الطلب','المستخدم','القناة','المبلغ','الوجهة','التاريخ','الإجراء'],rowData('withdrawals').map(r=><tr key={r.id} className="border-b border-slate-50"><td className={cell}><b>{r.id}</b></td><td className={cell}><span data-no-translate>{userBy(r.userId)?.name}</span></td><td className={cell}>{r.method}</td><td className={cell}><button className="inline-flex items-center gap-1 font-mono" aria-label="نسخ المبلغ" onClick={()=>{navigator.clipboard?.writeText(`${r.amount} USDT`);announce('تم نسخ المبلغ')}}>{r.amount} USDT<Copy size={13}/></button></td><td className={cell}><div className="flex items-center gap-1 font-mono"><span dir="ltr">{r.destination}</span><button aria-label="نسخ الوجهة" onClick={()=>{navigator.clipboard?.writeText(r.destination);announce('تم النسخ')}}><Copy size={14}/></button></div></td><td className={cell}>{r.createdAt}</td><td className={cell}>{r.status==='قيد المراجعة'?<div className="flex gap-1">{action('اعتماد',()=>{void updateRows('withdrawals',r.id,{status:'معتمد'}).then(saved=>{if(saved)announce('تم اعتماد الطلب')})})}{action('رفض',()=>confirm('رفض طلب السحب؟',()=>updateRows('withdrawals',r.id,{status:'مرفوض'}),'تم رفض الطلب'),true)}</div>:<Badge>{r.status}</Badge>}</td></tr>))}</div>;
  if(page==='campaigns') return <div className="space-y-4">{panel(<div className="flex gap-3">{search}{statusSelect(['بانتظار المراجعة','نشطة','موقوفة','مرفوضة','أوقفتها الميزانية'])}</div>)}{table(['الحملة','المستخدم','المنصة','الإعدادات','الميزانية','التقدم','الحالة','مراجعة'],rowData('campaigns').map(r=><tr key={r.id} className="border-b border-slate-50"><td className={cell}><b>{r.title}</b><div className="text-xs text-slate-400">{r.id}</div></td><td className={cell}><span data-no-translate>{userBy(r.userId)?.name}</span></td><td className={cell}>{r.platform}</td><td className={cell}>{r.platform==='YouTube'?`${r.duration} ث · CPM ${r.cpm??'—'}`:`${Number(r.targetCount??0).toLocaleString()} ${r.platform==='Telegram'?'مشترك':'متابع'}`}</td><td className={cell}>{r.budget} USDT</td><td className={cell}>{r.platform==='YouTube'?`${Number(r.views??0).toLocaleString()} / ${r.requestedViews?Number(r.requestedViews).toLocaleString():'—'}`:`${Number(r.completedCount??0).toLocaleString()} / ${Number(r.targetCount??0).toLocaleString()}`}</td><td className={cell}><Badge>{r.status}</Badge></td><td className={cell}><button className={soft} onClick={()=>setDialog({kind:'campaign',id:r.id})}>تفاصيل وإجراءات</button></td></tr>))}</div>;
   if(page==='proofs') return <div className="space-y-4">{panel(<div className="flex gap-3">{search}{statusSelect(['قيد المراجعة','معتمد','مرفوض'])}</div>)}{table(['الإثبات','المستخدم','المهمة','المكافأة','الحالة','المرفق','الإجراء'],rowData('proofs').map(r=><tr key={r.id} className="border-b border-slate-50"><td className={cell}>{r.id}</td><td className={cell}><span data-no-translate>{userBy(r.userId)?.name}</span></td><td className={cell}>{r.taskId}<div className="text-xs text-slate-400">{r.taskType}</div></td><td className={cell}>{r.reward} USDT</td><td className={cell}><Badge>{r.status}</Badge></td><td className={cell}><button className={soft} onClick={()=>setDialog({kind:'proof',id:r.id})}>عرض الصورة</button></td><td className={cell}>{r.status==='قيد المراجعة'?<div className="flex gap-1">{action('اعتماد المكافأة',()=>{void updateRows('proofs',r.id,{status:'معتمد'}).then(saved=>{if(saved)announce('تم اعتماد الإثبات وإضافة المكافأة')})})}{action('رفض',()=>setDialog({kind:'reject-proof',id:r.id}),true)}</div>:r.rejectionReason||<Badge>{r.status}</Badge>}</td></tr>))}</div>;
   if(page==='ads') {
      const filteredAds=adstera.ads.filter(ad=>
        (adStatus==='all'||(adStatus==='enabled'?ad.enabled:!ad.enabled))
        &&(!adQuery||`${ad.name} ${ad.id} ${ad.format}`.toLowerCase().includes(adQuery.trim().toLowerCase()))
      );
      const beginAdd=()=>{
         setAdDraft({id:`adstera-custom-${Date.now()}`,name:'',provider:'adstera',format:'social',code:'',enabled:false,updatedAt:new Date().toISOString().slice(0,10),builtIn:false});
        setAdPreview(null);
        window.scrollTo(0,0);
      };
      const startEdit=(ad:AdsteraAd)=>{
        setAdDraft({...ad});
        setAdPreview({...ad});
        window.scrollTo(0,0);
      };
      const refreshPreview=(ad:AdsteraAd)=>{
        setAdPreview({...ad});
        setAdPreviewKey(value=>value+1);
        window.scrollTo(0,0);
      };
      const saveDraft=async()=>{
        if(!adDraft){return;}
        if(!adDraft.name.trim()){announce('أدخل اسمًا واضحًا للكود قبل الحفظ');return;}
        if(!adDraft.code.trim()){announce('أضف الشيفرة المطلوبة قبل الحفظ');return;}
        try{
          const nextAd={...adDraft,name:adDraft.name.trim(),updatedAt:new Date().toISOString().slice(0,10)};
          await adstera.save(adstera.ads.some(ad=>ad.id===nextAd.id)?adstera.ads.map(ad=>ad.id===nextAd.id?nextAd:ad):[nextAd,...adstera.ads]);
           setAdDraft(null);
           setAdPreview(null);
          announce('تم حفظ كود Adstera بنجاح');
           window.scrollTo(0,0);
        }catch{announce('تعذر حفظ الكود على الخادم. تحقق من الاتصال ثم حاول مجددًا');}
      };
      const toggleAd=async(ad:AdsteraAd)=>{
        try{await adstera.save(adstera.ads.map(item=>item.id===ad.id?{...item,enabled:!item.enabled,updatedAt:new Date().toISOString().slice(0,10)}:item));announce(ad.enabled?'تم تعطيل الكود':'تم تفعيل الكود');}
        catch{announce('تعذر تحديث حالة الكود');}
      };
      const removeAd=(ad:AdsteraAd)=>{
        confirm(`حذف "${ad.name}" نهائيًا؟ لا يمكن التراجع عن هذا الإجراء.`,async()=>{
          try{await adstera.save(adstera.ads.filter(item=>item.id!==ad.id));}
          catch{announce('تعذر حذف الكود من الخادم');return false;}
          setAdDraft(current=>current?.id===ad.id?null:current);
          setAdPreview(current=>current?.id===ad.id?null:current);
          window.scrollTo(0,0);
        },'تم حذف الكود نهائيًا');
      };
      const sendAdCodes=async()=>{
        // الأكواد المدمجة محفوظة في سطر واحد؛ نعيدها إلى شكل Adsterra الأصلي. باقي الأكواد تُكتب كما لُصقت.
        const original=(code:string)=>code.replace(/\r\n?/g,'\n').trim().replace(/<script>window\.atOptions=(\{.*?\});<\/script>/,(_,json)=>{
          const o=JSON.parse(json);
          return `<script>\n  atOptions = {\n    'key' : '${o.key}',\n    'format' : '${o.format}',\n    'height' : ${o.height},\n    'width' : ${o.width},\n    'params' : {}\n  };\n</script>`;
        });
        const section=(provider:AdProvider,format:AdsteraFormat)=>adstera.ads.filter(ad=>ad.provider===provider&&ad.format===format).map(ad=>original(ad.builtIn?ad.code.replace(/^<script async src=/,'<script src='):ad.code)).filter(Boolean).join('\n');
        const content=([
          ['',section('adstera','320x50')],
          ['//نوع social',section('adstera','social')],
          ['//Monetag · 320x50',section('monetag','320x50')],
          ['//Monetag · social',section('monetag','social')],
        ] as const).filter(([,codes])=>codes).map(([title,codes])=>title?`${title}\n\n${codes}`:codes).join('\n\n\n');
        try{
          await apiPost('admin/ad-codes/send',{content:content+'\n'});
          announce('تم إرسال ads.txt إلى محادثتك مع البوت');
        }catch(error){
          announce(error instanceof ApiError && error.message && error.message!=='Request failed' ? error.message : 'تعذر إرسال الملف');
        }
      };
      const editorField='w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-[#12234b] outline-none transition focus:border-[#1557ee] focus:ring-2 focus:ring-blue-100';
      const draftChange=(patch:Partial<AdsteraAd>)=>{
        setAdDraft(current=>current?{...current,...patch}:current);
        if(adPreview&&adDraft?.id===adPreview.id)setAdPreview(current=>current?{...current,...patch}:current);
      };
       const previewFrame=(ad:AdsteraAd)=>ad.code.trim()
         ? <iframe key={`${ad.id}-${adPreviewKey}`} title={`معاينة ${ad.name||'الكود الجديد'}`} referrerPolicy="no-referrer-when-downgrade" srcDoc={buildAdsteraDocument(ad)} className={`mx-auto block max-w-full rounded-lg border border-slate-200 bg-white ${ad.format==='320x50'?'h-[50px] w-[320px]':'h-[100px] w-[320px]'}`} data-testid="iframe-ad-code-preview"/>
        : <div data-testid="empty-ad-preview" className="grid min-h-[100px] place-items-center rounded-lg border border-dashed border-slate-300 bg-white px-4 text-center text-[11px] leading-5 text-slate-400">أدخل الشيفرة لمعاينتها هنا.</div>;
      const previewAd=adPreview??adDraft;
      const savedEditorAd=adDraft?adstera.ads.find(ad=>ad.id===adDraft.id):undefined;
      if(adDraft) return <div dir="rtl" data-testid="page-ad-code-editor" className="space-y-4">
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e6ebf3] bg-white p-4 sm:p-5">
            <div><div className="text-[10px] font-extrabold tracking-[.12em] text-[#1557ee]">{adDraft.provider.toUpperCase()} / AD CODE</div><h2 className="mt-1 text-lg font-extrabold">{adDraft.builtIn?'تعديل الكود':'إضافة كود جديد'}</h2><p className="mt-1 text-xs text-slate-500">اختر الشبكة، ثم أضف شيفرة الإعلان التي زودك بها حسابك وراجع المعاينة قبل الحفظ.</p></div>
            <div className="flex flex-wrap gap-2">
              {savedEditorAd&&<button type="button" data-testid={`button-delete-ad-editor-${savedEditorAd.id}`} className={`${btn} min-h-10 bg-rose-50 text-rose-700 hover:bg-rose-100`} onClick={()=>removeAd(savedEditorAd)}><Trash2 size={14}/>حذف نهائي</button>}
              <button type="button" data-testid="button-close-ad-editor" className={soft} onClick={()=>{setAdDraft(null);setAdPreview(null);window.scrollTo(0,0);}}>العودة إلى الأكواد</button>
            </div>
        </section>
        <form data-testid="form-ad-code-editor" onSubmit={event=>{event.preventDefault();void saveDraft();}} className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(320px,.8fr)]">
          <section className="space-y-4 rounded-2xl border border-[#dce5f3] bg-white p-4 shadow-[0_12px_30px_rgba(18,35,75,.06)] sm:p-5">
            <label className="grid gap-1.5 text-xs font-bold text-slate-600">اسم الكود
              <input required data-testid="input-ad-code-name" aria-label="اسم الكود" value={adDraft.name} onChange={event=>draftChange({name:event.target.value})} placeholder="مثال: موضع Social للحملات" className={editorField}/>
            </label>
            <label className="grid gap-1.5 text-xs font-bold text-slate-600">شبكة الإعلانات
              <select required aria-label="شبكة الإعلانات" value={adDraft.provider} onChange={event=>draftChange({provider:event.target.value as AdProvider})} className={`${editorField} font-bold`}>
                <option value="adstera">Adsterra</option><option value="monetag">Monetag</option>
              </select>
            </label>
            <label className="grid gap-1.5 text-xs font-bold text-slate-600">نوع الإعلان
              <select required data-testid="select-ad-code-format" aria-label="نوع الإعلان" value={adDraft.format} onChange={event=>draftChange({format:event.target.value as AdsteraFormat})} className={`${editorField} font-bold`}>
                <option value="social">Social</option><option value="320x50">Banner · 320 × 50</option>
              </select>
            </label>
            <label className="grid gap-1.5 text-xs font-bold text-slate-600">الشيفرة الإعلانية
              <textarea required data-testid="textarea-ad-code" aria-label="الشيفرة الإعلانية" value={adDraft.code} onChange={event=>draftChange({code:event.target.value})} rows={12} spellCheck={false} dir="ltr" placeholder={`ألصق الشيفرة كاملة كما استلمتها من ${adDraft.provider==='monetag'?'Monetag':'Adsterra'}…`} className="w-full resize-y rounded-xl border border-[#243655] bg-[#111c32] p-3.5 font-mono text-xs leading-6 text-emerald-100 outline-none placeholder:text-slate-500 focus:border-[#7198ff] focus:ring-2 focus:ring-blue-100"/>
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button type="submit" data-testid="button-save-ad-code" className={primary}><Check size={15}/>حفظ الكود</button>
              <button type="button" data-testid="button-refresh-ad-preview" className={soft} onClick={()=>refreshPreview(adDraft)}><RefreshCw size={14}/>تحديث المعاينة</button>
            </div>
          </section>
          <section className="min-w-0 rounded-2xl border border-slate-200 bg-[#f4f7fb] p-4 sm:p-5">
            <div className="mb-4 flex items-start justify-between gap-2"><div><div className="flex items-center gap-2 text-sm font-extrabold text-[#17284d]"><Eye size={16} className="text-[#1557ee]"/>معاينة مباشرة</div><p className="mt-1 text-xs leading-5 text-slate-500">تتحدّث المعاينة مع تعديل الشيفرة؛ زر التحديث يعيد تحميلها يدويًا.</p></div><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-extrabold text-emerald-700">معزولة</span></div>
            <div className="grid min-h-36 place-items-center rounded-xl border border-dashed border-slate-200 bg-white p-3">{previewAd?previewFrame(previewAd):null}</div>
              <p className="mt-3 text-[10px] leading-5 text-slate-500">تعمل المعاينة بالطريقة المستخدمة في مهمة التصفح. أضف فقط شيفرات موثوقة من شبكة الإعلانات التي اخترتها.</p>
          </section>
        </form>
      </div>;
      if(adPreview) return <div dir="rtl" data-testid="page-ad-code-preview" className="space-y-4">
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e6ebf3] bg-white p-4 sm:p-5">
          <div><div className="text-[10px] font-extrabold tracking-[.12em] text-[#1557ee]">ADSTERRA PREVIEW</div><h2 className="mt-1 text-lg font-extrabold">معاينة {adPreview.name}</h2><p className="mt-1 text-xs text-slate-500">هذه معاينة فعلية للشيفرة داخل إطار منفصل.</p></div>
          <div className="flex flex-wrap gap-2">
            <button type="button" data-testid="button-back-ad-preview" className={soft} onClick={()=>{setAdPreview(null);window.scrollTo(0,0);}}>العودة إلى الأكواد</button>
            <button type="button" data-testid="button-refresh-ad-preview" className={soft} onClick={()=>refreshPreview(adPreview)}><RefreshCw size={14}/>تحديث المعاينة</button>
            <button type="button" data-testid="button-edit-previewed-ad" className={primary} onClick={()=>startEdit(adPreview)}><Pencil size={14}/>تعديل</button>
          </div>
        </section>
        <section className="rounded-2xl border border-[#dce5f3] bg-white p-4 shadow-[0_8px_24px_rgba(18,35,75,.045)] sm:p-6">
          <div className="grid min-h-52 place-items-center rounded-xl border border-dashed border-slate-200 bg-[#f4f7fb] p-4">{previewFrame(adPreview)}</div>
          <p className="mt-4 text-xs leading-5 text-slate-500">إذا بقيت المساحة فارغة، تحقق من صلاحية الشيفرة واستجابة Adsterra. استخدم فقط شيفرات Adsterra التي تثق بها.</p>
        </section>
      </div>;
      return <div dir="rtl" data-testid="page-adstera-management" className="space-y-4">
        <section className="relative overflow-hidden rounded-[1.35rem] bg-[#132449] p-5 text-white shadow-[0_16px_36px_rgba(18,35,75,.12)] sm:p-6">
          <div className="pointer-events-none absolute -left-12 -top-16 h-52 w-52 rounded-full border border-white/10"/><div className="pointer-events-none absolute -left-4 -top-8 h-36 w-36 rounded-full border border-white/10"/>
          <div className="relative flex flex-wrap items-end justify-between gap-5">
            <div className="max-w-2xl"><div className="mb-2 flex items-center gap-2 text-[10px] font-extrabold tracking-[.14em] text-[#f6c453]"><Code2 size={14}/> ADSTERRA + MONETAG / INVENTORY</div><h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">إدارة أكواد الإعلانات</h2><p className="mt-2 max-w-xl text-xs leading-6 text-blue-100/75 sm:text-sm">أضف أكواد Adsterra أو Monetag التي يوفرها حسابك، وعاين موضعها قبل تفعيل بطاقة الشبكة في صفحة الإعلانات.</p></div>
            <button type="button" data-testid="button-send-ad-codes" disabled={!adstera.ads.length} className={`${btn} min-h-11 border border-white/20 bg-white/10 px-4 text-white`} onClick={()=>void sendAdCodes()}><Send size={16}/> إرسال ads.txt للبوت</button>
            <button type="button" data-testid="button-add-ad-code" className={`${primary} min-h-11 rounded-xl bg-[#f6c453] px-4 text-[#17213a] hover:bg-[#ffdc7e]`} onClick={beginAdd}><Plus size={16}/> إضافة كود</button>
          </div>
          <div className="relative mt-5 grid grid-cols-2 gap-2 sm:flex sm:gap-2">
            <div className="min-w-[120px] rounded-xl border border-white/10 bg-white/[.06] px-3 py-2"><div className="text-[10px] font-bold text-blue-100/65">إجمالي الأكواد</div><div data-testid="text-ad-code-total" className="mt-1 font-mono text-lg font-bold">{adstera.ads.length}</div></div>
            <div className="min-w-[120px] rounded-xl border border-white/10 bg-white/[.06] px-3 py-2"><div className="text-[10px] font-bold text-blue-100/65">مفعّلة</div><div className="mt-1 font-mono text-lg font-bold text-emerald-300">{adstera.ads.filter(ad=>ad.enabled).length}</div></div>
            <div className="min-w-[120px] rounded-xl border border-white/10 bg-white/[.06] px-3 py-2"><div className="text-[10px] font-bold text-blue-100/65">معطّلة</div><div className="mt-1 font-mono text-lg font-bold text-amber-200">{adstera.ads.filter(ad=>!ad.enabled).length}</div></div>
          </div>
        </section>
        {!adstera.published&&<section data-testid="notice-ad-codes-unpublished" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4"><p className="text-xs font-bold leading-6 text-amber-800">{adstera.ready?'هذه الأكواد لم تُنشر على الخادم بعد. انشرها لتصل إلى كل المستخدمين.':'جارٍ تحميل الأكواد من الخادم…'}</p>{adstera.ready&&<button type="button" data-testid="button-publish-ad-codes" className={primary} onClick={async()=>{try{await adstera.save(adstera.ads);announce('تم نشر الأكواد لكل المستخدمين')}catch{announce('تعذر نشر الأكواد')}}}>نشر الأكواد للمستخدمين</button>}</section>}
        <section className="rounded-2xl border border-[#e6ebf3] bg-white p-3 shadow-[0_5px_18px_rgba(18,35,75,.035)] sm:p-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="relative min-w-0 flex-1"><span className="sr-only">البحث في الأكواد</span><Search className="absolute right-3 top-3 h-4 w-4 text-slate-400"/><input data-testid="input-ad-code-search" aria-label="البحث في الأكواد" value={adQuery} onChange={e=>setAdQuery(e.target.value)} placeholder="ابحث بالاسم أو المعرّف…" className={`${editorField} pe-10`}/></label>
            <label className="sr-only" htmlFor="ad-code-status">تصفية الحالة</label><select id="ad-code-status" data-testid="select-ad-code-status" aria-label="تصفية الأكواد حسب الحالة" value={adStatus} onChange={e=>setAdStatus(e.target.value as 'all'|'enabled'|'disabled')} className={`${editorField} sm:w-44`}><option value="all">كل الحالات</option><option value="enabled">مفعّلة فقط</option><option value="disabled">معطّلة فقط</option></select>
          </div>
          <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-100 pt-3 text-[11px] text-slate-500"><span data-testid="text-ad-code-count">عرض {filteredAds.length} من {adstera.ads.length} كود</span><span className="hidden items-center gap-1.5 sm:flex"><ShieldCheck size={13} className="text-emerald-600"/> أكواد الإعلانات تعمل في صفحة المهمة</span></div>
        </section>
        {filteredAds.length===0
          ? <section data-testid="empty-ad-codes" className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center"><span className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-[#edf3ff] text-[#1557ee]"><Search size={19}/></span><h3 className="mt-3 font-extrabold text-[#12234b]">{adstera.ads.length?'لا توجد نتائج مطابقة':'لا توجد أكواد محفوظة'}</h3><p className="mt-1 text-xs leading-5 text-slate-500">{adstera.ads.length?'جرّب تغيير عبارة البحث أو مرشح الحالة.':'أضف كودًا جديدًا لبدء إدارة مواضع Adstera.'}</p>{!adstera.ads.length&&<button type="button" className={`${primary} mt-4`} onClick={beginAdd}>إضافة أول كود</button>}</section>
           : table(['الكود','الشبكة','التنسيق','الحالة','آخر تحديث','الإجراءات'],filteredAds.map(ad=><tr data-testid={`row-ad-code-${ad.id}`} key={ad.id} className="border-b border-slate-50 transition hover:bg-[#f8faff]">
              <td className={cell}><div className="flex min-w-0 items-center gap-2.5"><span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${ad.format==='social'?'bg-[#edf3ff] text-[#1557ee]':'bg-[#fff5dd] text-[#9a6b09]'}`}>{ad.format==='social'?<Layers size={16}/>:<Monitor size={16}/>}</span><div className="min-w-0"><div className="truncate font-extrabold text-[#17284d]">{ad.name||'كود بلا اسم'}</div><div className="truncate font-mono text-[10px] text-slate-400" dir="ltr">{ad.id}{ad.builtIn?' · مدمج':''}</div></div></div></td>
               <td className={cell}><Badge>{ad.provider==='monetag'?'Monetag':'Adsterra'}</Badge></td>
              <td className={cell}><span className={`inline-flex rounded-lg px-2.5 py-1 text-[11px] font-extrabold ${ad.format==='social'?'bg-blue-50 text-blue-700':'bg-amber-50 text-amber-800'}`} dir="ltr">{ad.format==='social'?'Social':'320 × 50'}</span></td>
              <td className={cell}><span data-testid={`status-ad-code-${ad.id}`}><Badge>{ad.enabled?'مفعّل':'معطّل'}</Badge></span></td>
              <td className={`${cell} text-xs text-slate-500`}>{ad.updatedAt||'—'}</td>
              <td className={cell}><div className="flex flex-wrap gap-1.5"><button type="button" data-testid={`button-preview-ad-${ad.id}`} aria-label={`معاينة ${ad.name}`} className={`${soft} min-h-9 px-2.5`} onClick={()=>refreshPreview(ad)}><Eye size={14}/>معاينة</button><button type="button" data-testid={`button-edit-ad-${ad.id}`} aria-label={`تعديل ${ad.name}`} className={`${soft} min-h-9 px-2.5`} onClick={()=>startEdit(ad)}><Pencil size={14}/>تعديل</button><button type="button" data-testid={`button-toggle-ad-${ad.id}`} aria-label={`${ad.enabled?'تعطيل':'تفعيل'} ${ad.name}`} className={`${btn} min-h-9 px-2.5 ${ad.enabled?'bg-amber-50 text-amber-800':'bg-emerald-50 text-emerald-800'}`} onClick={()=>void toggleAd(ad)}>{ad.enabled?'تعطيل':'تفعيل'}</button><button type="button" data-testid={`button-delete-ad-${ad.id}`} aria-label={`حذف ${ad.name} نهائيًا`} className={`${btn} min-h-9 bg-rose-50 px-2.5 text-rose-700 hover:bg-rose-100`} onClick={()=>removeAd(ad)}><Trash2 size={14}/>حذف</button></div></td>
            </tr>))}
      </div>;
   }
   if(page==='ad-stats') {
    const nf=(n:number)=>Number(n??0).toLocaleString('en-US');
    const cards:[string,number,string][]=adStats?[
      ['إعلانات Monetag المشاهدة اليوم',adStats.monetag.viewedToday,'إعلانات أكّد Monetag مشاهدتها (UTC)'],
      ['أزواج Monetag المكتملة اليوم',adStats.monetag.pairsToday,`${nf(adStats.monetag.usersToday)} مستخدم`],
      ['إجمالي إعلانات Monetag المشاهدة',adStats.monetag.viewedTotal,`${nf(adStats.monetag.pairsTotal)} زوج مكتمل`],
      ['مهام التصفح اليوم (كل المستخدمين)',adStats.browsing.tasksToday,`${nf(adStats.browsing.usersToday)} مستخدم`],
      ['إجمالي مهام التصفح (كل المستخدمين)',adStats.browsing.tasksTotal,`${nf(adStats.browsing.usersTotal)} مستخدم نفّذ مهمة`],
    ]:[];
    return <div className="space-y-4">{panel(<div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs leading-5 text-slate-500">اليوم بتوقيت UTC{adStats?` (${adStats.day})`:''}. يتحدّث تلقائيًا كل 30 ثانية.</p><button className={soft} onClick={()=>void loadAdStats()}><RefreshCw size={14}/>تحديث</button></div>)}
     {adStatsError&&panel(<p className="text-sm font-bold text-rose-600">تعذر تحميل الإحصائيات من الخادم.</p>)}
     {!adStats&&!adStatsError&&panel(<p className="text-sm text-slate-500">جارٍ التحميل…</p>)}
     {adStats&&<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="ad-stats-cards">{cards.map(([label,value,note])=><div key={label} className="rounded-2xl bg-white p-4"><div className="text-[11px] font-bold text-slate-500">{label}</div><div className="mt-1 font-mono text-3xl font-extrabold text-[#1557ee]">{nf(value)}</div><div className="mt-1 text-[10px] text-slate-400">{note}</div></div>)}</div>}
     {adStats&&table(['اليوم','إعلانات Monetag','أزواج Monetag','مهام التصفح'],adStats.daily.map(r=><tr key={r.day} className="border-b border-slate-50"><td className={`${cell} font-mono`}>{r.day}</td><td className={`${cell} font-mono`}>{nf(r.monetagAds)}</td><td className={`${cell} font-mono`}>{nf(r.monetagPairs)}</td><td className={`${cell} font-mono`}>{nf(r.browseTasks)}</td></tr>))}</div>;
   }
    if(page==='settings') return <><AchievementSettingsPanel announce={announce}/><SettingsPanel values={data.settings} pricing={pricing} onSave={async v=>{
      try {
        const withdrawalSettings = await apiPatch<Pick<State['settings'], 'binanceWithdrawMin' | 'web3WithdrawMin'>>('admin/settings/withdrawal', {
          binanceWithdrawMin: Number(v.binanceWithdrawMin),
          web3WithdrawMin: Number(v.web3WithdrawMin),
        });
        const depositSettings = await apiPatch<Pick<State['settings'], 'starsDepositMin' | 'web3DepositMin'>>('admin/settings/deposit', {
          starsDepositMin: Number(v.starsDepositMin),
          web3DepositMin: Number(v.web3DepositMin),
        });
        const taskRewardSettings = await apiPatch<Record<string, number>>('admin/settings/rewards', {
          telegramTaskReward: Number(v.telegramTaskReward),
          tiktokTaskReward: Number(v.tiktokTaskReward),
        });
        const adSettings = await apiPatch<Record<string, number>>('admin/settings/ads', {
          monetagDailyLimit: Number(v.monetagDailyLimit),
          monetagReward: Number(v.monetagReward),
          monetagAdsPerReward: Number(v.monetagAdsPerReward),
          adsteraDailyLimit: Number(v.adsteraDailyLimit),
          adsteraReward: Number(v.adsteraReward),
          browseCardCount: Number(v.browseCardCount),
          browseSeconds: Number(v.browseSeconds),
          browseRefreshSeconds: Number(v.browseRefreshSeconds),
          referralPercent: Number(v.referralPercent),
        });
        const youtubeSettings = await apiPatch<{ viewerShare: number }>('admin/settings/youtube', {
          viewerShare: Number(v.youtubeViewerShare),
        });
        Object.assign(v, taskRewardSettings, adSettings, { youtubeViewerShare: youtubeSettings.viewerShare });
        if(Boolean(v.maintenance)!==Boolean(data.settings.maintenance)){
          await apiPatch('admin/settings/maintenance',{enabled:Boolean(v.maintenance)});
        }
        setData(d=>({...d,settings:{...d.settings,...v,...withdrawalSettings,...depositSettings}}));
        await loadRemote(true);
        announce('تم حفظ الإعدادات على الخادم');
      } catch (error) {
        announce(error instanceof ApiError && error.message && error.message!=='Request failed' ? error.message : 'تعذر حفظ الإعدادات على الخادم');
        await loadRemote(true);
      }
    }} onPricingSave={async nextPricing=>{try{if(JSON.stringify([nextPricing.telegram,nextPricing.tiktok])!==JSON.stringify([pricing.telegram,pricing.tiktok]))await apiPatch('admin/settings/pricing',{telegram:nextPricing.telegram,tiktok:nextPricing.tiktok});if(JSON.stringify(nextPricing.youtube)!==JSON.stringify(pricing.youtube))await apiPatch('admin/settings/youtube',{cpmOptions:Object.fromEntries(nextPricing.youtube.map(tier=>[tier.value,tier.price]))});announce('تم حفظ الأسعار على الخادم')}catch(error){announce(error instanceof ApiError && error.message && error.message!=='Request failed' ? error.message : 'تعذر حفظ الأسعار على الخادم')}finally{notifyPricingUpdated()}}}/><WheelSettingsPanel announce={announce}/><TextsPanel announce={announce}/></>;
    if(page==='store') return <StoreSettingsPanel announce={announce}/>;
    if(page==='images') return <SiteImagesPanel announce={announce}/>;
    if(page==='maintenance') return <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className={`p-5 sm:p-7 ${data.settings.maintenance?'bg-amber-50':'bg-emerald-50'}`}><span className={`grid h-12 w-12 place-items-center rounded-2xl ${data.settings.maintenance?'bg-amber-100 text-amber-700':'bg-emerald-100 text-emerald-700'}`}><Activity size={22}/></span><h2 className="mt-4 text-xl font-extrabold">{data.settings.maintenance?'الصيانة مفعّلة':'الخدمة تعمل بشكل طبيعي'}</h2><p className="mt-2 max-w-xl text-sm leading-6 text-slate-600">{data.settings.maintenance?'الطلبات الجديدة للمستخدمين متوقفة مؤقتًا. يبقى دخول المشرف متاحًا حتى تنتهي الصيانة.':'فعّل الصيانة لإيقاف واجهات المستخدم مؤقتًا مع الإبقاء على وصول المشرف إلى لوحة الإدارة.'}</p><button className={`${btn} mt-5 min-h-11 ${data.settings.maintenance?'bg-emerald-600 text-white':'bg-amber-500 text-white'}`} onClick={()=>{const enabled=!Boolean(data.settings.maintenance);apiPatch<{maintenance:boolean}>('admin/settings/maintenance',{enabled}).then(result=>{setData(d=>({...d,settings:{...d.settings,maintenance:result.maintenance}}));announce(enabled?'تم تفعيل وضع الصيانة':'تم إنهاء الصيانة')}).catch(()=>announce('تعذر تغيير وضع الصيانة'))}}>{data.settings.maintenance?'إنهاء الصيانة':'بدء الصيانة'}</button></div><div className="p-5 text-xs leading-6 text-slate-500">يُحفظ هذا الخيار على قاعدة البيانات، ويُطبّق من الخادم على طلبات المستخدمين. يستطيع المشرف متابعة الإدارة أثناء الصيانة.</div></section>;
    if(page==='notifications') return <NotificationPanel reports={data.reports} onSend={async r=>{const {image,...reportFields}=r;const result=await apiPost<NotifyResult>('admin/notifications/send',{title:r.title,message:r.message,recipientMode:r.recipientMode,userIds:r.userIds,buttonText:r.buttonText,buttonUrl:r.buttonUrl,image:image??undefined});const report={...reportFields,hasImage:Boolean(image),id:`NTF-${Date.now()}`,createdAt:new Date().toLocaleString('ar'),status:result.queued?`في طابور الإرسال (${result.targeted})`:result.sent>0?`أُرسل ${result.sent} من ${result.targeted}${result.failed?` · تعذّر ${result.failed}`:''}`:`فشل الإرسال (${result.failed})`};setData(d=>({...d,reports:[report,...d.reports].slice(0,50)}));announce(result.queued?`أُضيف الإشعار إلى طابور الإرسال (${result.targeted})`:result.sent>0?`تم إرسال الإشعار إلى ${result.sent} مستخدم${result.failed?` · تعذّر ${result.failed}`:''}`:'فشل الإرسال إلى جميع المستلمين');return result}}/>;
    if(page==='notification-preview') return <NotificationPreviewPanel appLanguage={appLanguage} onBack={()=>onPageChange('notifications')}/>;
    if(page==='notification-images') return <NotificationImagesPanel announce={announce}/>;
   if(page==='audit') return <div className="space-y-4">{panel(<p className="text-xs leading-5 text-slate-500">آخر 500 تغيير حالة نفّذه مشرف محفوظة على الخادم، مع المسؤول والقسم والسجل والحالة الجديدة.</p>)}{table(['الوقت','المسؤول','القسم','معرّف السجل','الحالة الجديدة'],data.adminAudit.filter(r=>!query||[r.adminId,r.collection,r.recordId,r.newStatus].some(value=>String(value??'').toLowerCase().includes(query.toLowerCase()))).map(r=><tr key={r.id} className="border-b border-slate-50"><td className={cell}>{r.createdAt}</td><td className={cell}>{userBy(Number(r.adminId))?.name || r.adminId}</td><td className={cell}>{({users:'المستخدمون',deposits:'الإيداعات',withdrawals:'السحوبات',campaigns:'الحملات',proofs:'الإثباتات',suspicious:'الإشارات المشبوهة'} as Record<string,string>)[String(r.collection)] || r.collection}</td><td className={cell}>{r.recordId}</td><td className={cell}><Badge>{r.newStatus}</Badge></td></tr>))}</div>;
  return <div className="space-y-4">{panel(<div className="flex gap-3">{search}{statusSelect(['مفتوح','تمت المراجعة'])}</div>)}{table(['الإشارة','المستخدم','نوع الإشارة','الوقت','الحالة','الإجراء'],rowData('suspicious').map(r=><tr key={r.id} className="border-b border-slate-50"><td className={cell}>{r.id}</td><td className={cell}>{userBy(r.userId)?.name} · {r.userId}</td><td className={cell}>{r.attempt}</td><td className={cell}>{r.createdAt}</td><td className={cell}><Badge>{r.status}</Badge></td><td className={cell}>{action('حظر المستخدم',()=>confirm('حظر هذا المستخدم؟',async()=>{const banned=await updateRows('users',r.userId as number,{status:'محظور'});if(banned)await updateRows('suspicious',r.id,{status:'تمت المراجعة'});return banned},'تم حظر المستخدم'),true)}</td></tr>))}</div>;
 };

  return <main dir="rtl" className="admin-console min-h-[100dvh] bg-[#f7f9fc] px-3 pb-28 pt-4 text-[#12234b] sm:px-6 lg:px-8">
  <div className="mx-auto max-w-[1440px]">{header}
    <div className="mt-5">{content()}</div>
  </div>
  {toast&&<div role="status" className="fixed bottom-20 right-4 z-[110] rounded-xl bg-[#12234b] px-4 py-3 text-sm font-bold text-white shadow-xl">{toast}</div>}
  {dialog&&<Dialog dialog={dialog} data={data} userBy={userBy} onClose={()=>setDialog(null)} onConfirmAction={async()=>{const run=pendingAction;const successMessage=pendingSuccessMessage;setPendingAction(null);setDialog(null);try{const result=await run?.();if(result!==false)announce(successMessage)}catch{announce('تعذر تنفيذ الإجراء')}}} onConfirm={async(id,patch,kind)=>{let saved=true;if(kind==='user-edit'||kind==='user'){saved=await saveUserPatch(id as number,patch)}else if(kind==='reject-proof'){saved=await updateRows('proofs',id as string,patch)}else if(kind==='campaign'){saved=await updateRows('campaigns',id as string,patch)}if(saved){setDialog(null);announce('تم حفظ التغيير')}return saved}} onDelete={deleteUser} onDeleteCampaign={deleteCampaign} onAction={(cb,message,successMessage)=>{confirm(message??'تأكيد الإجراء؟',cb,successMessage)}}/>}
 </main>;
}

type NotificationCatalogItem = {
 id: string;
 category: string;
 image: string;
 title: Record<Language, string>;
 description: Record<Language, string>;
};

function NotificationPreviewPanel({appLanguage,onBack}:{appLanguage:Language;onBack:()=>void}) {
 const language:Language=appLanguage;
 const ar=language==='ar';
 const [sending,setSending]=useState(false);
 const [progress,setProgress]=useState<{done:number;total:number;failed:number}|null>(null);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const sendAll=async()=>{
  if(sending)return;
  setSending(true);setError('');setNotice('');setProgress(null);
  try{
   const catalog=await apiGet<NotificationCatalogItem[]>('admin/notifications/catalog');
   let failed=0;
   setProgress({done:0,total:catalog.length,failed:0});
   for(let index=0;index<catalog.length;index+=1){
    try{await apiPost<{sent:boolean}>('admin/notifications/test',{type:catalog[index].id,language});}
    catch{failed+=1;}
    setProgress({done:index+1,total:catalog.length,failed});
    if(index<catalog.length-1)await new Promise(resolve=>setTimeout(resolve,1200));
   }
   if(failed===0)setNotice(ar?'تم إرسال جميع الإشعارات التجريبية إلى محادثتك مع البوت.':'All sample notifications were sent to your bot chat.');
   else setError(ar?`تعذر إرسال ${failed} إشعار. تأكد من أنك بدأت المحادثة مع البوت (Start).`:`${failed} notification(s) could not be delivered. Make sure you have started the bot chat.`);
  }catch{
   setError(ar?'تعذر تحميل قائمة الإشعارات.':'Could not load notification templates.');
  }finally{setSending(false);}
 };
 return <section dir={ar?'rtl':'ltr'} className="space-y-4 text-slate-800">
  <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
   <h2 className="flex items-center gap-2 text-lg font-extrabold"><BellRing size={19} className="text-blue-600"/>{ar?'معاينة إشعارات البوت':'Bot notification preview'}</h2>
   <button type="button" onClick={onBack} className={soft}><ArrowLeft size={15}/>{ar?'العودة إلى إدارة الإشعارات':'Back to notification sending'}</button>
  </header>
  {error&&<p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{error}</p>}
  {notice&&<p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">{notice}</p>}
  <div className="grid place-items-center gap-3 rounded-2xl border border-slate-200 bg-white p-8">
   <button type="button" data-testid="button-send-all-notification-previews" disabled={sending} onClick={()=>void sendAll()} className={`${primary} min-h-12 min-w-48`}><Send size={16}/>{sending?(ar?'جارٍ الإرسال…':'Sending…'):(ar?'إرسال':'Send')}</button>
   {progress&&<p className="text-xs font-semibold text-slate-500" dir="ltr">{progress.done} / {progress.total}</p>}
  </div>
 </section>;
}

function SettingsPanel({values,onSave,pricing,onPricingSave}:{values:Record<string,any>;onSave:(v:Record<string,any>)=>Promise<void>;pricing:LocalPricing;onPricingSave:(pricing:LocalPricing)=>void|Promise<void>}) {
 const [v,setV]=useState(values); useEffect(()=>setV(values),[values]);
 const [saving,setSaving]=useState(false);
 const [editing,setEditing]=useState<{platform:PricingPlatform;index:number}|null>(null);
 const [tierDraft,setTierDraft]=useState({value:'',price:''});
 const [pricingDraft,setPricingDraft]=useState(pricing); useEffect(()=>setPricingDraft(pricing),[pricing]);
 const pricingOptions:[PricingPlatform,string][]=[['youtube','YouTube'],['tiktok','TikTok'],['telegram','Telegram']];
 const fields:[string,string][]=[['binanceWithdrawMin','الحد الأدنى للسحب عبر Binance (USDT)'],['web3WithdrawMin','الحد الأدنى للسحب عبر Web3 (USDT)'],['starsDepositMin','الحد الأدنى للإيداع عبر Stars (دولار) · من الخادم'],['web3DepositMin','الحد الأدنى للإيداع عبر Web3 (USDT) · من الخادم'],['youtubeViewerShare','حصة المشاهد من كل مشاهدة YouTube (%) · المنصة تأخذ الباقي · من الخادم'],['telegramTaskReward','مكافأة مهمة Telegram (USDT) · من الخادم'],['tiktokTaskReward','مكافأة مهمة TikTok (USDT) · من الخادم']];
 const openTier=(platform:PricingPlatform,index:number)=>{const tier=pricingDraft[platform][index];setTierDraft({value:String(tier.value),price:String(tier.price)});setEditing({platform,index});};
 const saveTier=()=>{if(!editing)return;const value=Number(tierDraft.value),price=Number(tierDraft.price);if(!Number.isFinite(value)||value<=0||!Number.isFinite(price)||price<0)return;const next={...pricingDraft,[editing.platform]:pricingDraft[editing.platform].map((tier,index)=>index===editing.index?{value,price}:tier)};setPricingDraft(next);onPricingSave(next);setEditing(null);};
  return <div className="space-y-4"><section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"><h2 className="mb-4 font-extrabold">ضوابط المنصة</h2><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{fields.map(([key,label])=><Field key={key} label={label} type="number" min={key.endsWith('WithdrawMin')?'0.000001':key.endsWith('DepositMin')?'1':undefined} step="any" value={v[key]} onChange={e=>setV({...v,[key]:Number(e.target.value)})}/>)}</div><div className="mt-5 border-t border-slate-100 pt-4"><h3 className="text-sm font-extrabold">الإعلانات (يُطبَّق من الخادم)</h3><p className="mb-3 mt-1 text-xs text-slate-500">عدد المكافآت اليومي لكل مستخدم وسعر المكافأة لكل إعلان. Monetag: مكافأة واحدة بعد مشاهدة العدد المحدد من الإعلانات (الافتراضي 2).</p><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{([['monetagDailyLimit','Monetag · الحد اليومي (عدد)','1'],['monetagReward','Monetag · سعر المكافأة (USDT)','any'],['monetagAdsPerReward','Monetag · عدد الإعلانات قبل المكافأة (1-10)','1'],['adsteraDailyLimit','Adsterra · الحد اليومي (عدد)','1'],['adsteraReward','Adsterra · سعر المكافأة (USDT)','any']] as [string,string,string][]).map(([key,label,step])=><Field key={key} label={label} type="number" min="0" step={step} value={v[key]} onChange={e=>setV({...v,[key]:Number(e.target.value)})}/>)}</div></div><div className="mt-5 border-t border-slate-100 pt-4"><h3 className="mb-3 text-sm font-extrabold">صفحة التصفح والإحالات</h3><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{([['browseCardCount','عدد الكروت الإعلانية (1-100)','1','1','100'],['browseSeconds','مدة مهمة التصفح (ثانية)','1','5','600'],['browseRefreshSeconds','تحديث الإعلانات كل (ثانية)','1','2','300'],['referralPercent','نسبة أرباح الإحالة (%)','any','0','100']] as [string,string,string,string,string][]).map(([key,label,step,min,max])=><Field key={key} label={label} type="number" min={min} max={max} step={step} value={v[key]} onChange={e=>setV({...v,[key]:Number(e.target.value)})}/>)}</div></div><label className="mt-4 flex min-h-11 items-center gap-3 rounded-xl bg-[#fff9eb] p-3 text-sm font-bold"><input type="checkbox" checked={v.maintenance} onChange={e=>setV({...v,maintenance:e.target.checked})}/> وضع الصيانة</label><button disabled={saving} className={`${primary} mt-4 min-h-11`} onClick={async()=>{setSaving(true);try{await onSave(v)}finally{setSaving(false)}}}>{saving?'جارٍ الحفظ…':'حفظ الإعدادات'}</button></section>
  <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"><div className="mb-4"><h2 className="font-extrabold">أسعار المعلنين</h2><p className="mt-1 text-xs leading-5 text-slate-500">مكافآت مهام Telegram وTikTok الثابتة مستقلة عن هذه الأسعار. تعديل YouTube يسري على الحملات الجديدة فقط.</p></div><div className="space-y-5">{pricingOptions.map(([platform,name])=><div key={platform}><div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-extrabold">{name}</h3><span className="text-[10px] text-slate-400">٤ خيارات ثابتة</span></div><div className="divide-y divide-slate-100 rounded-xl bg-[#f8faff] px-3">{pricingDraft[platform].map((tier,index)=><div key={`${platform}-${index}`} className="flex min-h-14 items-center gap-2 py-2"><div className="min-w-0 flex-1"><div className="truncate text-xs font-bold">{tier.value.toLocaleString('en-US')} {platform==='youtube'?'ثانية':platform==='tiktok'?'متابع':'مشترك'}</div><div className="mt-0.5 text-[11px] text-slate-500">{platform==='youtube'?<><b className="font-mono text-[#12234b]">${tier.price.toFixed(2)}</b> CPM</>:<>سعر المعلن <b className="font-mono text-[#12234b]">${tier.price.toFixed(2)}</b></>}</div></div><button type="button" data-testid={`button-edit-price-${platform}-${index}`} className={`${soft} min-h-10 min-w-[64px]`} onClick={()=>openTier(platform,index)}>تعديل</button></div>)}</div></div>)}</div></section>
  {editing&&<div className="fixed inset-0 z-[120] flex items-end justify-center bg-[#061333]/45 p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={event=>{if(event.target===event.currentTarget)setEditing(null)}}><section role="dialog" aria-modal="true" aria-labelledby="pricing-editor-title" className="w-full max-w-md rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl sm:rounded-3xl"><div className="mb-4 flex items-center justify-between"><div><h2 id="pricing-editor-title" className="font-extrabold">تعديل سعر {pricingOptions.find(item=>item[0]===editing.platform)?.[1]}</h2></div><button type="button" aria-label="إغلاق" className="grid h-11 w-11 place-items-center rounded-xl text-slate-500 hover:bg-slate-100" onClick={()=>setEditing(null)}><X size={18}/></button></div><div className="grid gap-3 sm:grid-cols-2"><Field label={editing.platform==='youtube'?'المدة (ثانية) · ثابتة':editing.platform==='tiktok'?'عدد المتابعين':'عدد المشتركين'} type="number" min="1" step="1" disabled={editing.platform==='youtube'} value={tierDraft.value} onChange={event=>setTierDraft({...tierDraft,value:event.target.value})}/><Field label={editing.platform==='youtube'?'سعر CPM ($)':'سعر المعلن ($)'} type="number" min="0" step="0.01" value={tierDraft.price} onChange={event=>setTierDraft({...tierDraft,price:event.target.value})}/></div><div className="mt-5 grid grid-cols-2 gap-2"><button type="button" className={`${soft} min-h-11`} onClick={()=>setEditing(null)}>إغلاق</button><button type="button" className={`${primary} min-h-11`} onClick={saveTier}>حفظ</button></div></section></div>}</div>;
}

const MAX_NOTIFICATION_IMAGE_SIDE = 1280;
const MAX_NOTIFICATION_IMAGE_CHARS = 3_200_000;

function explainTelegramError(reason: string) {
 if (/can't initiate conversation|cannot initiate/i.test(reason)) return 'المستخدم لم يبدأ محادثة مع البوت بعد (يجب أن يضغط Start في البوت)';
 if (/blocked by the user/i.test(reason)) return 'المستخدم حظر البوت';
 if (/chat not found/i.test(reason)) return 'المحادثة غير موجودة: المعرّف غير صحيح أو لم يبدأ المستخدم البوت';
 if (/user is deactivated/i.test(reason)) return 'حساب المستخدم محذوف أو معطّل';
 if (/unauthorized|not configured/i.test(reason)) return 'رمز البوت غير صحيح أو غير مضبوط على الخادم (TELEGRAM_BOT_TOKEN)';
 if (/too many requests/i.test(reason)) return 'تجاوز حد الإرسال في Telegram، أعد المحاولة بعد قليل';
 if (/timed out|network error/i.test(reason)) return 'تعذر الاتصال بخوادم Telegram';
 if (/wrong file identifier|failed to get http url content|image_process_failed|photo_invalid/i.test(reason)) return 'رفض Telegram الصورة، جرّب صورة أخرى';
 return 'خطأ من Telegram';
}

async function prepareNotificationImage(file: File): Promise<string> {
 if (!file.type.startsWith('image/')) throw new Error('اختر ملف صورة (JPG أو PNG أو WEBP)');
 if (file.size > 20 * 1024 * 1024) throw new Error('حجم الصورة كبير جدًا (الحد 20MB)');
 const objectUrl = URL.createObjectURL(file);
 try {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
   const element = new Image();
   element.onload = () => resolve(element);
   element.onerror = () => reject(new Error('تعذر قراءة الصورة، جرّب صورة أخرى'));
   element.src = objectUrl;
  });
  const longest = Math.max(image.naturalWidth, image.naturalHeight);
  if (!longest) throw new Error('تعذر قراءة الصورة، جرّب صورة أخرى');
  const scale = Math.min(1, MAX_NOTIFICATION_IMAGE_SIDE / longest);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('المتصفح لا يدعم معالجة الصور');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.86, 0.72, 0.58, 0.45]) {
   const dataUrl = canvas.toDataURL('image/jpeg', quality);
   if (dataUrl.length <= MAX_NOTIFICATION_IMAGE_CHARS) return dataUrl;
  }
  throw new Error('تعذر تصغير الصورة بما يكفي، اختر صورة أصغر');
 } finally {
  URL.revokeObjectURL(objectUrl);
 }
}

async function prepareSiteImage(file: File): Promise<string> {
 if (!file.type.startsWith('image/')) throw new Error('اختر ملف صورة (PNG أو JPG أو WEBP)');
 if (file.size > 20 * 1024 * 1024) throw new Error('حجم الصورة كبير جدًا (الحد 20MB)');
 const objectUrl = URL.createObjectURL(file);
 try {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
   const element = new Image();
   element.onload = () => resolve(element);
   element.onerror = () => reject(new Error('تعذر قراءة الصورة، جرّب صورة أخرى'));
   element.src = objectUrl;
  });
  const longest = Math.max(image.naturalWidth, image.naturalHeight);
  if (!longest) throw new Error('تعذر قراءة الصورة، جرّب صورة أخرى');
  // JPG يبقى JPG؛ غير ذلك يُحفظ PNG كي تبقى الشفافية.
  const asJpeg = file.type === 'image/jpeg';
  for (const side of [800, 600, 450, 320]) {
   const scale = Math.min(1, side / longest);
   const canvas = document.createElement('canvas');
   canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
   canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
   const context = canvas.getContext('2d');
   if (!context) throw new Error('المتصفح لا يدعم معالجة الصور');
   if (asJpeg) { context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height); }
   context.drawImage(image, 0, 0, canvas.width, canvas.height);
   const webp = canvas.toDataURL('image/webp', 0.86);
   // Safari لا يدعم إنتاج WEBP فيعود إلى JPG أو PNG.
   const dataUrl = webp.startsWith('data:image/webp') ? webp : asJpeg ? canvas.toDataURL('image/jpeg', 0.88) : canvas.toDataURL('image/png');
   if (dataUrl.length <= MAX_SITE_IMAGE_CHARS) return dataUrl;
  }
  throw new Error('تعذر تصغير الصورة بما يكفي، اختر صورة أصغر');
 } finally {
  URL.revokeObjectURL(objectUrl);
 }
}

function SiteImagesPanel({announce}:{announce:(s:string)=>void}) {
 const {images:versions,sizes}=useSiteImages();
 const [drafts,setDrafts]=useState<Record<string,{width:string;height:string}>>({});
 useEffect(()=>{setDrafts(Object.fromEntries(SITE_IMAGE_SLOTS.map(item=>[item.slot,{width:sizes[item.slot]?.width?String(sizes[item.slot]?.width):'',height:sizes[item.slot]?.height?String(sizes[item.slot]?.height):''}])))},[sizes]);
 const setDraft=(slot:SiteImageSlot,key:'width'|'height',value:string)=>setDrafts(d=>({...d,[slot]:{...(d[slot]??{width:'',height:''}),[key]:value}}));
 const saveSize=async(slot:SiteImageSlot,clear=false)=>{
  setError('');
  const draft=drafts[slot]??{width:'',height:''};
  const parse=(value:string)=>value.trim()===''||clear?null:Number(value);
  const width=parse(draft.width),height=parse(draft.height);
  const bad=(v:number|null)=>v!==null&&(!Number.isInteger(v)||v<8||v>1200);
  if(bad(width)||bad(height)){setError('العرض والارتفاع يجب أن يكونا عددين صحيحين بين 8 و1200 بكسل');return}
  setBusy(slot);
  try{
   await apiPatch('admin/settings/image-size',{slot,width,height});
   await refreshSiteImages();
   announce(width===null&&height===null?'تم استرجاع الحجم الافتراضي':'تم حفظ حجم الصورة');
  }catch(e){setError(failure(e))}
  finally{setBusy(null)}
 };
 const [busy,setBusy]=useState<SiteImageSlot|null>(null);
 const [error,setError]=useState('');
 const inputs=useRef<Partial<Record<SiteImageSlot,HTMLInputElement|null>>>({});
 const failure=(e:unknown)=>e instanceof ApiError&&e.message&&e.message!=='Request failed'?e.message:e instanceof Error?e.message:'تعذر تنفيذ العملية';
 const change=async(slot:SiteImageSlot,file:File|undefined)=>{
  const input=inputs.current[slot]; if(!file){return}
  setError(''); setBusy(slot);
  try{
   const image=await prepareSiteImage(file);
   await apiPatch('admin/settings/images',{slot,image});
   await refreshSiteImages();
   announce('تم تغيير الصورة');
  }catch(e){setError(failure(e))}
  finally{setBusy(null); if(input)input.value=''}
 };
 const reset=async(slot:SiteImageSlot)=>{
  setError(''); setBusy(slot);
  try{
   await apiPatch('admin/settings/images',{slot,image:null});
   await refreshSiteImages();
   announce('تم استرجاع الصورة الافتراضية');
  }catch(e){setError(failure(e))}
  finally{setBusy(null)}
 };
 return <section className="space-y-4">
  <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
   <h2 className="flex items-center gap-2 font-extrabold"><ImagePlus size={18} className="text-[#1557ee]"/>صور المنصة</h2>
   <p className="mt-1 text-xs leading-5 text-slate-500">اختر صورة من جهازك لتبديل أي صورة في المنصة، وحدّد عرضها وارتفاعها بالبكسل. كل شيء يُحفظ على الخادم ويظهر لجميع المستخدمين فورًا، ويمكنك العودة للأصل في أي وقت. اترك أحد الحقلين فارغًا ليبقى على حجمه الافتراضي.</p>
  </div>
  {error&&<p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{error}</p>}
  <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
   {SITE_IMAGE_SLOTS.map(item=>{
    const custom=Boolean(versions[item.slot]);
    const working=busy===item.slot;
    return <div key={item.slot} data-testid={`row-site-image-${item.slot}`} className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
     <span className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-slate-100 ring-1 ring-slate-200"><img src={siteImageSrc(item.slot,versions)} alt={item.label} className="h-full w-full object-contain"/></span>
     <div className="min-w-0 flex-1 basis-48">
      <div className="flex flex-wrap items-center gap-2"><b className="text-sm">{item.label}</b><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${custom?'bg-blue-50 text-blue-700':'bg-slate-100 text-slate-500'}`}>{custom?'مخصصة':'الافتراضية'}</span></div>
      <p className="mt-1 text-xs leading-5 text-slate-500">{item.where}</p>
     </div>
     <div className="flex gap-2">
      <input ref={el=>{inputs.current[item.slot]=el}} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={e=>void change(item.slot,e.target.files?.[0])}/>
      <button type="button" data-testid={`button-change-image-${item.slot}`} disabled={busy!==null} className={primary} onClick={()=>inputs.current[item.slot]?.click()}><ImagePlus size={14}/>{working?'جارٍ الرفع…':'اختيار صورة'}</button>
      {custom&&<button type="button" data-testid={`button-reset-image-${item.slot}`} disabled={busy!==null} className={soft} onClick={()=>void reset(item.slot)}><RefreshCw size={14}/>استرجاع الأصلية</button>}
     </div>
     <div className="flex w-full flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
      <Field label={`العرض (px) · الافتراضي ${item.width}`} type="number" inputMode="numeric" min="8" max="1200" step="1" placeholder={String(item.width)} data-testid={`input-image-width-${item.slot}`} className="!w-32" value={drafts[item.slot]?.width??''} onChange={e=>setDraft(item.slot,'width',e.target.value)}/>
      <Field label={`الارتفاع (px) · الافتراضي ${item.height}`} type="number" inputMode="numeric" min="8" max="1200" step="1" placeholder={String(item.height)} data-testid={`input-image-height-${item.slot}`} className="!w-32" value={drafts[item.slot]?.height??''} onChange={e=>setDraft(item.slot,'height',e.target.value)}/>
      <button type="button" data-testid={`button-save-image-size-${item.slot}`} disabled={busy!==null} className={primary} onClick={()=>void saveSize(item.slot)}><Check size={14}/>حفظ الحجم</button>
      {sizes[item.slot]&&<button type="button" data-testid={`button-reset-image-size-${item.slot}`} disabled={busy!==null} className={soft} onClick={()=>void saveSize(item.slot,true)}>الحجم الافتراضي</button>}
     </div>
    </div>;
   })}
  </div>
 </section>;
}

type NotificationImageItem = { id: string; category: string; title: { ar: string; en: string }; description: { ar: string; en: string }; version: string | null };
const NOTIFICATION_CATEGORY_LABELS: Record<string, string> = { users: 'للمستخدمين', advertisers: 'للمعلنين', admin: 'للإدارة' };
const MAX_TEMPLATE_IMAGE_CHARS = 700_000;

// صورة الإشعار تُرفع إلى Telegram مع كل رسالة، لذلك تُصغَّر إلى JPG خفيف.
async function prepareTemplateImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('اختر ملف صورة (JPG أو PNG أو WEBP)');
  if (file.size > 20 * 1024 * 1024) throw new Error('حجم الصورة كبير جدًا (الحد 20MB)');
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('تعذر قراءة الصورة، جرّب صورة أخرى'));
      element.src = objectUrl;
    });
    const longest = Math.max(image.naturalWidth, image.naturalHeight);
    if (!longest) throw new Error('تعذر قراءة الصورة، جرّب صورة أخرى');
    for (const side of [1280, 1024, 800, 640]) {
      const scale = Math.min(1, side / longest);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('المتصفح لا يدعم معالجة الصور');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.86, 0.72, 0.58]) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length <= MAX_TEMPLATE_IMAGE_CHARS) return dataUrl;
      }
    }
    throw new Error('تعذر تصغير الصورة بما يكفي، اختر صورة أصغر');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function NotificationImagesPanel({announce}:{announce:(s:string)=>void}) {
 const [items,setItems]=useState<NotificationImageItem[]|null>(null);
 const [busy,setBusy]=useState<string|null>(null);
 const [error,setError]=useState('');
 const inputs=useRef<Record<string,HTMLInputElement|null>>({});
 const failure=(e:unknown)=>e instanceof ApiError&&e.message&&e.message!=='Request failed'?e.message:e instanceof Error?e.message:'تعذر تنفيذ العملية';
 const load=async()=>{
  try{setItems(await apiGet<NotificationImageItem[]>('admin/notifications/images'))}
  catch(e){setError(failure(e))}
 };
 useEffect(()=>{void load()},[]);
 const change=async(id:string,file:File|undefined)=>{
  const input=inputs.current[id]; if(!file){return}
  setError(''); setBusy(id);
  try{
   const image=await prepareTemplateImage(file);
   await apiPatch('admin/notifications/image',{type:id,image});
   await load();
   announce('تم تغيير صورة الإشعار');
  }catch(e){setError(failure(e))}
  finally{setBusy(null); if(input)input.value=''}
 };
 const reset=async(id:string)=>{
  setError(''); setBusy(id);
  try{
   await apiPatch('admin/notifications/image',{type:id,image:null});
   await load();
   announce('تم استرجاع الصورة الافتراضية');
  }catch(e){setError(failure(e))}
  finally{setBusy(null)}
 };
 const base=import.meta.env.BASE_URL;
 return <section className="space-y-4">
  <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
   <h2 className="flex items-center gap-2 font-extrabold"><ImagePlus size={18} className="text-[#1557ee]"/>صور الإشعارات</h2>
   <p className="mt-1 text-xs leading-5 text-slate-500">اختر صورة من جهازك لتبديل صورة أي إشعار يرسله البوت. تُحفظ على الخادم وتُستخدم في الإشعارات القادمة خلال دقيقة تقريبًا، ويمكنك العودة للأصل في أي وقت.</p>
  </div>
  {error&&<p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{error}</p>}
  {!items&&!error&&<p className="text-xs text-slate-500">جارٍ التحميل…</p>}
  {items&&<div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
   {items.map(item=>{
    const custom=Boolean(item.version);
    const working=busy===item.id;
    return <div key={item.id} data-testid={`row-notification-image-${item.id}`} className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
     <span className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-slate-100 ring-1 ring-slate-200"><img src={`${base}api/notification-image/${item.id}?v=${encodeURIComponent(item.version??'default')}`} alt={item.title.ar} loading="lazy" className="h-full w-full object-cover"/></span>
     <div className="min-w-0 flex-1 basis-48">
      <div className="flex flex-wrap items-center gap-2"><b className="text-sm">{item.title.ar}</b><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${custom?'bg-blue-50 text-blue-700':'bg-slate-100 text-slate-500'}`}>{custom?'مخصصة':'الافتراضية'}</span><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">{NOTIFICATION_CATEGORY_LABELS[item.category]??item.category}</span></div>
      <p className="mt-1 text-xs leading-5 text-slate-500">{item.description.ar}</p>
     </div>
     <div className="flex gap-2">
      <input ref={el=>{inputs.current[item.id]=el}} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={e=>void change(item.id,e.target.files?.[0])}/>
      <button type="button" data-testid={`button-change-notification-image-${item.id}`} disabled={busy!==null} className={primary} onClick={()=>inputs.current[item.id]?.click()}><ImagePlus size={14}/>{working?'جارٍ الرفع…':'اختيار صورة'}</button>
      {custom&&<button type="button" data-testid={`button-reset-notification-image-${item.id}`} disabled={busy!==null} className={soft} onClick={()=>void reset(item.id)}><RefreshCw size={14}/>استرجاع الأصلية</button>}
     </div>
    </div>;
   })}
  </div>}
 </section>;
}

function NotificationPanel({reports,onSend}:{reports:Row[];onSend:(r:Record<string,any>)=>Promise<NotifyResult>}) {
 const draftKey='vidreward.admin.notification-draft.v1';
 const [draft]=useState(()=>{try{return JSON.parse(localStorage.getItem(draftKey)??'{}')}catch{return {}}});
 const [title,setTitle]=useState(String(draft.title??''));
 const [body,setBody]=useState(String(draft.body??''));
 const [buttonTitle,setButtonTitle]=useState(String(draft.buttonTitle??''));
 const [link,setLink]=useState(String(draft.link??''));
 const [recipientMode,setRecipientMode]=useState<'all'|'ids'>('all');
 const [userIds,setUserIds]=useState('');
 const [image,setImage]=useState<string|null>(null);
 const [imageName,setImageName]=useState('');
 const [imageBusy,setImageBusy]=useState(false);
 const [sending,setSending]=useState(false);
 const [error,setError]=useState('');
 const [result,setResult]=useState<NotifyResult|null>(null);
 const fileInput=useRef<HTMLInputElement>(null);
 useEffect(()=>{try{localStorage.setItem(draftKey,JSON.stringify({title,body,buttonTitle,link}))}catch{}},[title,body,buttonTitle,link]);
 const clearImage=()=>{setImage(null);setImageName('');if(fileInput.current)fileInput.current.value=''};
 const reset=()=>{setTitle('');setBody('');setButtonTitle('');setLink('');setError('');clearImage();try{localStorage.removeItem(draftKey)}catch{}};
 const pickImage=async(file:File|undefined)=>{if(!file)return;setError('');setImageBusy(true);try{const prepared=await prepareNotificationImage(file);setImage(prepared);setImageName(file.name)}catch(failure){setError(failure instanceof Error?failure.message:'تعذر تجهيز الصورة')}finally{setImageBusy(false);if(fileInput.current)fileInput.current.value=''}};
 const send=async()=>{if(!title.trim()||!body.trim()||sending||imageBusy)return;if(Boolean(buttonTitle.trim())!==Boolean(link.trim())){setError('أدخل نص الزر ورابطه معًا أو اترك الحقلين فارغين.');return}const ids=userIds.split(/[,\s]+/).map(value=>value.trim()).filter(Boolean);if(recipientMode==='ids'&&(!ids.length||ids.length>500||ids.some(id=>!/^\d{1,20}$/.test(id)))){setError('أدخل من 1 إلى 500 معرّف Telegram رقميًا مفصولًا بفواصل.');return}setSending(true);setError('');setResult(null);try{const outcome=await onSend({title:title.trim(),body,message:body.trim(),buttonTitle,buttonText:buttonTitle.trim(),link,buttonUrl:link.trim(),recipientMode,userIds:ids,image});setResult(outcome);if(outcome.sent>0)reset()}catch(failure){setError(failure instanceof ApiError&&failure.message&&failure.message!=='Request failed'?failure.message:'تعذر الإرسال. تحقق من اتصال الخادم ثم حاول مجددًا.')}finally{setSending(false)}};
 const resultTone=result?(result.sent===0?'border-rose-200 bg-rose-50 text-rose-800':result.failed>0?'border-amber-200 bg-amber-50 text-amber-900':'border-emerald-200 bg-emerald-50 text-emerald-800'):'';
 return <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(300px,.8fr)]"><section className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="mb-1 font-extrabold">إرسال إشعار عبر Telegram</h2><p className="mb-4 text-xs leading-5 text-slate-500">يرسل الخادم الرسالة باستخدام توكن البوت المحفوظ في الأسرار، إلى المستخدمين المسجلين أو إلى معرّفات محددة. لا يصل الإشعار إلا لمن بدأ محادثة مع البوت.</p><div className="grid gap-4"><Field label="العنوان" value={title} onChange={e=>setTitle(e.target.value)} placeholder="عنوان الإشعار" data-testid="input-notification-title"/><label className="grid gap-1.5 text-xs font-bold text-slate-600">نص الرسالة<textarea data-testid="textarea-notification-body" value={body} onChange={e=>setBody(e.target.value)} rows={5} className="rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-blue-400"/></label>
 <div className="grid gap-2" data-testid="notification-image-picker"><span className="text-xs font-bold text-slate-600">صورة مع الإشعار (اختياري)</span><input ref={fileInput} type="file" accept="image/*" className="hidden" data-testid="input-notification-image" onChange={e=>void pickImage(e.target.files?.[0])}/>{image?<div className="rounded-xl border border-slate-200 bg-[#f7f9fc] p-3"><img src={image} alt="معاينة صورة الإشعار" data-testid="img-notification-preview" className="mx-auto max-h-64 w-auto max-w-full rounded-lg object-contain"/><p className="mt-2 truncate text-center text-[11px] text-slate-500" dir="ltr">{imageName}</p><div className="mt-3 grid grid-cols-2 gap-2"><button type="button" className={soft} disabled={imageBusy||sending} onClick={()=>fileInput.current?.click()}><ImagePlus size={14}/>تغيير الصورة</button><button type="button" data-testid="button-remove-notification-image" className={`${btn} bg-rose-50 text-rose-700`} disabled={sending} onClick={clearImage}><Trash2 size={14}/>إزالة الصورة</button></div></div>:<button type="button" data-testid="button-pick-notification-image" className={`${soft} min-h-11 w-full border-dashed`} disabled={imageBusy||sending} onClick={()=>fileInput.current?.click()}><ImagePlus size={15}/>{imageBusy?'جارٍ تجهيز الصورة…':'اختيار صورة من الجهاز'}</button>}</div>
 <div className="grid gap-3 sm:grid-cols-2"><Field label="نص زر الرابط (اختياري)" value={buttonTitle} onChange={e=>setButtonTitle(e.target.value)}/><Field label="رابط الزر (اختياري)" value={link} onChange={e=>setLink(e.target.value)} placeholder="https://…"/></div><label className="grid gap-1.5 text-xs font-bold text-slate-600">المستلمون<select value={recipientMode} onChange={e=>setRecipientMode(e.target.value as 'all'|'ids')} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"><option value="all">جميع المستخدمين المسجلين غير المحظورين</option><option value="ids">معرّفات Telegram محددة</option></select></label>{recipientMode==='ids'&&<label className="grid gap-1.5 text-xs font-bold text-slate-600">معرّفات المستخدمين<textarea value={userIds} onChange={e=>setUserIds(e.target.value)} rows={3} placeholder="123456789, 987654321" className="rounded-xl border border-slate-200 p-3 font-mono text-sm outline-none focus:border-blue-400"/></label>}{error&&<p role="alert" className="text-xs text-rose-600">{error}</p>}
 {result&&<div role="status" data-testid="notification-send-result" className={`rounded-xl border p-3 text-xs leading-6 ${resultTone}`}><b className="block text-sm">{result.sent===0?'فشل الإرسال':result.failed>0?'تم الإرسال جزئيًا':'تم الإرسال بنجاح'}</b><span>المستهدفون: {result.targeted} · وصل: {result.sent} · فشل: {result.failed}{result.skipped?` · تم تجاهل ${result.skipped} معرّف (غير مسجّل أو محظور)`:''}{result.withImage?' · مع صورة':' · نص فقط'}</span>{(result.errors??[]).map(item=><div key={item.reason} className="mt-1 rounded-lg bg-white/70 px-2 py-1"><b>{explainTelegramError(item.reason)}</b> <span className="font-mono text-[10px] opacity-70" dir="ltr">({item.count}) {item.reason}</span></div>)}</div>}
 <div className="flex flex-wrap gap-2"><button type="button" data-testid="button-send-notification" className={`${primary} min-h-11 w-full`} disabled={!title.trim()||!body.trim()||sending||imageBusy} onClick={()=>void send()}><Megaphone size={15}/>{sending?'جارٍ الإرسال…':image?'إرسال النص والصورة عبر البوت':'إرسال عبر البوت'}</button><button type="button" data-testid="button-clear-notification" className={soft} onClick={()=>{reset();setResult(null)}}>مسح المسودة</button></div></div></section><section className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="mb-4 font-extrabold">سجل الإشعارات</h2><div className="space-y-3">{reports.length?reports.map(r=><div key={r.id} className="rounded-xl bg-[#f7f9fc] p-3"><div className="flex justify-between gap-2"><b className="text-sm">{r.title}</b><Badge>{r.status}</Badge></div><p className="mt-1 text-xs text-slate-500">{r.body}</p>{r.hasImage&&<p className="mt-2 text-[11px] font-bold text-slate-500">مرفق صورة</p>}{r.buttonTitle&&<p className="mt-2 text-[11px] font-bold text-[#1557ee]">{r.buttonTitle}{r.link?` · ${r.link}`:''}</p>}<div className="mt-2 text-[10px] text-slate-400">{r.createdAt}</div></div>):<p className="rounded-xl bg-[#f7f9fc] p-5 text-center text-sm text-slate-400">لا توجد إشعارات مرسلة بعد</p>}</div></section></div>;
}

function ProofImages({id}:{id:string}) {
 const [images,setImages]=useState<string[]|null>(null);
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  let active=true;
  apiGet<{images:string[]}>(`proofs/${id}/images`).then(d=>{if(active)setImages(d.images)}).catch(()=>{if(active)setFailed(true)});
  return ()=>{active=false};
 },[id]);
 if(!images) return <p className="text-xs text-slate-500">{failed?'تعذر تحميل الصورة':'جارٍ التحميل…'}</p>;
 return <>{images.map((src,index)=><img key={index} src={src} alt={`صورة الإثبات ${index+1}`} className="max-h-[60vh] w-full rounded-xl object-contain"/>)}</>;
}

function Dialog({dialog,data,userBy,onClose,onConfirm,onConfirmAction,onDelete,onDeleteCampaign,onAction}:{dialog:{kind:string;id?:string|number};data:State;userBy:(id:number|undefined)=>User|undefined;onClose:()=>void;onConfirm:(id:any,patch:any,kind:string)=>Promise<boolean>;onConfirmAction:()=>void;onDelete:(id:number)=>Promise<boolean>;onDeleteCampaign:(id:string)=>Promise<boolean>;onAction:(cb:()=>Promise<boolean|void>|boolean|void,message?:string,successMessage?:string)=>void}) {
 const [values,setValues]=useState<Record<string,any>>({}); const user=dialog.kind==='user'||dialog.kind==='user-edit'?userBy(Number(dialog.id)):undefined;
  const campaign=data.campaigns.find(x=>x.id===dialog.id);const proof=data.proofs.find(x=>x.id===dialog.id);
 useEffect(()=>{if(user)setValues({...user})},[dialog.id]);
 const field=(key:string,label:string,type='text')=><Field label={label} type={type} inputMode={type==='number'?'decimal':undefined} step={type==='number'?'any':undefined} min={type==='number'?'0':undefined} value={values[key]??''} onChange={e=>setValues(v=>({...v,[key]:e.target.value}))}/>;
 const [saving,setSaving]=useState(false);
 const save=(patch:Record<string,any>=values)=>onConfirm(dialog.id,patch,dialog.kind);
 const saveUserChanges=async()=>{if(!user||saving)return;const patch:Record<string,any>={};if(String(values.name??'').trim()!==String(user.name??'').trim())patch.name=values.name;if(String(values.username??'').replace(/^@/,'').trim()!==String(user.username??'').replace(/^@/,'').trim())patch.username=values.username;for(const key of ['advertiserBalance','earnedBalance'] as const){const raw=String(values[key]??'').trim();if(raw===''||Number(raw)!==Number(user[key]))patch[key]=raw}setSaving(true);try{await onConfirm(dialog.id,patch,dialog.kind)}finally{setSaving(false)}};
 let content:React.ReactNode=null;let heading='تفاصيل';
 if(dialog.kind==='user'||dialog.kind==='user-edit'){heading='ملف المستخدم';content=user&&<div className="space-y-3"><div className="grid grid-cols-2 gap-3"><div className="rounded-xl bg-slate-50 p-3"><small>معرّف Telegram</small><div className="font-mono font-bold">{user.id}</div></div><div className="rounded-xl bg-slate-50 p-3"><small>الحالة</small><div><Badge>{user.status}</Badge></div></div></div><div className="grid gap-3 sm:grid-cols-2">{field('name','الاسم')}{field('username','اسم المستخدم')}{field('advertiserBalance','رصيد المعلن','number')}{field('earnedBalance','الأرباح','number')}</div><div className="grid grid-cols-2 gap-3 text-xs"><p>تاريخ التسجيل<br/><b>{user.joinedAt}</b></p><p>آخر تسجيل دخول<br/><b>{user.lastLogin}</b></p><p>آخر نشاط<br/><b>{user.lastActive}</b></p><p>دُعي بواسطة<br/><b>{user.invitedBy}</b></p></div><WheelSpinsGrant key={user.id} userId={user.id}/><div className="flex flex-wrap gap-2"><button className={primary} disabled={saving} onClick={()=>void saveUserChanges()}>{saving?'جارٍ الحفظ…':'حفظ التعديلات والأرصدة'}</button><button className={soft} onClick={()=>onAction(()=>save({status:user.status==='نشط'?'محظور':'نشط'}))}>{user.status==='نشط'?'حظر':'إلغاء الحظر'}</button><button className={`${btn} bg-rose-50 text-rose-700`} onClick={()=>onAction(()=>onDelete(user.id),'حذف هذا المستخدم نهائيًا مع كل بياناته (أرصدته وحملاته وسجلاته)؟ لا يمكن التراجع. إن أردت منعه فقط فاستخدم «حظر».','تم حذف المستخدم')}><Trash2 size={14}/> حذف المستخدم</button></div></div>}
 else if(dialog.kind==='campaign'){const isYt=campaign?.platform==='YouTube';const isTg=campaign?.platform==='Telegram';const embed=isYt?getEmbedUrl(String(campaign?.videoUrl??'')):'';const infoCell=(label:string,value:unknown)=><span className="rounded-lg bg-slate-50 px-2 py-1.5">{label}: <b className="text-slate-700">{String(value??'—')}</b></span>;heading=isYt?'مراجعة فيديو YouTube':isTg?'مراجعة حملة Telegram':'مراجعة حملة TikTok';content=campaign&&<div className="space-y-3"><div className="aspect-video overflow-hidden rounded-xl bg-slate-900">{isYt?(embed?<iframe title="معاينة فيديو الحملة" className="h-full w-full" src={embed} allow="encrypted-media; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin"/>:<div className="grid h-full place-items-center text-xs text-white/70">لا تتوفر معاينة</div>):campaign.image?<img src={String(campaign.image).startsWith('/api/')?`${import.meta.env.BASE_URL}${String(campaign.image).slice(1)}`:campaign.image} alt={campaign.title} className="h-full w-full object-cover"/>:<div className="grid h-full place-items-center text-xs text-white/70">لا توجد صورة للحملة</div>}</div><h3 className="font-bold" data-no-translate>{campaign.title}</h3><div className="grid grid-cols-2 gap-2 text-xs text-slate-500">{infoCell('المنصة',campaign.platform)}{infoCell('الميزانية',`${campaign.budget} USDT`)}{isYt?<>{infoCell('المدة',`${campaign.duration} ثانية`)}{infoCell('CPM',campaign.cpm)}{infoCell('المشاهدات المطلوبة',campaign.requestedViews)}{infoCell('المشاهدات المنفذة',campaign.views)}</>:<>{infoCell(isTg?'المشتركون المستهدفون':'المتابعون المستهدفون',campaign.targetCount)}{infoCell(isTg?'انضموا':'أرسلوا إثباتًا',campaign.joinedCount)}{infoCell(isTg?'اكتملوا':'اعتُمدوا',campaign.completedCount)}</>}</div>{campaign.videoUrl&&<a href={campaign.videoUrl} target="_blank" rel="noreferrer" dir="ltr" className="block break-all rounded-lg bg-slate-50 px-2 py-1.5 text-left text-xs font-bold text-[#1557ee]">{campaign.videoUrl}</a>}<div className="flex flex-wrap gap-2">{['نشطة','مرفوضة','موقوفة'].map(status=><button key={status} className={status==='مرفوضة'?`${btn} bg-rose-50 text-rose-700`:soft} onClick={()=>status==='مرفوضة'?onAction(()=>save({status})):save({status})}>{status==='نشطة'?'اعتماد':status==='مرفوضة'?'رفض':'إيقاف مؤقت'}</button>)}<button type="button" data-testid="button-delete-campaign-permanently" className={`${btn} bg-rose-600 text-white`} onClick={()=>onAction(()=>onDeleteCampaign(String(campaign.id)),'حذف هذه الحملة نهائيًا مع كل سجلات إنجازها؟ لا يمكن التراجع. إن أردت إخفاءها مؤقتًا فاستخدم «إيقاف مؤقت».','تم حذف الحملة نهائيًا')}><Trash2 size={14}/> حذف الحملة نهائيًا</button></div></div>}
 else if(dialog.kind==='proof'){heading='صورة إثبات المهمة';content=proof&&<div className="max-h-[70vh] space-y-3 overflow-y-auto"><ProofImages key={String(proof.id)} id={String(proof.id)}/><p className="mt-3 text-xs text-slate-500">{userBy(proof.userId)?.name} · {proof.taskId}</p></div>}
 else if(dialog.kind==='reject-proof'){heading='رفض الإثبات';content=<div className="space-y-3"><label className="grid gap-1.5 text-xs font-bold">سبب الرفض<textarea value={values.reason??''} onChange={e=>setValues({...values,reason:e.target.value})} rows={3} className="rounded-xl border border-slate-200 p-3"/></label><button className={`${btn} bg-rose-600 text-white`} onClick={()=>onAction(()=>save({status:'مرفوض',rejectionReason:values.reason||'لم يطابق الإثبات المتطلبات'}))}>رفض الإثبات</button></div>}
  else {heading='تأكيد الإجراء';content=<div className="space-y-4"><p className="text-sm">{dialog.id}</p><div className="flex gap-2"><button className={`${btn} bg-rose-600 text-white`} onClick={onConfirmAction}>تأكيد</button><button className={soft} onClick={onClose}>إلغاء</button></div></div>}
 const userFullPage=dialog.kind==='user'||dialog.kind==='user-edit';
 return <div className={`fixed inset-0 z-[100] flex justify-center bg-[#061333]/45 backdrop-blur-sm ${userFullPage?'items-stretch p-0 sm:items-center sm:p-4':'items-end p-0 sm:items-center sm:p-4'}`} onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}><section role="dialog" aria-modal="true" className={`${userFullPage?'h-[100dvh] w-full max-w-none rounded-none sm:h-auto sm:max-h-[92dvh] sm:max-w-xl sm:rounded-3xl':'max-h-[92dvh] w-full max-w-xl rounded-t-3xl sm:rounded-3xl'} overflow-y-auto bg-white p-5 shadow-2xl`}><header className="mb-4 flex items-center justify-between"><h2 className="font-extrabold">{heading}</h2><button aria-label="إغلاق" onClick={onClose} className="rounded-lg p-2 hover:bg-slate-100"><X size={18}/></button></header>{content}</section></div>;
}