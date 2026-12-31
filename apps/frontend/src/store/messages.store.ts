import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { apiClient } from '../api/client';
import { useTeamStore } from './team.store';
import type { Conversation, Message, MessageChannel } from '../types/messages.types';

// The API client rejects with a plain { message, code, status } object rather than an Error.
const errorMessage = (err: unknown, fallback: string): string => {
  const message = (err as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message ? message : fallback;
};

const toConversation = (c: any): Conversation => ({
  id: c.id,
  contactName: c.contactName,
  contactEmail: c.contactEmail ?? undefined,
  channel: c.channel.toLowerCase() as MessageChannel,
  avatarColor: c.avatarColor,
  unreadCount: c.unreadCount,
  lastMessageAt: new Date(c.lastMessageAt),
});

const toMessage = (m: any): Message => ({
  id: m.id,
  conversationId: m.conversationId,
  sender: m.sender.toLowerCase() as Message['sender'],
  content: m.content,
  createdAt: new Date(m.createdAt),
});

export interface NewConversation {
  contactName: string;
  contactEmail?: string;
  channel: MessageChannel;
}

/**
 * saved  - stored on the server, and its workspace is still the one on screen
 * stale  - stored on the server, but the person has since moved elsewhere; nothing on screen changed
 * failed - not stored; whatever was typed must be kept
 * busy   - the same save is already running, so nothing was sent
 */
export type SaveResult = 'saved' | 'stale' | 'failed' | 'busy';

// Factory, so that reset() never hands out an object that was used before.
const initialData = () => ({
  conversations: [] as Conversation[],
  messages: [] as Message[],
  activeConversationId: null as string | null,
  channelFilter: 'all' as MessageChannel | 'all',
  searchQuery: '',
  isLoading: false,
  error: null as string | null,
  threadErrors: {} as Record<string, string | undefined>,
  sending: {} as Record<string, boolean | undefined>,
  isCreating: false,
  loadedOrganizationId: null as string | null,
});

type MessagesState = ReturnType<typeof initialData> & {
  // Unsent text by conversation id. Ids are unique, so a draft can only reappear in its own conversation.
  drafts: Record<string, string | undefined>;
  reset: () => void;
  fetchConversations: () => Promise<void>;
  setChannelFilter: (c: MessageChannel | 'all') => void;
  setSearchQuery: (q: string) => void;
  setDraft: (conversationId: string, text: string) => void;
  selectConversation: (id: string | null) => Promise<void>;
  createConversation: (input: NewConversation) => Promise<SaveResult>;
  // Sends the draft of that conversation.
  sendMessage: (conversationId: string) => Promise<SaveResult>;
};

// `epoch` changes whenever the workspace or the signed-in person does: answers from before are stale.
let epoch = 0;
let fetchGeneration = 0;
let selectionGeneration = 0;
let createdDuringFetch: Conversation[] = [];

const byTime = (a: Message, b: Message) => a.createdAt.getTime() - b.createdAt.getTime();

export const useMessagesStore = create<MessagesState>()(
  devtools(
    (set, get) => {
      // The workspace the conversations on screen came from. Never resolved afresh for an existing
      // conversation, so it cannot be sent to a workspace it does not belong to.
      const scope = () => {
        const organizationId = get().loadedOrganizationId;
        if (!organizationId || useTeamStore.getState().currentOrganizationId !== organizationId) return null;
        const startedIn = epoch;
        return {
          path: (rest = '') => `/api/organizations/${organizationId}/messages/conversations${rest}`,
          isCurrent: () => startedIn === epoch,
        };
      };
      let recovering = false;

      return {
        ...initialData(),
        drafts: {},

        reset: () => {
          epoch += 1;
          createdDuringFetch = [];
          set({ ...initialData(), drafts: {} });
        },

        fetchConversations: async () => {
          const myFetch = ++fetchGeneration;
          createdDuringFetch = [];
          let requested: string | null = null;
          set({ isLoading: true, error: null });
          try {
            const organizationId = await useTeamStore.getState().ensureOrganization();
            if (myFetch !== fetchGeneration) return;
            if (!organizationId) throw new Error('No workspace is available');
            requested = organizationId;
            if (organizationId !== get().loadedOrganizationId) {
              set({ conversations: [], messages: [], activeConversationId: null, threadErrors: {}, loadedOrganizationId: organizationId });
            }
            const startedIn = epoch;
            const res = await apiClient.get<any[]>(`/api/organizations/${organizationId}/messages/conversations`);
            if (!res.success || !res.data) throw new Error(res.error || 'Failed to load conversations');
            if (myFetch !== fetchGeneration || startedIn !== epoch) return;
            const listed = res.data.map(toConversation);
            // A conversation created while this list was on its way may be missing from it.
            const missing = createdDuringFetch.filter((c) => !listed.some((l) => l.id === c.id));
            set({ conversations: [...missing, ...listed], isLoading: false });
            // Coming back to the page: reload the open thread, which may have new messages.
            const active = get().activeConversationId;
            if (active) await get().selectConversation(active);
          } catch (err) {
            if (myFetch !== fetchGeneration) return;
            if (requested && useTeamStore.getState().currentOrganizationId !== requested) return;
            // 404: removed from the selected workspace. Reload the workspaces and try again, once.
            if ((err as { status?: number })?.status === 404 && requested && !recovering) {
              recovering = true;
              try {
                await useTeamStore.getState().refreshOrganizations();
                if (useTeamStore.getState().currentOrganizationId !== requested) {
                  recovering = false;
                  await get().fetchConversations();
                  return;
                }
              } finally {
                recovering = false;
              }
            }
            set({ isLoading: false, error: errorMessage(err, 'Failed to load conversations') });
          }
        },

        setChannelFilter: (channelFilter) => set({ channelFilter }),
        setSearchQuery: (searchQuery) => set({ searchQuery }),
        setDraft: (conversationId, text) => set((s) => ({ drafts: { ...s.drafts, [conversationId]: text } })),

        selectConversation: async (conversationId) => {
          const mine = ++selectionGeneration;
          set((s) => ({
            activeConversationId: conversationId,
            threadErrors: conversationId ? { ...s.threadErrors, [conversationId]: undefined } : s.threadErrors,
          }));
          const request = scope();
          if (!conversationId || !request) return;
          const isLatest = () => request.isCurrent() && mine === selectionGeneration;
          try {
            const res = await apiClient.get<any[]>(request.path(`/${conversationId}/messages`));
            if (!res.success || !res.data) throw new Error(res.error || 'Failed to load messages');
            if (!isLatest()) return;
            const fetched = res.data.map(toMessage);
            set((s) => {
              // Keep a message saved while this list was on its way.
              const newer = s.messages.filter((m) => m.conversationId === conversationId && !fetched.some((f) => f.id === m.id));
              const others = s.messages.filter((m) => m.conversationId !== conversationId);
              return { messages: [...others, ...fetched, ...newer].sort(byTime) };
            });
            await apiClient.patch(request.path(`/${conversationId}/read`));
            // Only touches this conversation's own counter, so a later selection does not matter.
            if (!request.isCurrent()) return;
            set((s) => ({ conversations: s.conversations.map((c) => (c.id === conversationId ? { ...c, unreadCount: 0 } : c)) }));
          } catch (err) {
            if (!isLatest()) return;
            set((s) => ({ threadErrors: { ...s.threadErrors, [conversationId]: errorMessage(err, 'Failed to load messages') } }));
          }
        },

        createConversation: async (input) => {
          if (get().isCreating) return 'busy';
          const request = scope();
          if (!request) {
            set({ error: 'The workspace is still loading or has changed. Try again.' });
            return 'failed';
          }
          const selectionAtStart = selectionGeneration;
          set({ isCreating: true, error: null });
          try {
            const res = await apiClient.post<any>(request.path(), {
              contactName: input.contactName,
              contactEmail: input.contactEmail || undefined,
              channel: input.channel.toUpperCase(),
            });
            if (!res.success || !res.data) throw new Error(res.error || 'Failed to create the conversation');
            if (!request.isCurrent()) return 'stale';
            const created = toConversation(res.data);
            createdDuringFetch.push(created);
            set((s) => ({ isCreating: false, conversations: [created, ...s.conversations.filter((c) => c.id !== created.id)] }));
            // Open it, unless the person has opened something else in the meantime.
            if (selectionAtStart === selectionGeneration) void get().selectConversation(created.id);
            return 'saved';
          } catch (err) {
            if (request.isCurrent()) set({ isCreating: false, error: errorMessage(err, 'Failed to create the conversation') });
            return 'failed';
          }
        },

        sendMessage: async (conversationId) => {
          const submitted = get().drafts[conversationId] ?? '';
          const content = submitted.trim();
          if (get().sending[conversationId]) return 'busy';
          const request = scope();
          if (!content || !request) return 'failed';
          set((s) => ({
            sending: { ...s.sending, [conversationId]: true },
            threadErrors: { ...s.threadErrors, [conversationId]: undefined },
          }));
          // The draft is cleared only if it still is what was sent.
          const clearSubmitted = () =>
            set((s) => (s.drafts[conversationId] === submitted ? { drafts: { ...s.drafts, [conversationId]: '' } } : s));
          try {
            const res = await apiClient.post<any>(request.path(`/${conversationId}/messages`), { content });
            if (!res.success || !res.data) throw new Error(res.error || 'Failed to save the message');
            clearSubmitted(); // it is stored, wherever the person is now
            if (!request.isCurrent()) return 'stale';
            const saved = toMessage(res.data);
            set((s) => ({
              sending: { ...s.sending, [conversationId]: false },
              messages: [...s.messages.filter((m) => m.id !== saved.id), saved].sort(byTime),
              conversations: s.conversations.map((c) => (c.id === conversationId ? { ...c, lastMessageAt: saved.createdAt } : c)),
            }));
            return 'saved';
          } catch (err) {
            if (request.isCurrent()) {
              set((s) => ({
                sending: { ...s.sending, [conversationId]: false },
                threadErrors: { ...s.threadErrors, [conversationId]: errorMessage(err, 'Failed to save the message') },
              }));
            }
            return 'failed';
          }
        },
      };
    },
    { name: 'messages-store' },
  ),
);

// Switching workspace empties the screen at once and makes every request in flight stale.
// Drafts stay: each is tied to one conversation, and reset() removes them when the person changes.
useTeamStore.subscribe((state, previous) => {
  const before = previous.currentOrganizationId;
  if (before && state.currentOrganizationId !== before) {
    epoch += 1;
    createdDuringFetch = [];
    const { drafts, channelFilter } = useMessagesStore.getState();
    useMessagesStore.setState({ ...initialData(), drafts, channelFilter });
  }
});
