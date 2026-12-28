import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Send, Trash2, UserRound } from 'lucide-react';
import { apiGet, apiPost } from '@/lib/api';
import { useLanguage } from '@/i18n';
import { frameUrl } from '@/lib/avatarFrame';

type Message = { id: number; text: string; name: string; photoUrl: string | null; frame: string | null; frameVersion: string | null; mine: boolean; createdAt: string; admin: boolean; proof: { amount: string; currency: string; txid: string; username: string | null } | null };
type Chat = { isAdmin: boolean; messages: Message[] };

export const chatSeenKey = () => `vr-chat-seen:${window.Telegram?.WebApp?.initDataUnsafe?.user?.id ?? ''}`;
const linkPattern = /(https?:\/\/|www\.|t\.me\/|\.(com|net|org|io|me|app|xyz)(?![a-z]))/i;
const toHref = (part: string) => (/^https?:\/\//i.test(part) ? part : `https://${part}`);
// روابط قابلة للضغط في رسائل الأدمن فقط.
const withLinks = (text: string) => text.split(/(\s+)/).map((part, i) => (linkPattern.test(part)
  ? <a key={i} href={toHref(part)} target="_blank" rel="noreferrer" className="break-all underline">{part}</a>
  : part));

export function ChatPage({ onClose }: { onClose: () => void }) {
  const { language } = useLanguage();
  const ar = language === 'ar';
  const [chat, setChat] = useState<Chat | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);

  const load = () => apiGet<Chat>('chat').then(setChat);
  useEffect(() => {
    let timer = 0;
    let active = true;
    const poll = async () => {
      if (document.visibilityState === 'visible') await load().catch(() => undefined);
      if (active) timer = window.setTimeout(poll, 4000);
    };
    void poll();
    return () => { active = false; window.clearTimeout(timer); };
  }, []);
  // ننزل لآخر رسالة فقط إن كان المستخدم في الأسفل.
  const lastId = chat?.messages.at(-1)?.id;
  useEffect(() => {
    if (lastId) try { window.localStorage.setItem(chatSeenKey(), String(lastId)); } catch { /* اختياري */ }
    if (atBottom.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [lastId]);

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : (ar ? 'تعذر الإرسال' : 'Could not send'));
  const send = async () => {
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    setError('');
    try {
      await apiPost('chat', { text: value });
      setText('');
      atBottom.current = true;
      await load();
    } catch (e) {
      if (!chat?.isAdmin && linkPattern.test(value)) setText('');
      fail(e);
    }
    setSending(false);
  };
  const remove = (id: number) => apiPost('chat/delete', { id }).then(load).catch(fail);

  return createPortal(
    <div dir={ar ? 'rtl' : 'ltr'} className="fixed inset-0 z-[80] flex h-[100dvh] flex-col bg-[#08080c] text-white">
      <header className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
        <button type="button" onClick={onClose} aria-label={ar ? 'رجوع' : 'Back'} className="grid h-10 w-10 place-items-center rounded-xl bg-white/10">
          <ArrowRight className={`h-5 w-5 ${ar ? '' : 'rotate-180'}`} />
        </button>
        <b>{ar ? 'المحادثة' : 'Chat'}</b>
      </header>
      {/* data-no-translate: رسائل المستخدمين لا تُترجم ولا تُستبدل */}
      <div ref={list} data-no-translate onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }} className="flex-1 space-y-4 overflow-y-auto px-4 py-5">
        {chat && !chat.messages.length && <p className="text-center text-sm text-white/50">{ar ? 'ابدأ المحادثة' : 'Start the conversation'}</p>}
        {chat?.messages.map((m) => (m.proof ? (
          <article key={m.id} className="relative mx-auto w-full max-w-[290px] rounded-3xl border border-[#e9c36a66] bg-gradient-to-b from-[#1d1708] to-[#0c0c10] p-4 text-center shadow-[0_0_24px_#e9c36a22]">
            <p className="text-xs font-extrabold text-emerald-400">✓ {ar ? 'إثبات سحب' : 'Withdrawal proof'}</p>
            <div className="relative mx-auto mt-3 h-16 w-16">
              <span className="grid h-full w-full place-items-center overflow-hidden rounded-full bg-white/10">
                {m.photoUrl ? <img src={m.photoUrl} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <UserRound className="h-7 w-7" />}
              </span>
              {m.frame && <img src={frameUrl(m.frame, m.frameVersion)} alt="" className="pointer-events-none absolute -inset-[21.4%] h-[142.8%] w-[142.8%] max-w-none" />}
            </div>
            <p className="mt-3 text-sm font-bold"><bdi>{m.proof.username ?? `${m.name}..`}</bdi></p>
            <p dir="ltr" className="my-1 text-3xl font-black text-[#f6d77a]">{m.proof.amount} <span className="text-sm">{m.proof.currency}</span></p>
            <div dir="ltr" className="mt-2 rounded-xl bg-black/40 px-3 py-2 text-start">
              <span className="text-[10px] text-white/50">TXID</span>
              <p className="select-all break-all font-mono text-[11px]">{m.proof.txid}</p>
            </div>
            {chat.isAdmin && <button type="button" onClick={() => void remove(m.id)} aria-label={ar ? 'حذف' : 'Delete'} className="absolute end-3 top-3 text-white/40"><Trash2 className="h-4 w-4" /></button>}
          </article>
        ) : (
          <div key={m.id} className={`flex items-end gap-3 ${m.mine ? '' : 'flex-row-reverse'}`}>
            <div className="relative h-9 w-9 shrink-0">
              <span className="grid h-full w-full place-items-center overflow-hidden rounded-full bg-white/10">
                {m.photoUrl ? <img src={m.photoUrl} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <UserRound className="h-5 w-5" />}
              </span>
              {m.frame && <img src={frameUrl(m.frame, m.frameVersion)} alt="" className="pointer-events-none absolute -inset-[21.4%] h-[142.8%] w-[142.8%] max-w-none" />}
            </div>
            <div className={`max-w-[75%] rounded-2xl px-3 py-2 ${m.mine ? 'bg-[#1557ee]' : 'bg-white/10'}`}>
              <div className="flex items-center gap-2 text-xs font-bold text-[#f6d77a]">
                <bdi>{m.name}..</bdi>
                {chat.isAdmin && <button type="button" onClick={() => void remove(m.id)} aria-label={ar ? 'حذف' : 'Delete'} className="text-white/50"><Trash2 className="h-3.5 w-3.5" /></button>}
              </div>
              <p dir="auto" className="whitespace-pre-wrap break-words text-sm">{m.admin ? withLinks(m.text) : m.text}</p>
              <time className="block text-[10px] text-white/50">{new Date(m.createdAt).toLocaleTimeString(ar ? 'ar' : 'en', { hour: '2-digit', minute: '2-digit' })}</time>
            </div>
          </div>
        )))}
      </div>
      {error && <p role="alert" className="px-4 pb-1 text-xs text-rose-400">{error}</p>}
      <p className="px-4 text-end text-[10px] text-white/40">{Array.from(text).length}/{chat?.isAdmin && linkPattern.test(text) ? 300 : 26}</p>
      <div className="flex gap-2 border-t border-white/10 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <input value={text} onChange={(e) => { const v = e.target.value; setText(chat?.isAdmin && linkPattern.test(v) ? v.slice(0, 300) : Array.from(v).slice(0, 26).join('')); }} onKeyDown={(e) => { if (e.key === 'Enter') void send(); }} placeholder={ar ? 'اكتب رسالة…' : 'Write a message…'} className="min-w-0 flex-1 rounded-2xl bg-white/10 px-4 py-3 text-base outline-none" />
        <button type="button" disabled={sending || !text.trim()} onClick={() => void send()} aria-label={ar ? 'إرسال' : 'Send'} className="grid w-12 place-items-center rounded-2xl bg-[#1557ee] disabled:opacity-40">
          <Send className={`h-5 w-5 ${ar ? '-scale-x-100' : ''}`} />
        </button>
      </div>
    </div>,
    document.body,
  );
}
