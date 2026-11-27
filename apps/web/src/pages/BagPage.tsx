import { useEffect, useState } from 'react';
import type { BagResult } from '@garden/shared';
import { apiBag, assetUrl, playEffects, ApiError } from '../api';
import { useStore } from '../store';
import { Button, Card, EmptyState, Spinner } from '../components/ui';
import { FlowerIcon } from '../components/FlowerIcon';
import { flowerEmoji } from '../lib/format';

export function BagPage() {
  const toast = useStore((s) => s.toast);
  const refreshMe = useStore((s) => s.refreshMe);
  const [data, setData] = useState<BagResult | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const { data: d, effects } = await apiBag.list();
      playEffects(effects);
      setData(d);
      setSelected(new Set());
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '加载失败', 'error');
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const sell = async () => {
    if (selected.size === 0) return;
    setBusy(true);
    try {
      const { data: d, effects } = await apiBag.sell(Array.from(selected));
      playEffects(effects);
      toast(`卖出 ${d.sold} 朵，获得 ${d.coin} 金币`, 'success');
      await Promise.all([load(), refreshMe().catch(() => {})]);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '卖出失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (data == null) return <Spinner />;

  const sellable = data.instances.filter((i) => i.locked_by == null);

  return (
    <div className="max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-xl font-bold text-garden-800">📦 我的仓库</h2>
        {sellable.length > 0 && (
          <Button disabled={busy || selected.size === 0} onClick={() => void sell()}>
            卖出选中（{selected.size} 朵）
          </Button>
        )}
      </div>

      {data.aggregates.length === 0 ? (
        <EmptyState text="仓库空空如也，去花园采摘吧" />
      ) : (
        <>
          {/* 按品种聚合 */}
          <div className="flex flex-wrap gap-2 mb-5">
            {data.aggregates.map((a) => (
              <Card key={a.seed_id} className="px-3 py-2 flex items-center gap-2">
                <FlowerIcon src={assetUrl(a.icon)} fallback={flowerEmoji(a.seed_id)} className="w-8 h-8 text-xl" />
                <span className="text-sm font-medium text-gray-700">{a.seed_name}</span>
                <span className="text-sm text-garden-700 font-semibold">×{a.quantity}</span>
              </Card>
            ))}
          </div>

          {/* 实例列表 */}
          <div className="space-y-2">
            {data.instances.map((i) => (
              <Card key={i.instance_id} className="px-4 py-3 flex items-center gap-3">
                {i.locked_by == null ? (
                  <input
                    type="checkbox"
                    checked={selected.has(i.instance_id)}
                    onChange={() => toggle(i.instance_id)}
                    className="w-4 h-4 accent-garden-500"
                  />
                ) : (
                  <span className="w-4 text-center text-gray-400" title="已上架花架，不可卖出">
                    🔒
                  </span>
                )}
                <FlowerIcon src={assetUrl(i.icon)} fallback={flowerEmoji(i.seed_id)} className="w-10 h-10 text-2xl" />
                <div className="flex-1">
                  <div className="font-medium text-gray-800">{i.seed_name}</div>
                  <div className="text-xs text-gray-400">
                    {i.can_trade ? '可交易' : '花架购入'} · {new Date(i.created_at).toLocaleString()}
                  </div>
                </div>
                {i.locked_by != null && <span className="text-xs text-amber-600">已上架花架</span>}
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
