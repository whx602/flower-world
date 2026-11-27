import { useCallback, useEffect, useRef, useState } from 'react';
import type { FriendPageView, GardenSlotView } from '@garden/shared';
import { apiFriends, apiShelf, assetUrl, playEffects, ApiError } from '../api';
import { useStore } from '../store';
import { Button, Card, EmptyState, Spinner } from '../components/ui';
import { FlowerIcon } from '../components/FlowerIcon';
import { formatCountdown, stageEmoji, stageLabel, flowerEmoji } from '../lib/format';

export function FriendHomePage({ userId }: { userId: string }) {
  const toast = useStore((s) => s.toast);
  const setView = useStore((s) => s.setView);
  const refreshMe = useStore((s) => s.refreshMe);

  const [page, setPage] = useState(1);
  const [data, setData] = useState<FriendPageView | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchedAt, setFetchedAt] = useState(Date.now());
  const [nowMs, setNowMs] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [buyQty, setBuyQty] = useState<Record<string, number>>({});
  const loadedPage = useRef(1);

  const load = useCallback(async (p: number) => {
    setLoading(true);
    try {
      const { data: d, effects } = await apiFriends.home(userId, p);
      playEffects(effects);
      setData(d);
      loadedPage.current = p;
      setFetchedAt(Date.now());
      setNowMs(Date.now());
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '加载失败', 'error');
      if (err instanceof ApiError && err.code === 'FORBIDDEN') {
        setView({ name: 'friends' });
      }
    } finally {
      setLoading(false);
    }
  }, [userId, toast, setView]);

  useEffect(() => {
    void load(page);
  }, [load, page]);

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const steal = async (slot: number) => {
    if (busy) return;
    setBusy(true);
    try {
      const { data: d, effects } = await apiFriends.steal(userId, loadedPage.current, slot);
      playEffects(effects);
      if (d.success) {
        toast('偷摘成功！', 'success');
      } else {
        toast(d.steal_used >= 3 ? '今日偷摘次数已用完' : '这盆花现在不能偷', 'error');
      }
      await Promise.all([load(loadedPage.current), refreshMe().catch(() => {})]);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '偷摘失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const buy = async (entryId: string) => {
    const qty = buyQty[entryId] ?? 1;
    if (busy) return;
    setBusy(true);
    try {
      const { effects } = await apiShelf.buy(entryId, qty);
      playEffects(effects);
      toast('购买成功！', 'success');
      await Promise.all([load(loadedPage.current), refreshMe().catch(() => {})]);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '购买失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) return <Spinner />;

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div className="flex items-center gap-3">
        <button onClick={() => setView({ name: 'friends' })} className="text-garden-600 hover:underline text-sm">
          ‹ 返回好友列表
        </button>
        <span className="font-bold text-lg text-gray-800">
          {data?.user.nickname} 的花园
        </span>
        <span className="text-xs bg-garden-100 text-garden-700 px-2 py-0.5 rounded">⭐ {data?.user.level} 级</span>
      </div>

      {/* 花园 */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            ‹ 上一页
          </Button>
          <span className="font-semibold text-gray-700">第 {page} 页</span>
          <Button variant="secondary" onClick={() => setPage(page + 1)}>
            下一页 ›
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {data?.garden.map((slot) => (
          <FriendSlot
            key={slot.slot}
            slot={slot}
            nowMs={nowMs}
            fetchedAt={fetchedAt}
            busy={busy}
            onSteal={() => void steal(slot.slot)}
          />
        ))}
      </div>

      {/* 花架 */}
      <Card className="p-4">
        <h3 className="font-semibold text-gray-800 mb-3">🏪 花架</h3>
        {data?.shelf.length === 0 ? (
          <EmptyState text="对方的花架空空的" />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {data?.shelf.map((e) => (
              <div key={e.id} className="flex items-center gap-3 p-3 rounded-xl border border-garden-100">
                <FlowerIcon src={assetUrl(e.icon)} fallback={flowerEmoji(e.seed_id)} className="w-12 h-12 text-3xl" />
                <div className="flex-1">
                  <div className="font-medium text-gray-800">{e.seed_name}</div>
                  <div className="text-sm text-amber-600 font-semibold">🪙 {e.unit_price} / 朵</div>
                  <div className="text-xs text-gray-500">库存 {e.quantity} 朵</div>
                </div>
                <div className="flex items-center gap-1">
                  <input
                    className="w-12 border border-garden-200 rounded px-1 py-1 text-sm text-center"
                    type="number"
                    min={1}
                    max={e.quantity}
                    value={buyQty[e.id] ?? 1}
                    onChange={(ev) => setBuyQty((m) => ({ ...m, [e.id]: Math.max(1, Number(ev.target.value)) }))}
                  />
                  <Button disabled={busy} onClick={() => void buy(e.id)}>
                    购买
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function FriendSlot({
  slot,
  nowMs,
  fetchedAt,
  busy,
  onSteal,
}: {
  slot: GardenSlotView;
  nowMs: number;
  fetchedAt: number;
  busy: boolean;
  onSteal: () => void;
}) {
  const empty = slot.seed_id == null;
  const remaining = Math.max(0, slot.remaining_ms - (nowMs - fetchedAt));

  return (
    <div className="relative aspect-square rounded-2xl border-2 border-garden-100 bg-gradient-to-b from-amber-50 to-amber-100 flex flex-col items-center justify-center p-2 overflow-hidden">
      {empty ? (
        <>
          <div className="text-3xl opacity-60">🪴</div>
          <div className="text-xs text-gray-400 mt-1">空地</div>
        </>
      ) : (
        <>
          <FlowerIcon
            src={assetUrl(slot.icon)}
            fallback={stageEmoji(slot.stage)}
            className={`w-12 h-12 sm:w-16 sm:h-16 text-3xl sm:text-4xl ${slot.is_ready ? 'animate-breathe' : ''}`}
          />
          <div className="text-xs font-medium text-gray-700 mt-1">{slot.seed_name}</div>
          <div className="text-[11px] text-gray-500">
            {slot.stage === 0
              ? '待浇水'
              : slot.is_ready
                ? '已开放'
                : `${stageLabel(slot.stage)} · ${formatCountdown(remaining)}`}
          </div>
          {slot.is_ready && (
            <Button className="mt-1 !py-0.5 !px-2 text-xs" disabled={busy} onClick={onSteal}>
              🥷 偷摘
            </Button>
          )}
        </>
      )}
    </div>
  );
}
