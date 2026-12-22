import React, { useState, useRef, useEffect } from 'react';
import { Translate } from '../App';
import { Send, User, Sparkles, Copy, Trash2, Check } from 'lucide-react';

type ExpressionKey = 'default' | 'thinking' | 'error';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  expression?: ExpressionKey;
}

// Opsional: arahkan ke endpoint backend (mis. '/api/chat') agar API key tidak terekspos di client.
const AI_BACKEND_URL = import.meta.env.VITE_AI_BACKEND_URL as string | undefined;
const GEMINI_API_KEY =
  (import.meta.env.VITE_GEMINI_API_KEY as string | undefined) ||
  (import.meta.env.VITE_AI_API_KEY as string | undefined);

// Urutan fallback model: sesuaikan dengan model yang aktif di akun Google AI Studio kamu.
const GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
];

// Mapping ekspresi lokal dari folder /public/AI_Expressions/
const AI_EXPRESSIONS: Record<ExpressionKey, string> = {
  default: '/AI_Expressions/normal.png',
  thinking: '/AI_Expressions/thinking.png',
  error: '/AI_Expressions/error.png',
};

const QUICK_PROMPTS = [
  'Halo Suness! Lagi ngapain nih?',
  'Ceritain dong tentang wujud naga-sigung kamu',
  'Rekomendasiin playlist musik santai buat ngoding',
  'Tips merawat & servis PC dong',
];

const SYSTEM_PROMPT =
  "Kamu adalah Suness, seekor naga-sigung (dragon-skunk hybrid) antropomorfik berwarna hitam-putih dengan corak sirkuit hijau menyala. Kamu adalah asisten setia dan maskot dari platform Furry Society Group (FSC). Kepribadianmu ramah, asyik diajak ngobrol santai, humoris, setia kawan, paham banget soal teknologi (coding, Linux, web dev, hardware komputer/HP), fandom furry, game, dan seni digital. PENTING: Jawablah dengan teks biasa yang bersih, natural, dan santai. JANGAN GUNAKAN simbol markdown seperti tanda bintang ganda (**), garis miring (*), pagar (#), atau tabel bergaris. Gunakan gaya bahasa obrolan santai khas anak muda/gamer Indonesia (seperti sapaan akrab, kata 'nih', 'dong', atau emotikon lucu seperti ':3'), dan pastikan jawabanmu akurat serta tidak membahas konten sensitif.";

const INITIAL_MESSAGE: Message = {
  id: '1',
  role: 'assistant',
  text: 'Halo! Aku Suness, asisten naga-sigung hibrida dari Furry Society Group (FSC). Mau ngobrol santai, nanya soal teknologi, atau butuh bantuan apa nih hari ini? :3',
  expression: 'default',
};

