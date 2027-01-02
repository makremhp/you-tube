import { useState } from 'react';
import { History, MessageCircle, PenLine, Store } from 'lucide-react';
import { ChatPage } from '@/pages/ChatPage';

type Target = 'publish' | 'store' | 'withdraw-history';

export function MorePage({ language, onNavigate }: { language: string; onNavigate: (screen: Target) => void }) {
  const [chat, setChat] = useState(false);
  const ar = language === 'ar';
  const items = [
    { icon: PenLine, title: ar ? 'النشر' : 'Publishing', onClick: () => onNavigate('publish') },
    { icon: Store, title: ar ? 'المتجر' : 'Store', onClick: () => onNavigate('store') },
    { icon: History, title: ar ? 'سجل السحب' : 'Withdrawals', onClick: () => onNavigate('withdraw-history') },
    { icon: MessageCircle, title: ar ? 'الدردشة' : 'Chat', onClick: () => setChat(true) },
  ];
  return (
    <div className="paper-more" dir={ar ? 'rtl' : 'ltr'}>
      {items.map(({ icon: Icon, title, onClick }) => (
        <button key={title} type="button" onClick={onClick}>
          <i><Icon aria-hidden="true" className="h-7 w-7" /></i>
          <b>{title}</b>
        </button>
      ))}
      {chat && <ChatPage onClose={() => setChat(false)} />}
    </div>
  );
}
