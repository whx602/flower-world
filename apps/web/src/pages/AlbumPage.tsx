import { useEffect, useState } from 'react';
import type { AlbumItemView } from '@garden/shared';
import { apiAlbum, assetUrl, playEffects, ApiError } from '../api';
import { useStore } from '../store';
import { Card, EmptyState, Spinner } from '../components/ui';
import { FlowerIcon } from '../components/FlowerIcon';
import { flowerEmoji } from '../lib/format';

export function AlbumPage() {
  const toast = useStore((s) => s.toast);
  const [items, setItems] = useState<AlbumItemView[] | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const { data, effects } = await apiAlbum.list();
        playEffects(effects);
        setItems(data);
      } catch (err) {
        toast(err instanceof ApiError ? err.message : '加载失败', 'error');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (items == null) return <Spinner />;

  const unlockedCount = items.filter((i) => i.unlocked).length;

  return (
    <div className="max-w-4xl mx-auto">
      <h2 className="text-xl font-bold text-garden-800 mb-1">📖 花朵图鉴</h2>
      <p className="text-sm text-gray-500 mb-4">
        已收集 {unlockedCount} / {items.length} 种
      </p>

      {items.length === 0 ? (
        <EmptyState text="暂无图鉴条目" />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {items.map((it) => (
            <Card
              key={it.seed_id}
              className={`p-4 text-center ${it.unlocked ? '' : 'opacity-50 grayscale'}`}
            >
              <FlowerIcon
                src={assetUrl(it.icon_bloom)}
                fallback={flowerEmoji(it.seed_id)}
                className="w-16 h-16 text-4xl mx-auto"
              />
              <div className="font-medium text-gray-800 mt-2">{it.unlocked ? it.name : '？？？'}</div>
              <div className="text-xs text-gray-500 mt-1">{it.unlocked ? it.description : '尚未解锁'}</div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
