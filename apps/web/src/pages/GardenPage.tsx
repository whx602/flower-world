import { useCallback, useEffect, useRef, useState } from 'react';
import type { GardenPageView, GardenSlotView, ShopItemView } from '@garden/shared';
import { apiGarden, apiShop, assetUrl, playEffects, ApiError } from '../api';
import { useStore } from '../store';
import { Button, Card, Modal, Spinner } from '../components/ui';
import { FlowerIcon } from '../components/FlowerIcon';
import { formatCountdown, stageEmoji, stageLabel, flowerEmoji } from '../lib/format';

export function GardenPage() {
  const toast = useStore((s) => s.toast);
  const refreshMe = useStore((s) => s.refreshMe);

  const [page, setPage] = useState(1);
  const [data, setData] = useState<GardenPageView | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchedAt, setFetchedAt] = useState(Date.now());
  const [nowMs, setNowMs] = useState(Date.now());
  const [plantTarget, setPlantTarget] = useState<number | null>(null);
  const [ownedSeeds, setOwnedSeeds] = useState<ShopItemView[] | null>(null);
  const [busy, setBusy] = useState(false);
  const loadedPage = useRef(0);

  const load = useCallback(async (p: number) => {
    setLoading(true);
    try {
      const res = await apiGarden.page(p);
      const { data: d, effects } = res;
      playEffects(effects);
      setData(d);
      setPage(d.page);
      loadedPage.current = d.page;
      setFetchedAt(Date.now());
      setNowMs(Date.now());
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '加载失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load(page);
  }, [load, page]);

  // 每秒刷新倒计时
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const refresh = async () => {
    await load(loadedPage.current || page);
    await refreshMe().catch(() => {});
  };

  const doAction = async (fn: () => Promise<{ effects?: unknown }>) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fn();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      playEffects((res as any).effects ?? []);
      await refresh();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '操作失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const openPlant = async (slot: number) => {
    setPlantTarget(slot);
    setOwnedSeeds(null);
    try {
      const { data } = await apiShop.list();
      setOwnedSeeds(data.filter((s) => s.state === 'owned'));
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '加载花种失败', 'error');
      setPlantTarget(null);
    }
  };

  const plant = async (seedId: string) => {
    if (plantTarget == null) return;
    setPlantTarget(null);
    await doAction(() => apiGarden.plant(loadedPage.current, plantTarget, seedId));
  };

  const unlock = async () => {
    await doAction(() => apiGarden.unlockPage(loadedPage.current));
  };

  return (
    <div className="max-w-3xl mx-auto">
      {/* 页面导航 + 操作栏 */}
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <Button variant="secondary" disabled={page <= 1 || busy} onClick={() => setPage(page - 1)}>
            ‹ 上一页
          </Button>
          <span className="font-semibold text-gray-700">第 {page} 页</span>
          <Button variant="secondary" disabled={busy} onClick={() => setPage(page + 1)}>
            下一页 ›
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <Button disabled={busy} onClick={() => doAction(() => apiGarden.plantBatch(loadedPage.current))}>
            ⚡ 一键种植
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => doAction(() => apiGarden.harvestBatch(loadedPage.current))}>
            🧺 一键采集
          </Button>
        </div>
      </div>

      {data && !data.unlocked && (
        <Card className="p-4 mb-4 flex items-center justify-between">
          <div>
            <div className="font-semibold text-gray-800">本页地块尚未解锁</div>
            <div className="text-sm text-gray-500">解锁后可继续扩展你的花园</div>
          </div>
          <Button disabled={busy} onClick={unlock}>
            🔓 解锁（{data.unlock_price} 金币）
          </Button>
        </Card>
      )}

      {loading && !data ? (
        <Spinner />
      ) : (
        <div className="grid grid-cols-3 gap-3">
          {data?.slots.map((slot) => (
            <SlotCell
              key={slot.slot}
              slot={slot}
              nowMs={nowMs}
              fetchedAt={fetchedAt}
              busy={busy}
              onPlant={() => void openPlant(slot.slot)}
              onWater={() => doAction(() => apiGarden.water(loadedPage.current, slot.slot))}
              onHarvest={() => doAction(() => apiGarden.harvest(loadedPage.current, slot.slot))}
              onUproot={() => {
                if (window.confirm('确定铲除这株花吗？不会返还任何资源。')) {
                  void doAction(() => apiGarden.uproot(loadedPage.current, slot.slot));
                }
              }}
              locked={!data?.unlocked}
            />
          ))}
        </div>
      )}

      {/* 种植弹窗 */}
      <Modal open={plantTarget != null} title="选择要种的花种" onClose={() => setPlantTarget(null)}>
        {ownedSeeds == null ? (
          <Spinner />
        ) : ownedSeeds.length === 0 ? (
          <div className="text-center text-gray-400 py-6 text-sm">还没有可种植的花种，先去商店购买吧</div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {ownedSeeds.map((s) => (
              <button
                key={s.seed_id}
                onClick={() => void plant(s.seed_id)}
                className="flex items-center gap-2 p-2 rounded-xl border border-garden-100 hover:bg-garden-50 transition text-left"
              >
                <FlowerIcon src={assetUrl(s.icon_bloom)} fallback={flowerEmoji(s.seed_id)} className="w-10 h-10 text-2xl" />
                <span className="font-medium text-sm text-gray-800">{s.name}</span>
              </button>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}

function SlotCell({
  slot,
  nowMs,
  fetchedAt,
  busy,
  locked,
  onPlant,
  onWater,
  onHarvest,
  onUproot,
}: {
  slot: GardenSlotView;
  nowMs: number;
  fetchedAt: number;
  busy: boolean;
  locked: boolean;
  onPlant: () => void;
  onWater: () => void;
  onHarvest: () => void;
  onUproot: () => void;
}) {
  const empty = slot.seed_id == null;
  const remaining = Math.max(0, slot.remaining_ms - (nowMs - fetchedAt));

  return (
    <div className="relative aspect-square rounded-2xl border-2 border-garden-100 bg-gradient-to-b from-amber-50 to-amber-100 flex flex-col items-center justify-center p-2 overflow-hidden">
      {empty ? (
        <>
          <div className="text-3xl opacity-60">🪴</div>
          <div className="text-xs text-gray-400 mt-1">空地</div>
          {!locked && (
            <Button variant="ghost" className="mt-1 !py-0.5 !px-2 text-xs" disabled={busy} onClick={onPlant}>
              ＋ 种植
            </Button>
          )}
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
                ? `已开放 · 可采 ${3 - slot.harvest_cycle} 次`
                : `${stageLabel(slot.stage)} · ${formatCountdown(remaining)}`}
          </div>
          <div className="mt-1 flex gap-1">
            {slot.stage === 0 && (
              <Button variant="secondary" className="!py-0.5 !px-2 text-xs" disabled={busy} onClick={onWater}>
                💧 浇水
              </Button>
            )}
            {slot.is_ready && (
              <Button className="!py-0.5 !px-2 text-xs" disabled={busy} onClick={onHarvest}>
                🧺 采摘
              </Button>
            )}
            {!locked && (
              <Button variant="ghost" className="!py-0.5 !px-2 text-xs text-red-500" disabled={busy} onClick={onUproot}>
                铲除
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
