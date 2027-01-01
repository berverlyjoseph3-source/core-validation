import React, { useMemo, useRef, useState, useEffect } from 'react';
import { Search, Send, Sparkles, MessageCircle, Mail, MessageSquare, ArrowLeft, Plus } from 'lucide-react';
import { formatDistanceToNow, format } from 'date-fns';
import { useMessagesStore } from '../../store/messages.store';
import type { MessageChannel } from '../../types/messages.types';

const CHANNEL_ICON: Record<MessageChannel, React.ReactNode> = {
  whatsapp: <MessageCircle className="h-3.5 w-3.5" />,
  email: <Mail className="h-3.5 w-3.5" />,
  chat: <MessageSquare className="h-3.5 w-3.5" />,
};

const CHANNEL_LABEL: Record<MessageChannel, string> = {
  whatsapp: 'WhatsApp',
  email: 'Email',
  chat: 'Live Chat',
};

const CHANNEL_COLOR: Record<MessageChannel, string> = {
  whatsapp: 'text-emerald-400 bg-emerald-500/10',
  email: 'text-blue-400 bg-blue-500/10',
  chat: 'text-purple-400 bg-purple-500/10',
};

function Avatar({ name, color }: { name: string; color: string }) {
  const initials = name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div
      className="h-10 w-10 shrink-0 rounded-full flex items-center justify-center text-xs font-semibold text-white"
      style={{ backgroundColor: color }}
    >
      {initials}
    </div>
  );
}

