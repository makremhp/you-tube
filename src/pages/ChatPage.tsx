import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, ArrowUp, Check, Trash2, UserRound } from 'lucide-react';
import { apiGet, apiPost } from '@/lib/api';
import { useLanguage } from '@/i18n';
import { frameUrl } from '@/lib/avatarFrame';
import { ChatSkeleton } from '@/components/skeleton';
import { BubbleFrame } from '@/components/bubble-frame';

type Message = { id: number; text: string; name: string; photoUrl: string | null; frame: string | null; frameVersion: string | null; bubble: string | null; mine: boolean; createdAt: string; admin: boolean; proof: { amount: string; currency: string; txid: string; username: string | null } | null };
type Chat = { isAdmin: boolean; messages: Message[]; online: { count: number; photos: (string | null)[] } };

// آخر الرسائل تبقى في الذاكرة لتظهر فورًا عند إعادة فتح المحادثة.
let cached: Chat | null = null;

function Avatar({ message, size }: { message: Message; size: string }) {
  return (
    <div className={`relative shrink-0 ${size}`}>
      <span className="grid h-full w-full place-items-center overflow-hidden rounded-full bg-gradient-to-br from-[#353347] to-[#1b1a26]">
        {message.photoUrl ? <img src={message.photoUrl} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <UserRound className="h-1/2 w-1/2" />}
      </span>
      {message.frame && <img src={frameUrl(message.frame, message.frameVersion)} alt="" className="pointer-events-none absolute -inset-[21.4%] h-[142.8%] w-[142.8%] max-w-none" />}
    </div>
  );
}

