import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../api/client', () => ({ apiClient: api }));

import { useMessagesStore } from './messages.store';
import { resetOrganizationScopedStores } from './session-reset';
import { useTeamStore } from './team.store';

const store = () => useMessagesStore.getState();
const conversation = (id: string) => ({ id, contactName: id, channel: 'EMAIL', avatarColor: '#3B82F6', unreadCount: 1, lastMessageAt: '2026-01-01T00:00:00Z' });
const message = (id: string, conversationId: string, content = id) => ({ id, conversationId, sender: 'USER', content, createdAt: '2026-01-02T00:00:00Z' });
const ok = (data: unknown) => ({ success: true, data });
const base = '/api/organizations/org-1/messages/conversations';

// A request whose answer the test releases when it chooses.
function deferred() {
  let resolve!: (v: unknown) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const switchTo = (id: string) => useTeamStore.setState({ currentOrganizationId: id, ensureOrganization: async () => id } as never);
const contents = (id: string) => store().messages.filter((m) => m.conversationId === id).map((m) => m.content);

beforeEach(async () => {
  vi.resetAllMocks();
  resetOrganizationScopedStores();
  switchTo('org-1');
  api.get.mockResolvedValue(ok([conversation('a'), conversation('b')]));
  api.patch.mockResolvedValue({ success: true });
  await store().fetchConversations();
  api.get.mockResolvedValue(ok([]));
});

describe('drafts and saving', () => {
  it('switching conversations during a save does not erase the other draft', async () => {
    const post = deferred();
    api.post.mockReturnValue(post.promise);
    store().setDraft('a', 'for a');
    const sending = store().sendMessage('a');
    await store().selectConversation('b');
    store().setDraft('b', 'for b');
    post.resolve(ok(message('m1', 'a', 'for a')));
    expect(await sending).toBe('saved');
    expect(store().drafts).toMatchObject({ a: '', b: 'for b' });
    expect(store().activeConversationId).toBe('b');
  });

  it('keeps text edited while the earlier text was being saved', async () => {
    const post = deferred();
    api.post.mockReturnValue(post.promise);
    store().setDraft('a', 'first');
    const sending = store().sendMessage('a');
    store().setDraft('a', 'newer text');
    post.resolve(ok(message('m1', 'a', 'first')));
    await sending;
    expect(store().drafts.a).toBe('newer text');
  });

  it('keeps the text and shows the error on that conversation when saving fails', async () => {
    api.post.mockRejectedValue({ message: 'Offline' });
    store().setDraft('a', '  keep me ');
    expect(await store().sendMessage('a')).toBe('failed');
    expect(store().drafts.a).toBe('  keep me ');
    expect(store().threadErrors.a).toBe('Offline');
    expect(store().threadErrors.b).toBeUndefined();
    expect(store().sending.a).toBe(false);
    expect(contents('a')).toEqual([]);
  });

  it('posts once however often send is pressed', async () => {
    const post = deferred();
    api.post.mockReturnValue(post.promise);
    store().setDraft('a', 'once');
    const first = store().sendMessage('a');
    expect(await store().sendMessage('a')).toBe('busy');
    post.resolve(ok(message('m1', 'a', 'once')));
    await first;
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith(`${base}/a/messages`, { content: 'once' });
    expect(contents('a')).toEqual(['once']);
  });
});

describe('workspace switching and sign-out', () => {
  it('a save that succeeds after a switch is reported stale and changes nothing on screen', async () => {
    const post = deferred();
    api.post.mockReturnValue(post.promise);
    store().setDraft('a', 'sent');
    const sending = store().sendMessage('a');
    switchTo('org-2');
    post.resolve(ok(message('m1', 'a', 'sent')));
    expect(await sending).toBe('stale');
    expect(store().messages).toEqual([]);
    expect(store().conversations).toEqual([]);
    expect(store().drafts.a).toBe(''); // it was stored, so it must not be offered again
  });

  it('a save that fails after a switch shows no error, even after switching back', async () => {
    const post = deferred();
    api.post.mockReturnValue(post.promise);
    store().setDraft('a', 'unsent');
    const sending = store().sendMessage('a');
    switchTo('org-2');
    switchTo('org-1');
    post.reject({ message: 'Old failure' });
    expect(await sending).toBe('failed');
    expect(store().error).toBeNull();
    expect(store().threadErrors).toEqual({});
    expect(store().drafts.a).toBe('unsent');
  });

  it('session reset makes pending requests stale and removes drafts', async () => {
    const list = deferred();
    const post = deferred();
    api.get.mockReturnValue(list.promise);
    api.post.mockReturnValue(post.promise);
    store().setDraft('a', 'private');
    const selecting = store().selectConversation('a');
    const sending = store().sendMessage('a');
    resetOrganizationScopedStores();
    list.resolve(ok([message('m0', 'a')]));
    post.resolve(ok(message('m1', 'a')));
    await Promise.all([selecting, sending]);
    expect(store()).toMatchObject({ messages: [], conversations: [], drafts: {}, sending: {}, activeConversationId: null });
  });
});

describe('selection', () => {
  it('B stays selected and error-free when A answers last', async () => {
    const a = deferred();
    const b = deferred();
    api.get.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const first = store().selectConversation('a');
    const second = store().selectConversation('b');
    b.resolve(ok([message('mb', 'b')]));
    await second;
    a.reject({ message: 'A failed late' });
    await first;
    expect(store().activeConversationId).toBe('b');
    expect(contents('b')).toEqual(['mb']);
    expect(store().threadErrors.a).toBeUndefined();
    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(api.patch).toHaveBeenCalledWith(`${base}/b/read`);
  });

  it('a thread list that arrives after a save does not drop the saved message', async () => {
    const list = deferred();
    api.get.mockReturnValue(list.promise);
    const selecting = store().selectConversation('a');
    api.post.mockResolvedValue(ok(message('m2', 'a', 'just saved')));
    store().setDraft('a', 'just saved');
    await store().sendMessage('a');
    list.resolve(ok([message('m1', 'a', 'older')]));
    await selecting;
    expect(contents('a')).toEqual(['older', 'just saved']);
  });
});

describe('creating a conversation', () => {
  const input = { contactName: 'New', channel: 'chat' as const };

  it('opens the new conversation through the normal selection', async () => {
    api.post.mockResolvedValue(ok(conversation('n')));
    expect(await store().createConversation(input)).toBe('saved');
    expect(store().activeConversationId).toBe('n');
    expect(api.get).toHaveBeenCalledWith(`${base}/n/messages`);
    await vi.waitFor(() => expect(api.patch).toHaveBeenCalledWith(`${base}/n/read`));
  });

  it('does not pull the person away from a conversation opened meanwhile', async () => {
    const post = deferred();
    api.post.mockReturnValue(post.promise);
    const creating = store().createConversation(input);
    await store().selectConversation('b');
    post.resolve(ok(conversation('n')));
    await creating;
    expect(store().activeConversationId).toBe('b');
  });

  it('is kept when an older inbox list arrives afterwards', async () => {
    const list = deferred();
    api.get.mockReturnValueOnce(list.promise);
    const fetching = store().fetchConversations();
    await vi.waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    api.post.mockResolvedValue(ok(conversation('n')));
    await store().createConversation(input);
    list.resolve(ok([conversation('a')]));
    await fetching;
    expect(store().conversations.map((c) => c.id)).toEqual(['n', 'a']);
  });

  it('after a switch is stale when it succeeds and silent when it fails', async () => {
    for (const settle of ['resolve', 'reject'] as const) {
      const post = deferred();
      api.post.mockReturnValue(post.promise);
      switchTo('org-1');
      await store().fetchConversations();
      const creating = store().createConversation(input);
      switchTo('org-2');
      post[settle](settle === 'resolve' ? ok(conversation('n')) : { message: 'Old failure' });
      expect(await creating).toBe(settle === 'resolve' ? 'stale' : 'failed');
      expect(store()).toMatchObject({ conversations: [], error: null, activeConversationId: null });
    }
  });
});

it('starts empty and shows no sample data when the API fails', async () => {
  resetOrganizationScopedStores();
  switchTo('org-1');
  api.get.mockRejectedValue({ message: 'Network down' });
  await store().fetchConversations();
  expect(store().conversations).toEqual([]);
  expect(store().error).toBe('Network down');
});
