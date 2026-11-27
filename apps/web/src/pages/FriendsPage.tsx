import { useEffect, useState } from 'react';
import type { FriendRequestsResult, FriendSearchResult, FriendView } from '@garden/shared';
import { apiFriends, playEffects, ApiError } from '../api';
import { useStore } from '../store';
import { Button, Card, EmptyState, Spinner } from '../components/ui';

export function FriendsPage() {
  const toast = useStore((s) => s.toast);
  const setView = useStore((s) => s.setView);

  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<FriendSearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [friends, setFriends] = useState<FriendView[] | null>(null);
  const [requests, setRequests] = useState<FriendRequestsResult | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const [f, r] = await Promise.all([apiFriends.list(), apiFriends.requests()]);
      playEffects([...f.effects, ...r.effects]);
      setFriends(f.data);
      setRequests(r.data);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '加载失败', 'error');
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const doSearch = async () => {
    const q = query.trim();
    if (!q) {
      toast('请输入玩家 ID', 'error');
      return;
    }
    setSearching(true);
    try {
      const { data, effects } = await apiFriends.search(q);
      playEffects(effects);
      setSearch(data);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '搜索失败', 'error');
    } finally {
      setSearching(false);
    }
  };

  const act = async (fn: () => Promise<{ effects?: unknown }>, successText?: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fn();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      playEffects((res as any).effects ?? []);
      if (successText) toast(successText, 'success');
      await load();
      setSearch(null);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '操作失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* 搜索 */}
      <Card className="p-4">
        <h3 className="font-semibold text-gray-800 mb-3">🔍 添加好友</h3>
        <div className="flex gap-2">
          <input
            className="flex-1 border border-garden-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-garden-300"
            placeholder="输入对方的 8 位玩家 ID"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void doSearch()}
          />
          <Button disabled={searching} onClick={() => void doSearch()}>
            {searching ? '搜索中…' : '搜索'}
          </Button>
        </div>
        {search && (
          <div className="mt-3 p-3 rounded-lg bg-garden-50 flex items-center justify-between">
            <div>
              <div className="font-medium text-gray-800">{search.user?.nickname ?? '未找到'}</div>
              <div className="text-xs text-gray-500">ID: {search.user?.id ?? query}</div>
            </div>
            {search.relation === 'self' && <span className="text-sm text-gray-500">这是你自己</span>}
            {search.relation === 'friend' && (
              <Button
                variant="secondary"
                onClick={() => setView({ name: 'friend', userId: search.user!.id })}
              >
                拜访花园
              </Button>
            )}
            {search.relation === 'pending_out' && <span className="text-sm text-gray-500">已发送申请</span>}
            {search.relation === 'pending_in' && <span className="text-sm text-amber-600">对方已向你申请</span>}
            {search.relation === 'none' && search.user && (
              <Button disabled={busy} onClick={() => void act(() => apiFriends.request(search.user!.id), '好友申请已发送')}>
                发送好友申请
              </Button>
            )}
          </div>
        )}
      </Card>

      {/* 申请 */}
      <Card className="p-4">
        <h3 className="font-semibold text-gray-800 mb-3">📩 好友申请</h3>
        {requests == null ? (
          <Spinner />
        ) : requests.incoming.length === 0 && requests.outgoing.length === 0 ? (
          <EmptyState text="暂无申请" />
        ) : (
          <div className="space-y-2">
            {requests.incoming.map((r) => (
              <div key={r.id} className="flex items-center justify-between p-2 rounded-lg bg-garden-50">
                <div>
                  <span className="font-medium text-gray-800">{r.from_nickname}</span>
                  <span className="text-xs text-gray-500 ml-2">ID: {r.from_id}</span>
                </div>
                <div className="flex gap-2">
                  <Button disabled={busy} onClick={() => void act(() => apiFriends.respond(r.id, 'accept'), '已同意好友申请')}>
                    同意
                  </Button>
                  <Button variant="ghost" disabled={busy} onClick={() => void act(() => apiFriends.respond(r.id, 'reject'))}>
                    拒绝
                  </Button>
                </div>
              </div>
            ))}
            {requests.outgoing.map((r) => (
              <div key={r.id} className="flex items-center justify-between p-2 rounded-lg bg-gray-50">
                <div>
                  <span className="font-medium text-gray-700">{r.to_nickname}</span>
                  <span className="text-xs text-gray-400 ml-2">等待对方同意</span>
                </div>
                <Button variant="ghost" disabled={busy} onClick={() => void act(() => apiFriends.cancel(r.id), '已撤销申请')}>
                  撤销
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* 好友列表 */}
      <Card className="p-4">
        <h3 className="font-semibold text-gray-800 mb-3">👥 我的好友</h3>
        {friends == null ? (
          <Spinner />
        ) : friends.length === 0 ? (
          <EmptyState text="还没有好友，快去添加吧" />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {friends.map((f) => (
              <button
                key={f.id}
                onClick={() => setView({ name: 'friend', userId: f.id })}
                className="flex items-center gap-3 p-3 rounded-xl border border-garden-100 hover:bg-garden-50 transition text-left"
              >
                <span className="text-2xl">🧑‍🌾</span>
                <div className="flex-1">
                  <div className="font-medium text-gray-800">{f.nickname}</div>
                  <div className="text-xs text-gray-500">ID: {f.id}</div>
                </div>
                <span className="text-xs bg-garden-100 text-garden-700 px-2 py-0.5 rounded">⭐ {f.level} 级</span>
              </button>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
