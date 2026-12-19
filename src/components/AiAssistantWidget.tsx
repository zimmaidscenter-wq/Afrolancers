import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bot, Send, X, LifeBuoy, Loader2 } from 'lucide-react';
import { authFetch } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';

export const AiAssistantWidget: React.FC = () => {
  const { userAccount } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>([
    {
      role: 'assistant',
      text: 'Hello! I am the Afro-Lancers Marketplace Assistant. Ask me about finding talent, writing proposals, pricing, payments, or project workspaces.',
    },
  ]);

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || loading) return;

    const nextHistory = [...messages, { role: 'user' as const, text: trimmed }];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const resp = await authFetch('/api/ai/assistant', {
        method: 'POST',
        body: JSON.stringify({
          message: trimmed,
          history: nextHistory,
          context: {
            accountType: userAccount?.accountType || 'visitor',
          },
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setMessages((prev) => [
          ...prev,
          { role: 'assistant', text: json.error || 'AI assistant is currently unavailable. You can still browse all marketplace features or open a support ticket.' },
        ]);
      } else {
        setMessages((prev) => [...prev, { role: 'assistant', text: json.reply }]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: 'Unable to reach AI assistant right now. Please try again or visit Help & Support.' },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed bottom-5 right-5 z-40">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-3 rounded-full bg-[#111111] dark:bg-neutral-900 text-white text-xs sm:text-sm font-semibold shadow-lg hover:bg-[#202020] border border-white/15 transition-transform hover:scale-[1.02]"
        >
          <Bot className="w-4 h-4 text-[var(--brand-accent)]" />
          <span>Ask Marketplace AI</span>
        </button>
      ) : (
        <div className="w-[calc(100vw-2rem)] sm:w-[380px] bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[520px]">
          <div className="bg-[#111111] dark:bg-neutral-950 text-white px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-[var(--brand-accent)]" />
              <span className="text-sm font-semibold">Afro-Lancers Assistant</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  navigate('/support');
                }}
                title="Escalate to human support"
                className="text-xs text-neutral-300 hover:text-white inline-flex items-center gap-1 px-2 py-1 rounded bg-white/10"
              >
                <LifeBuoy className="w-3.5 h-3.5" />
                <span>Human Support</span>
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close assistant"
                className="p-1 text-neutral-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F5F5F5] dark:bg-neutral-950">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`p-3 rounded-xl text-xs leading-relaxed whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'bg-[#111111] dark:bg-neutral-800 text-white ml-8'
                    : 'bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-[#111111] dark:text-neutral-100 mr-6'
                }`}
              >
                {m.text}
              </div>
            ))}
            {loading && (
              <div className="flex items-center gap-2 text-xs text-neutral-500 px-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--brand-accent)]" />
                <span>Thinking...</span>
              </div>
            )}
          </div>

          <form onSubmit={sendMessage} className="p-3 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800 flex gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about jobs, talent, fees..."
              className="flex-1 px-3 py-2 text-xs bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:border-[var(--brand-accent)]"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Send message"
              className="px-3 py-2 bg-[var(--brand-accent)] text-white rounded-lg hover:bg-[var(--brand-accent-hover)] disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
