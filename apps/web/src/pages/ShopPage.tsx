import { useEffect, useState } from 'react';
import type { ShopItemView } from '@garden/shared';
import { apiShop, assetUrl, playEffects, ApiError } from '../api';
import { useStore } from '../store';
import { Button, Card, EmptyState, Spinner } from '../components/ui';
import { FlowerIcon } from '../components/FlowerIcon';
import { flowerEmoji } from '../lib/format';

export function ShopPage() {
  const toast = useStore((s) => s.toast);
  const refreshMe = useStore((s) => s.refreshMe);
  const [items, setItems] = useState<ShopItemView[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    try {
      const { data, effects } = await apiShop.list();
      playEffects(effects);
      setItems(data);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '加载失败', 'error');
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const buy = async (seedId: string) => {
    setBusy(seedId);
    try {
      const { data, effects } = await apiShop.buy(seedId);
      playEffects(effects);
      toast(`成功解锁「${items?.find((i) => i.seed_id === seedId)?.name ?? ''}」！`, 'success');
      void data;
      await Promise.all([load(), refreshMe().catch(() => {})]);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '购买失败', 'error');
    } finally {
      setBusy(null);
    }
  };

  if (items == null) return <Spinner />;

  return (
    <div className="max-w-4xl mx-auto">
      <h2 className="text-xl font-bold text-garden-800 mb-4">🛒 花种商店</h2>
      {items.length === 0 ? (
        <EmptyState text="暂无花种" />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {items.map((it) => (
            <Card key={it.seed_id} className="p-4 flex flex-col">
              <div className="flex items-center gap-3">
                <FlowerIcon
                  src={assetUrl(it.icon_bloom)}
                  fallback={flowerEmoji(it.seed_id)}
                  className="w-14 h-14 text-3xl shrink-0"
                />
                <div>
                  <div className="font-semibold text-gray-800">{it.name}</div>
                  <div className="text-xs text-gray-500">需要等级 {it.unlock_level}</div>
                </div>
              </div>
              <p className="text-sm text-gray-600 mt-3 flex-1">{it.description || '暂无介绍'}</p>
              <div className="mt-3 flex items-center justify-between">
                <span className="font-semibold text-amber-600">🪙 {it.price}</span>
                {it.state === 'owned' ? (
                  <span className="text-sm text-garden-600 font-medium">✓ 已拥有</span>
                ) : it.state === 'buyable' ? (
                  <Button disabled={busy === it.seed_id} onClick={() => void buy(it.seed_id)}>
                    {busy === it.seed_id ? '购买中…' : '解锁'}
                  </Button>
                ) : (
                  <span className="text-sm text-gray-400">🔒 等级不足</span>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