export const Messages: React.FC = () => {
  const {
    conversations,
    channelFilter,
    searchQuery,
    activeConversationId,
    isLoading,
    error,
    fetchConversations,
    setChannelFilter,
    setSearchQuery,
    selectConversation,
    sendMessage,
    createConversation,
    messages,
    drafts,
    setDraft,
    sending,
    threadErrors,
    isCreating,
  } = useMessagesStore();

  useEffect(() => {
    fetchConversations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [showNew, setShowNew] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newChannel, setNewChannel] = useState<MessageChannel>('email');
  const threadEndRef = useRef<HTMLDivElement>(null);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return conversations
      .filter((c) => channelFilter === 'all' || c.channel === channelFilter)
      .filter((c) => !q || c.contactName.toLowerCase().includes(q))
      .sort((a, b) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime());
  }, [conversations, channelFilter, searchQuery]);

  const draft = (activeConversationId && drafts[activeConversationId]) || '';
  const isSaving = Boolean(activeConversationId && sending[activeConversationId]);
  const threadError = activeConversationId ? threadErrors[activeConversationId] : undefined;

  const activeConversation = conversations.find((c) => c.id === activeConversationId) || null;
  const thread = messages
    .filter((m) => m.conversationId === activeConversationId)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const unreadTotal = conversations.reduce((sum, c) => sum + c.unreadCount, 0);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [thread.length, activeConversationId]);

  const handleSend = () => {
    if (activeConversationId) void sendMessage(activeConversationId);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const result = await createConversation({ contactName: newName.trim(), contactEmail: newEmail.trim(), channel: newChannel });
    // The form is kept unless the server stored the conversation.
    if (result === 'saved' || result === 'stale') {
      setShowNew(false);
      setNewName('');
      setNewEmail('');
    }
  };

  return (
    <div className="space-y-6 h-full flex flex-col">
      <div>
        <h1 className="text-2xl font-bold text-white">Messages</h1>
        <p className="text-secondary-400 text-sm mt-1">
          {unreadTotal > 0 ? `${unreadTotal} unread across WhatsApp, Email, and Live Chat.` : 'All caught up.'}
        </p>
      </div>

      <p className="text-xs text-secondary-500">
        Messages are saved to this workspace only. Nothing is delivered to the contact yet: no email or WhatsApp channel is connected.
      </p>

      {error && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-300">
          {error}
        </div>
      )}

      <button
        onClick={() => setShowNew((v) => !v)}
        className="self-start inline-flex items-center gap-1.5 rounded-xl bg-brand-gradient px-3.5 py-2 text-sm font-medium text-white"
      >
        <Plus className="h-4 w-4" /> New conversation
      </button>

      {showNew && (
        <form onSubmit={handleCreate} className="flex flex-wrap gap-2">
          <input disabled={isCreating} aria-label="Contact name" required maxLength={255} placeholder="Contact name" value={newName} onChange={(e) => setNewName(e.target.value)} className="rounded-lg border border-surface-border bg-surface-raised px-3 py-2 text-sm text-white placeholder:text-secondary-500" />
          <input disabled={isCreating} aria-label="Contact email" type="email" placeholder="Email (optional)" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} className="rounded-lg border border-surface-border bg-surface-raised px-3 py-2 text-sm text-white placeholder:text-secondary-500" />
          <select disabled={isCreating} aria-label="Channel" value={newChannel} onChange={(e) => setNewChannel(e.target.value as MessageChannel)} className="rounded-lg border border-surface-border bg-surface-raised px-3 py-2 text-sm text-white placeholder:text-secondary-500">
            {(Object.keys(CHANNEL_LABEL) as MessageChannel[]).map((c) => (
              <option key={c} value={c}>{CHANNEL_LABEL[c]}</option>
            ))}
          </select>
          <button type="submit" disabled={isCreating} className="rounded-lg bg-primary-500 px-4 py-2 text-sm font-medium text-white">Create</button>
        </form>
      )}

      <div className="flex-1 min-h-[600px] rounded-2xl border border-surface-border bg-surface-card overflow-hidden flex">
        {/* Conversation list */}
        <div className={`w-full md:w-80 shrink-0 border-r border-surface-border flex flex-col ${activeConversation ? 'hidden md:flex' : 'flex'}`}>
          <div className="p-3 border-b border-surface-border space-y-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-secondary-500" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search conversations…"
                className="w-full rounded-lg border border-surface-border bg-surface-raised pl-9 pr-3 py-2 text-sm text-white placeholder:text-secondary-500 focus:outline-none focus:ring-1 focus:ring-primary-500"
              />
            </div>
            <div className="flex gap-1">
              {(['all', 'whatsapp', 'email', 'chat'] as const).map((c) => (
                <button
                  key={c}
                  onClick={() => setChannelFilter(c)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium capitalize transition-colors ${
                    channelFilter === c ? 'bg-primary-500/15 text-primary-400' : 'text-secondary-500 hover:text-secondary-300'
                  }`}
                >
                  {c === 'all' ? 'All' : CHANNEL_LABEL[c]}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto">
            {filteredConversations.map((conv) => (
              <button
                key={conv.id}
                onClick={() => selectConversation(conv.id)}
                className={`w-full flex items-start gap-3 p-3 border-b border-surface-border/60 text-left hover:bg-surface-raised/50 transition-colors ${
                  activeConversationId === conv.id ? 'bg-surface-raised/70' : ''
                }`}
              >
                <Avatar name={conv.contactName} color={conv.avatarColor} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-white truncate">{conv.contactName}</p>
                    <span className="text-xs text-secondary-500 shrink-0">{formatDistanceToNow(conv.lastMessageAt)}</span>
                  </div>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium ${CHANNEL_COLOR[conv.channel]}`}>
                      {CHANNEL_ICON[conv.channel]} {CHANNEL_LABEL[conv.channel]}
                    </span>
                    {conv.unreadCount > 0 && (
                      <span className="ml-auto inline-flex items-center justify-center h-4 w-4 rounded-full bg-primary-500 text-[10px] font-bold text-white">
                        {conv.unreadCount}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            ))}
            {filteredConversations.length === 0 && (
              <p className="text-center text-sm text-secondary-500 py-10">{isLoading ? 'Loading…' : conversations.length === 0 ? 'No conversations yet.' : 'No conversations match.'}</p>
            )}
          </div>
        </div>

        {/* Thread */}
        <div className={`flex-1 flex flex-col ${activeConversation ? 'flex' : 'hidden md:flex'}`}>
          {!activeConversation ? (
            <div className="flex-1 flex items-center justify-center text-secondary-500 text-sm">
              Select a conversation to view messages.
            </div>
          ) : (
            <>
              <div className="p-4 border-b border-surface-border flex items-center gap-3">
                <button aria-label="Back" onClick={() => selectConversation(null)} className="md:hidden p-1 text-secondary-400">
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <Avatar name={activeConversation.contactName} color={activeConversation.avatarColor} />
                <div>
                  <p className="text-sm font-semibold text-white">{activeConversation.contactName}</p>
                  <p className="text-xs text-secondary-500">{activeConversation.contactEmail}</p>
                </div>
                <span className={`ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium ${CHANNEL_COLOR[activeConversation.channel]}`}>
                  {CHANNEL_ICON[activeConversation.channel]} {CHANNEL_LABEL[activeConversation.channel]}
                </span>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {thread.map((msg) => {
                  if (msg.sender === 'ai_suggestion') {
                    return (
                      <div key={msg.id} className="flex justify-center">
                        <button
                          onClick={() => setDraft(msg.conversationId, msg.content.replace(/^Suggested reply:\s*/, ''))}
                          className="max-w-md text-left rounded-xl border border-primary-500/30 bg-primary-500/10 px-3 py-2 text-xs text-primary-300 hover:bg-primary-500/15 transition-colors"
                        >
                          <span className="inline-flex items-center gap-1 font-semibold mb-1">
                            <Sparkles className="h-3 w-3" /> AI Suggestion
                          </span>
                          <p>{msg.content}</p>
                        </button>
                      </div>
                    );
                  }
                  const isUser = msg.sender === 'user';
                  return (
                    <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[75%] rounded-2xl px-3.5 py-2 text-sm ${
                          isUser ? 'bg-brand-gradient text-white' : 'bg-surface-raised text-secondary-100'
                        }`}
                      >
                        <p>{msg.content}</p>
                        <div className={`flex items-center gap-1 mt-1 text-[10px] ${isUser ? 'text-white/70 justify-end' : 'text-secondary-500'}`}>
                          {format(msg.createdAt, 'h:mm a')}
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div ref={threadEndRef} />
              </div>

              {threadError && (
                <p role="alert" className="px-4 py-2 text-sm text-red-300">
                  {threadError}
                </p>
              )}

              <div className="p-3 border-t border-surface-border flex items-center gap-2">
                <input
                  value={draft}
                  onChange={(e) => setDraft(activeConversation.id, e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                  placeholder="Type a message…"
                  className="flex-1 rounded-xl border border-surface-border bg-surface-raised px-3.5 py-2.5 text-sm text-white placeholder:text-secondary-500 focus:outline-none focus:ring-1 focus:ring-primary-500"
                />
                <button
                  onClick={handleSend}
                  disabled={!draft.trim() || isSaving}
                  aria-label="Save message"
                  className="p-2.5 rounded-xl bg-brand-gradient text-white disabled:opacity-40 hover:opacity-90 transition-opacity"
                >
                  <Send className="h-4 w-4" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default Messages;
