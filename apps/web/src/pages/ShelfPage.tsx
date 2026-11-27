import { useEffect, useState } from 'react';
import type { BagInstanceView, ShelfEntryView } from '@garden/shared';
import { apiBag, apiShelf, assetUrl, playEffects, ApiError } from '../api';
import { useStore } from '../store';
import { Button, Card, EmptyState, Modal, Spinner } from '../components/ui';
import { FlowerIcon } from '../components/FlowerIcon';
import { flowerEmoji } from '../lib/format';

export function ShelfPage() {
  const toast = useStore((s) => s.toast);
  const refreshMe = useStore((s) => s.refreshMe);
  const [entries, setEntries] = useState<ShelfEntryView[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [bag, setBag] = useState<BagInstanceView[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [unitPrice, setUnitPrice] = useState('');

  const load = async () => {
    try {
      const { data, effects } = await apiShelf.mine();
      playEffects(effects);
      setEntries(data);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '加载失败', 'error');
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openList = async () => {
    setListOpen(true);
    setBag(null);
    setSelected(new Set());
    setUnitPrice('');
    try {
      const { data } = await apiBag.list();
      setBag(data.instances.filter((i) => i.locked_by == null && i.can_trade));
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '加载仓库失败', 'error');
      setListOpen(false);
    }
  };

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const submitList = async () => {
    const price = Number(unitPrice);
    if (selected.size === 0) {
      toast('请选择要上架的花', 'error');
      return;
    }
    if (!Number.isInteger(price) || price <= 0) {
      toast('请输入正确的单价', 'error');
      return;
    }
    setBusy(true);
    try {
      const { effects } = await apiShelf.list(Array.from(selected), price);
      playEffects(effects);
      toast(`已上架 ${selected.size} 朵`, 'success');
      setListOpen(false);
      await Promise.all([load(), refreshMe().catch(() => {})]);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '上架失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const delist = async (entryId: string) => {
    setBusy(true);
    try {
      const { effects } = await apiShelf.delist(entryId);
      playEffects(effects);
      toast('已下架', 'success');
      await Promise.all([load(), refreshMe().catch(() => {})]);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '下架失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (entries == null) return <Spinner />;

  return (
    <div className="max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-xl font-bold text-garden-800">🏪 我的花架</h2>
        <Button onClick={() => void openList()}>＋ 上架鲜花</Button>
      </div>

      {entries.length === 0 ? (
        <EmptyState text="花架空空如也，上架鲜花等好友来买吧" />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {entries.map((e) => (
            <Card key={e.id} className="p-4 flex items-center gap-3">
              <FlowerIcon src={assetUrl(e.icon)} fallback={flowerEmoji(e.seed_id)} className="w-12 h-12 text-3xl" />
              <div className="flex-1">
                <div className="font-medium text-gray-800">{e.seed_name}</div>
                <div className="text-sm text-amber-600 font-semibold">🪙 {e.unit_price} / 朵</div>
                <div className="text-xs text-gray-500">库存 {e.quantity} 朵</div>
              </div>
              <Button variant="danger" disabled={busy} onClick={() => void delist(e.id)}>
                下架
              </Button>
            </Card>
          ))}
        </div>
      )}

      <Modal open={listOpen} title="上架鲜花" onClose={() => setListOpen(false)}>
        {bag == null ? (
          <Spinner />
        ) : bag.length === 0 ? (
          <div className="text-center text-gray-400 py-6 text-sm">没有可上架的鲜花（需可交易且未上架）</div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="max-h-56 overflow-y-auto space-y-2">
              {bag.map((i) => (
                <label key={i.instance_id} className="flex items-center gap-2 p-2 rounded-lg border border-garden-100 hover:bg-garden-50 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selected.has(i.instance_id)}
                    onChange={() => toggle(i.instance_id)}
                    className="w-4 h-4 accent-garden-500"
                  />
                  <FlowerIcon src={assetUrl(i.icon)} fallback={flowerEmoji(i.seed_id)} className="w-8 h-8 text-xl" />
                  <span className="text-sm text-gray-700">{i.seed_name}</span>
                </label>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input
                className="flex-1 border border-garden-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-garden-300"
                placeholder="单价（金币/朵）"
                type="number"
                min={1}
                value={unitPrice}
                onChange={(e) => setUnitPrice(e.target.value)}
              />
              <Button disabled={busy} onClick={() => void submitList()}>
                上架
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