function ProofCard({ message, ar, onDelete }: { message: Message; ar: boolean; onDelete?: () => void }) {
  const [open, setOpen] = useState(false);
  const proof = message.proof!;
  const txid = proof.txid ?? '';
  const isUrl = /^https:\/\//i.test(txid);
  const short = txid.length > 18 ? `${txid.slice(0, 8)}…${txid.slice(-6)}` : txid;
  return (
    <article className="mx-auto w-full max-w-[320px] rounded-2xl border border-transparent px-3 py-2.5 shadow-[0_10px_28px_#000a,0_0_22px_#e9c36a26] [background:linear-gradient(#100e0a,#0c0b0d)_padding-box,linear-gradient(120deg,#fff3c4,#8a641b_30%,#3a2d10_55%,#f6d77a_85%,#8a641b)_border-box]">
      <div className="flex items-center gap-3">
        <Avatar message={message} size="h-10 w-10" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-bold"><bdi>{proof.username ?? `${message.name}..`}</bdi></div>
          <span className="flex items-center gap-1 text-[10px] font-bold text-[#3ee6a0]"><Check className="h-3 w-3" strokeWidth={4} />{ar ? 'سحب مكتمل' : 'Withdrawal completed'}</span>
        </div>
        <div dir="ltr" className="text-end">
          <b className="bg-gradient-to-b from-[#fff1b8] to-[#d9a62e] bg-clip-text text-[22px] leading-relaxed text-transparent">{proof.amount}</b>
          <span className="block text-[9px] tracking-[3px] text-[#e9c36a]">{proof.currency}</span>
        </div>
      </div>
      {(txid || onDelete) && <div dir="ltr" className="mt-2 flex items-center justify-end gap-2">
        {txid && <>
        <span className="text-[9px] text-[#e9c36a]">TXID</span>
        <span className={`min-w-0 flex-1 text-[10px] text-white/60 ${open ? 'select-all break-all' : 'truncate'}`}>{open ? txid : short}</span>
        <button type="button" onClick={() => (isUrl ? window.open(txid, '_blank', 'noreferrer') : setOpen(!open))} className="rounded-full border border-[#e9c36a55] px-3 py-0.5 text-[10px] text-[#f6d77a]">
          {open ? (ar ? 'إغلاق' : 'Close') : (ar ? 'فتح' : 'Open')}
        </button>
        </>}
        {onDelete && <button type="button" onClick={onDelete} aria-label={ar ? 'حذف' : 'Delete'} className="text-white/40"><Trash2 className="h-3.5 w-3.5" /></button>}
      </div>}
    </article>
  );
}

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
  const [chat, setChat] = useState<Chat | null>(cached);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);

  const load = () => apiGet<Chat>('chat').then((data) => { cached = data; setChat(data); });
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
    <div dir={ar ? 'rtl' : 'ltr'} className="fixed inset-0 z-[80] flex h-[100dvh] flex-col text-white [background:radial-gradient(90%_40%_at_100%_0,#e9c36a1a,transparent_70%),radial-gradient(90%_50%_at_0_100%,#7b4dff14,transparent_70%),#08080c]">
      <header className="flex items-center gap-3 border-b border-[#e9c36a40] bg-[#0b0a0f]/80 px-3.5 py-2.5">
        <button type="button" onClick={onClose} aria-label={ar ? 'رجوع' : 'Back'} className="grid h-9 w-9 place-items-center rounded-full border border-white/10 bg-white/5">
          <ArrowRight className={`h-5 w-5 ${ar ? '' : 'rotate-180'}`} />
        </button>
        <div>
          <b className="block text-base">{ar ? 'المحادثة' : 'Chat'}</b>
          <span className="block text-[10px] text-[#e9c36a]">{ar ? 'مجتمع VidReward' : 'VidReward community'}</span>
        </div>
        {chat && (
          <div className="ms-auto flex items-center gap-1" aria-label={`${chat.online.count} ${ar ? 'متصل' : 'online'}`}>
            {chat.online.photos.map((photo, i) => (
              <span key={i} className="grid h-[17px] w-[17px] place-items-center overflow-hidden rounded-full border border-[#e9c36a80] bg-[#353347]">
                {photo ? <img src={photo} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <UserRound className="h-2.5 w-2.5" />}
              </span>
            ))}
            <span className="px-0.5 text-[#e9c36a]">..</span>
            <b className="text-xs text-[#3ee6a0]">{chat.online.count}</b>
          </div>
        )}
      </header>
      {/* data-no-translate: رسائل المستخدمين لا تُترجم ولا تُستبدل */}
      <div ref={list} data-no-translate onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }} className="flex-1 space-y-3 overflow-y-auto px-3.5 py-4">
        {!chat && <ChatSkeleton />}
        {chat && !chat.messages.length && <p className="text-center text-sm text-white/50">{ar ? 'ابدأ المحادثة' : 'Start the conversation'}</p>}
        {chat?.messages.map((m) => (m.proof ? (
          <ProofCard key={m.id} message={m} ar={ar} onDelete={chat.isAdmin ? () => void remove(m.id) : undefined} />
        ) : (() => {
          // الإطار للرسائل القصيرة فقط؛ رسائل روابط الأدمن الطويلة تبقى بالشكل العادي.
          const framed = m.bubble && Array.from(m.text).length <= 26 ? m.bubble : null;
          const time = new Date(m.createdAt).toLocaleTimeString(ar ? 'ar' : 'en', { hour: '2-digit', minute: '2-digit' });
          const body = <p dir="auto" className="min-w-0 whitespace-pre-wrap break-words text-sm">{m.admin ? withLinks(m.text) : m.text}</p>;
          return (
            <div key={m.id} className={`flex items-start gap-3 ${m.mine ? '' : 'flex-row-reverse'}`}>
              <Avatar message={m} size="h-[34px] w-[34px]" />
              <div className={framed ? `flex min-w-0 flex-1 flex-col ${m.mine ? 'items-start' : 'items-end'}` : 'max-w-[74%]'}>
                <div className={`mx-1.5 mb-0.5 flex items-center gap-2 text-[11px] font-bold text-[#f6d77a] ${m.mine ? '' : 'justify-end'}`}>
                  <bdi>{m.name}..</bdi>
                  {framed && <time className="text-[9px] font-normal text-white/40">{time}</time>}
                  {chat.isAdmin && <button type="button" onClick={() => void remove(m.id)} aria-label={ar ? 'حذف' : 'Delete'} className="text-white/40"><Trash2 className="h-3 w-3" /></button>}
                </div>
                {framed ? <BubbleFrame id={framed}>{body}</BubbleFrame> : (
                  <div className={`flex items-end gap-2.5 border px-3 py-1.5 ${m.mine ? 'rounded-2xl rounded-ss-[4px] border-[#e9c36a59] bg-gradient-to-br from-[#2a2210] to-[#191408]' : 'rounded-2xl rounded-se-[4px] border-white/[0.07] bg-[#17161f]/90'}`}>
                    {body}
                    <time className="text-[9px] text-white/40">{time}</time>
                  </div>
                )}
              </div>
            </div>
          );
        })()
        ))}
      </div>
      {error && <p role="alert" className="px-5 pb-1 text-xs text-rose-400">{error}</p>}
      <p className="px-5 text-end text-[9px] text-white/40">{Array.from(text).length}/{chat?.isAdmin && linkPattern.test(text) ? 300 : 26}</p>
      <div className="mx-3 mb-[calc(0.75rem+env(safe-area-inset-bottom))] flex items-center rounded-full border border-[#e9c36a40] bg-[#121118] p-1.5 shadow-[0_8px_24px_#0009]">
        <input value={text} onChange={(e) => { const v = e.target.value; setText(chat?.isAdmin && linkPattern.test(v) ? v.slice(0, 300) : Array.from(v).slice(0, 26).join('')); }} onKeyDown={(e) => { if (e.key === 'Enter') void send(); }} placeholder={ar ? 'اكتب رسالة…' : 'Write a message…'} className="min-w-0 flex-1 bg-transparent px-3.5 py-2 text-base outline-none" />
        <button type="button" disabled={sending || !text.trim()} onClick={() => void send()} aria-label={ar ? 'إرسال' : 'Send'} className="grid h-10 w-10 place-items-center rounded-full bg-gradient-to-br from-[#f6d77a] to-[#a8741f] text-[#1a1204] disabled:opacity-40">
          <ArrowUp className="h-5 w-5" />
        </button>
      </div>
    </div>,
    document.body,
  );
}