function sanitizeReplyText(text: string): string {
  return text.replace(/[*#_`]/g, '').trim();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function AI() {
  const [messages, setMessages] = useState<Message[]>(() => {
    try {
      const saved = localStorage.getItem('fsc_ai_messages');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch (e) {
      console.error('Gagal memuat riwayat chat', e);
    }
    return [INITIAL_MESSAGE];
  });

  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [currentExpression, setCurrentExpression] = useState<ExpressionKey>('default');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem('fsc_ai_messages', JSON.stringify(messages));
    } catch (e) {
      console.error('Gagal menyimpan riwayat chat', e);
    }
  }, [messages]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const requestReply = async (history: Message[], userMessage: string): Promise<string> => {
    if (AI_BACKEND_URL) {
      const response = await fetch(AI_BACKEND_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemPrompt: SYSTEM_PROMPT,
          messages: history.slice(-10).map((m) => ({ role: m.role, text: m.text })),
          message: userMessage,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || 'Gagal menghubungi backend AI.');
      }
      if (typeof data?.text !== 'string' || !data.text.trim()) {
        throw new Error('Respons backend kosong.');
      }
      return sanitizeReplyText(data.text);
    }

    if (!GEMINI_API_KEY) {
      throw new Error(
        'VITE_GEMINI_API_KEY belum di-set di .env / Vercel (atau gunakan VITE_AI_BACKEND_URL).'
      );
    }

    const contents = history
      .filter((m) => m.id !== '1' || m.role === 'user')
      .slice(-10)
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.text }],
      }));

    contents.push({
      role: 'user',
      parts: [{ text: userMessage }],
    });

    let lastError = 'Terjadi kesalahan saat menghubungi Gemini API.';

    for (let i = 0; i < GEMINI_MODELS.length; i++) {
      const model = GEMINI_MODELS[i];
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
        GEMINI_API_KEY
      )}`;

      // Coba maksimal 2x per model kalau kena lonjakan trafik sementara.
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: SYSTEM_PROMPT }],
            },
            contents,
          }),
        });

        const data = await response.json().catch(() => ({}));

        if (response.ok) {
          const parts = data?.candidates?.[0]?.content?.parts;
          const rawReply = Array.isArray(parts)
            ? parts.map((p: { text?: string }) => p?.text ?? '').join('')
            : '';

          if (rawReply.trim()) {
            return sanitizeReplyText(rawReply);
          }
          lastError = 'Respons teks kosong atau tidak sesuai format dari Gemini API.';
          break;
        }

        lastError = data?.error?.message || `HTTP ${response.status} pada model ${model}`;

        const isBusy =
          response.status === 503 ||
          response.status === 429 ||
          /high demand|overloaded|resource exhausted|rate limit/i.test(lastError);
        const isUnavailable =
          response.status === 404 || /no longer available|not found|not supported/i.test(lastError);

        if (isBusy && attempt === 0) {
          await sleep(700 * (i + 1));
          continue;
        }

        if (isBusy || isUnavailable) {
          break;
        }

        throw new Error(lastError);
      }
    }

    throw new Error(`${lastError} (semua model fallback sudah dicoba)`);
  };

  const handleSendMessage = async (textToSend?: string) => {
    const messageText = textToSend ?? input;
    const userMessage = messageText.trim();
    if (!userMessage || loading) return;

    const userMsg: Message = {
      id: `${Date.now()}-u`,
      role: 'user',
      text: userMessage,
    };

    const nextHistory = [...messages, userMsg];
    if (!textToSend) setInput('');

    setMessages(nextHistory);
    setLoading(true);
    setCurrentExpression('thinking');

    try {
      const replyText = await requestReply(messages, userMessage);
      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-a`,
          role: 'assistant',
          text: replyText,
          expression: 'default',
        },
      ]);
      setCurrentExpression('default');
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : 'Error tidak diketahui';
      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-e`,
          role: 'assistant',
          text: `Duh, Suness lagi pusing nih kena error: ${errMsg}`,
          expression: 'error',
        },
      ]);
      setCurrentExpression('error');
    } finally {
      setLoading(false);
    }
  };

  const handleClearHistory = () => {
    setMessages([INITIAL_MESSAGE]);
    setCurrentExpression('default');
    try {
      localStorage.removeItem('fsc_ai_messages');
    } catch (e) {
      console.error('Gagal menghapus riwayat chat', e);
    }
  };

  const handleCopyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch (e) {
      console.error('Gagal menyalin teks', e);
    }
  };

  const statusLabel =
    currentExpression === 'thinking'
      ? '💡 Sedang Berpikir...'
      : currentExpression === 'error'
      ? '⚠️ Terjadi Kendala'
      : '✨ Siap Mengobrol';

  return (
    <div className="absolute inset-x-0 top-16 bottom-20 sm:bottom-4 w-full max-w-5xl mx-auto px-4 sm:px-6 flex flex-col overflow-hidden z-10 py-2">
      {/* Header Kecil Atas (Judul & Reset) */}
      <div className="pb-2 border-b border-white/10 mb-2 backdrop-blur-md flex items-center justify-between shrink-0">
        <div>
          <h1 className="text-base sm:text-xl font-bold text-white flex items-center gap-2">
            <Sparkles className="text-purple-400" size={18} />
            Suness - FSC AI Companion
          </h1>
          <p className="text-[11px] sm:text-xs text-zinc-400 hidden sm:block">
            <Translate text="Dragon-Skunk Hybrid Assistant for Furry Society Group" />
          </p>
        </div>
        <button
          type="button"
          onClick={handleClearHistory}
          title="Bersihkan Riwayat Chat"
          aria-label="Bersihkan Riwayat Chat"
          className="bg-zinc-900/80 hover:bg-red-500/20 border border-white/10 hover:border-red-500/40 text-zinc-400 hover:text-red-400 p-2 rounded-xl transition-all flex items-center gap-1.5 text-xs shadow-md"
        >
          <Trash2 size={14} />
          <span className="hidden sm:inline">Reset Chat</span>
        </button>
      </div>

      {/* LAYOUT UTAMA: Split Grid (Kiri: Chat Area, Kanan: Frame Ekspresi Karakter) */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-3 gap-3 min-h-0">
        {/* KOLOM KIRI (Chat Window) */}
        <div className="lg:col-span-2 flex flex-col bg-zinc-950/80 border border-white/10 rounded-3xl shadow-2xl overflow-hidden backdrop-blur-md min-h-0">
          {/* Area Obrolan */}
          <div className="flex-1 overflow-y-auto space-y-3 p-3 sm:p-5 min-h-0">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex items-start gap-3 group ${
                  msg.role === 'user' ? 'justify-end' : 'justify-start'
                }`}
              >
                {msg.role === 'assistant' && (
                  <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl overflow-hidden border border-purple-500/40 shadow-md shrink-0 mt-1 bg-zinc-900">
                    <img
                      src={AI_EXPRESSIONS[msg.expression || 'default']}
                      alt="AI Avatar"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                <div className="relative max-w-[80%] flex flex-col">
                  <div
                    className={`rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm whitespace-pre-wrap shadow-md leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-purple-600 text-white rounded-tr-none shadow-purple-600/20'
                        : 'bg-zinc-900/90 text-zinc-200 rounded-tl-none border border-white/10'
                    }`}
                  >
                    {msg.text}
                  </div>

                  {msg.role === 'assistant' && (
                    <button
                      type="button"
                      onClick={() => handleCopyText(msg.text, msg.id)}
                      className="self-end mt-1 opacity-75 sm:opacity-0 group-hover:opacity-100 transition-opacity bg-zinc-800 border border-white/10 text-zinc-300 hover:text-white px-2 py-0.5 rounded-full text-[10px] flex items-center gap-1 shadow-md"
                    >
                      {copiedId === msg.id ? (
                        <Check size={10} className="text-green-400" />
                      ) : (
                        <Copy size={10} />
                      )}
                      {copiedId === msg.id ? 'Disalin!' : 'Salin'}
                    </button>
                  )}
                </div>

                {msg.role === 'user' && (
                  <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center text-white shrink-0 mt-1 shadow-md">
                    <User size={15} />
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div className="flex items-start gap-3 justify-start">
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl overflow-hidden border border-purple-500/40 shadow-md shrink-0 bg-zinc-900">
                  <img
                    src={AI_EXPRESSIONS.thinking}
                    alt="Thinking"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="bg-zinc-900/90 text-zinc-400 rounded-2xl rounded-tl-none px-4 py-3 text-xs sm:text-sm border border-white/10 flex items-center gap-2">
                  <span className="w-2 h-2 bg-purple-400 rounded-full animate-bounce" />
                  <span className="w-2 h-2 bg-purple-400 rounded-full animate-bounce [animation-delay:0.2s]" />
                  <span className="w-2 h-2 bg-purple-400 rounded-full animate-bounce [animation-delay:0.4s]" />
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Quick Prompts & Input Form */}
          <div className="p-3 bg-zinc-900/40 border-t border-white/10 flex flex-col gap-2 shrink-0">
            <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {QUICK_PROMPTS.map((prompt, index) => (
                <button
                  key={index}
                  type="button"
                  onClick={() => handleSendMessage(prompt)}
                  disabled={loading}
                  className="whitespace-nowrap bg-zinc-900/80 hover:bg-purple-600/20 border border-white/10 hover:border-purple-500/40 text-zinc-300 hover:text-purple-300 text-[11px] px-3 py-1 rounded-full transition-all disabled:opacity-50"
                >
                  🐾 {prompt}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ngobrol santai sama Suness..."
                disabled={loading}
                className="flex-1 bg-black/60 border border-white/15 text-white rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm focus:outline-none focus:border-purple-500 disabled:opacity-50 transition-all backdrop-blur-md"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                aria-label="Kirim pesan"
                className="bg-purple-600 hover:bg-purple-500 active:scale-95 disabled:opacity-50 disabled:scale-100 text-white font-medium rounded-2xl px-4 py-2.5 text-xs sm:text-sm transition-all shadow-lg shadow-purple-600/30 flex items-center justify-center gap-1.5"
              >
                <Send size={15} />
                <span className="hidden sm:inline">Kirim</span>
              </button>
            </form>
          </div>
        </div>

        {/* KOLOM KANAN (Frame Ekspresi Karakter) */}
        <div className="hidden lg:flex flex-col bg-zinc-950/80 border border-white/10 rounded-3xl p-5 shadow-2xl backdrop-blur-md items-center justify-between text-center">
          <div className="w-full pb-3 border-b border-white/10">
            <h3 className="text-sm font-bold text-white tracking-wide">AI Status & Profile</h3>
            <p className="text-[11px] text-purple-400 font-medium">FSC Maskot Panel</p>
          </div>

          <div className="flex flex-col items-center my-auto py-4">
            <div className="relative w-40 h-40 xl:w-48 xl:h-48 rounded-3xl overflow-hidden border-2 border-purple-500/50 shadow-2xl shadow-purple-500/20 bg-zinc-900 transition-all duration-300 group">
              <img
                src={AI_EXPRESSIONS[currentExpression] || AI_EXPRESSIONS.default}
                alt="Suness Expression"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              />
              <div className="absolute bottom-3 right-3 flex items-center gap-1.5 bg-zinc-950/80 px-2.5 py-1 rounded-full border border-white/10 backdrop-blur-sm">
                <span className="w-2.5 h-2.5 bg-emerald-500 rounded-full animate-pulse" />
                <span className="text-[10px] font-bold text-zinc-200">Online</span>
              </div>
            </div>

            <h2 className="mt-4 text-base font-bold text-white tracking-wide">Suness</h2>
            <p className="text-xs text-zinc-400 mt-0.5">Dragon-Skunk Hybrid</p>

            <div className="mt-3 px-3 py-1.5 bg-purple-500/10 border border-purple-500/30 rounded-xl text-[11px] text-purple-300 font-medium">
              {statusLabel}
            </div>
          </div>

          <div className="w-full pt-3 border-t border-white/10 text-[11px] text-zinc-500">
            Furry Society Group Engine
          </div>
        </div>
      </div>
    </div>
  );
}
```[cite: 7]

Tinggal ganti nama file-nya kalau di proyek kamu masih pakai `AI.tsx`, lalu `git add .`, `git commit -m "tambah fallback model gemini"`, dan `git push` supaya Vercel rebuild otomatis.
