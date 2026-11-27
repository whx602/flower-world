import { useEffect, useState, type ReactNode } from 'react';
import type {
  AdminPlayerRow,
  GlobalConfigRow,
  LevelConfigRow,
  Seed,
} from '@garden/shared';
import { apiAdmin, assetUrl, playEffects, ApiError } from '../api';
import { useStore } from '../store';
import { Button, Card, EmptyState, Modal, Spinner } from '../components/ui';
import { FlowerIcon } from '../components/FlowerIcon';
import { flowerEmoji } from '../lib/format';

const TABS = [
  { key: 'seeds', label: '🌸 花种管理' },
  { key: 'config', label: '⚙️ 全局参数' },
  { key: 'players', label: '👥 玩家列表' },
] as const;

type TabKey = (typeof TABS)[number]['key'];

const CONFIG_LABELS: Record<string, string> = {
  page_unlock_price: '解锁每页价格(JSON数组)',
  water_recover_interval_ms: '水滴恢复间隔(ms)',
  water_base_cap: '水滴基础上限',
  water_cap_per_level: '每级水滴加成(备用)',
  water_max_cap: '水滴硬上限',
  steal_daily_limit: '每日偷摘上限',
  max_shelf_entries: '花架条目上限',
  reapply_cooldown_ms: '被拒后重新申请冷却(ms)',
};

export function AdminPage() {
  const toast = useStore((s) => s.toast);
  const [tab, setTab] = useState<TabKey>('seeds');

  return (
    <div className="max-w-5xl mx-auto">
      <div className="flex gap-2 mb-5">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
              tab === t.key ? 'bg-garden-600 text-white' : 'bg-white text-garden-700 border border-garden-200 hover:bg-garden-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'seeds' && <SeedsTab />}
      {tab === 'config' && <ConfigTab />}
      {tab === 'players' && <PlayersTab />}
    </div>
  );
}

// 内联 toast 钩子封装
function useToast() {
  return useStore((s) => s.toast);
}

// ===================== Tab1：花种管理 =====================

function SeedsTab() {
  const toast = useToast();
  const [seeds, setSeeds] = useState<Seed[] | null>(null);
  const [editing, setEditing] = useState<Seed | 'new' | null>(null);

  const load = async () => {
    try {
      const { data, effects } = await apiAdmin.seeds();
      playEffects(effects);
      setSeeds(data);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '加载失败', 'error');
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const archive = async (id: string) => {
    if (!window.confirm(`确定下架花种「${id}」吗？已解锁玩家仍可保留图鉴。`)) return;
    try {
      const { effects } = await apiAdmin.archiveSeed(id);
      playEffects(effects);
      toast('已下架', 'success');
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '下架失败', 'error');
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-semibold text-gray-800">花种列表（{seeds?.length ?? 0}）</h3>
        <Button onClick={() => setEditing('new')}>＋ 新增花种</Button>
      </div>

      {seeds == null ? (
        <Spinner />
      ) : seeds.length === 0 ? (
        <EmptyState text="暂无花种" />
      ) : (
        <div className="space-y-2">
          {seeds.map((s) => (
            <Card key={s.id} className="px-4 py-3 flex items-center gap-3">
              <FlowerIcon src={assetUrl(s.icon_bloom)} fallback={flowerEmoji(s.id)} className="w-12 h-12 text-3xl" />
              <div className="flex-1 min-w-0">
                <div className="font-medium text-gray-800">
                  {s.name} <span className="text-xs text-gray-400">({s.id})</span>
                  {s.status === 'archived' && (
                    <span className="ml-2 text-xs bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded">已下架</span>
                  )}
                </div>
                <div className="text-xs text-gray-500">
                  Lv{s.unlock_level} · 售价 {s.price} · 产出 {s.harvest_coin}/{s.harvest_exp} · 回收 {s.sell_price}
                </div>
              </div>
              <Button variant="secondary" onClick={() => setEditing(s)}>
                编辑
              </Button>
              {s.status === 'active' && (
                <Button variant="danger" onClick={() => void archive(s.id)}>
                  下架
                </Button>
              )}
            </Card>
          ))}
        </div>
      )}

      <SeedFormModal
        seed={editing === 'new' ? null : editing}
        onClose={() => setEditing(null)}
        onSaved={async () => {
          setEditing(null);
          await load();
        }}
      />
    </div>
  );
}

interface SeedFormState {
  id: string;
  name: string;
  icon_seed: string;
  icon_growing: string;
  icon_bud: string;
  icon_bloom: string;
  icon_flower_item: string;
  unlock_level: string;
  price: string;
  harvest_coin: string;
  harvest_exp: string;
  grow_to_bud_ms: string;
  bud_to_bloom_ms: string;
  sell_price: string;
  description: string;
}

const EMPTY_SEED: SeedFormState = {
  id: '',
  name: '',
  icon_seed: '',
  icon_growing: '',
  icon_bud: '',
  icon_bloom: '',
  icon_flower_item: '',
  unlock_level: '1',
  price: '50',
  harvest_coin: '20',
  harvest_exp: '15',
  grow_to_bud_ms: '900000',
  bud_to_bloom_ms: '900000',
  sell_price: '10',
  description: '',
};

function SeedFormModal({
  seed,
  onClose,
  onSaved,
}: {
  seed: Seed | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const [form, setForm] = useState<SeedFormState>(
    seed ? { ...seed, unlock_level: String(seed.unlock_level), price: String(seed.price), harvest_coin: String(seed.harvest_coin), harvest_exp: String(seed.harvest_exp), grow_to_bud_ms: String(seed.grow_to_bud_ms), bud_to_bloom_ms: String(seed.bud_to_bloom_ms), sell_price: String(seed.sell_price) } : EMPTY_SEED,
  );
  const [busy, setBusy] = useState(false);

  const set = (k: keyof SeedFormState, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const num = (s: string) => Number(s);

  const submit = async () => {
    if (!form.id.trim() || !form.name.trim()) {
      toast('花种 ID 和名称不能为空', 'error');
      return;
    }
    const payload = {
      id: form.id.trim(),
      name: form.name.trim(),
      icon_seed: form.icon_seed,
      icon_growing: form.icon_growing,
      icon_bud: form.icon_bud,
      icon_bloom: form.icon_bloom,
      icon_flower_item: form.icon_flower_item,
      unlock_level: num(form.unlock_level),
      price: num(form.price),
      harvest_coin: num(form.harvest_coin),
      harvest_exp: num(form.harvest_exp),
      grow_to_bud_ms: num(form.grow_to_bud_ms),
      bud_to_bloom_ms: num(form.bud_to_bloom_ms),
      sell_price: num(form.sell_price),
      description: form.description,
    };
    setBusy(true);
    try {
      if (seed) {
        const { effects } = await apiAdmin.updateSeed(seed.id, payload);
        playEffects(effects);
      } else {
        const { effects } = await apiAdmin.createSeed(payload);
        playEffects(effects);
      }
      toast(seed ? '已保存' : '已创建', 'success');
      await onSaved();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '保存失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open title={seed ? `编辑花种：${seed.name}` : '新增花种'} onClose={onClose}>
      <div className="space-y-3 max-h-[70vh] overflow-y-auto pr-1">
        <div className="grid grid-cols-2 gap-3">
          <Field label="花种 ID（英文，唯一）">
            <input className={inputCls} value={form.id} disabled={!!seed} onChange={(e) => set('id', e.target.value)} placeholder="rose" />
          </Field>
          <Field label="名称">
            <input className={inputCls} value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="玫瑰" />
          </Field>
        </div>

        {(['icon_seed', 'icon_growing', 'icon_bud', 'icon_bloom', 'icon_flower_item'] as const).map((k) => (
          <ImageField key={k} label={IMAGE_LABELS[k]} value={form[k]} onChange={(v) => set(k, v)} />
        ))}

        <div className="grid grid-cols-3 gap-3">
          <Field label="解锁等级"><input className={inputCls} type="number" min={0} value={form.unlock_level} onChange={(e) => set('unlock_level', e.target.value)} /></Field>
          <Field label="售价"><input className={inputCls} type="number" min={0} value={form.price} onChange={(e) => set('price', e.target.value)} /></Field>
          <Field label="回收价"><input className={inputCls} type="number" min={0} value={form.sell_price} onChange={(e) => set('sell_price', e.target.value)} /></Field>
          <Field label="采摘金币"><input className={inputCls} type="number" min={0} value={form.harvest_coin} onChange={(e) => set('harvest_coin', e.target.value)} /></Field>
          <Field label="采摘经验"><input className={inputCls} type="number" min={0} value={form.harvest_exp} onChange={(e) => set('harvest_exp', e.target.value)} /></Field>
          <Field label="生长时长(ms)"><input className={inputCls} type="number" min={1} value={form.grow_to_bud_ms} onChange={(e) => set('grow_to_bud_ms', e.target.value)} /></Field>
        </div>
        <div className="grid grid-cols-1 gap-3">
          <Field label="花苞时长(ms)"><input className={inputCls} type="number" min={1} value={form.bud_to_bloom_ms} onChange={(e) => set('bud_to_bloom_ms', e.target.value)} /></Field>
          <Field label="介绍"><textarea className={inputCls} rows={2} value={form.description} onChange={(e) => set('description', e.target.value)} /></Field>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>取消</Button>
          <Button disabled={busy} onClick={() => void submit()}>{busy ? '保存中…' : '保存'}</Button>
        </div>
      </div>
    </Modal>
  );
}

const inputCls =
  'w-full border border-garden-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-garden-300';

const IMAGE_LABELS: Record<string, string> = {
  icon_seed: '种子素材',
  icon_growing: '生长素材',
  icon_bud: '花苞素材',
  icon_bloom: '开放素材',
  icon_flower_item: '成品花素材',
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-xs text-gray-500">{label}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}

function ImageField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const toast = useToast();
  const [uploading, setUploading] = useState(false);

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const { key } = await apiAdmin.upload(file);
      onChange(key);
      toast('上传成功', 'success');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '上传失败', 'error');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div>
      <span className="text-xs text-gray-500">{label}</span>
      <div className="mt-1 flex gap-2">
        <input className={inputCls} value={value} onChange={(e) => onChange(e.target.value)} placeholder="R2 对象键，如 flowers/xxx.png" />
        <label className="shrink-0 inline-flex items-center px-3 py-2 rounded-lg text-sm font-medium bg-white text-garden-700 border border-garden-300 hover:bg-garden-50 cursor-pointer">
          {uploading ? '上传中…' : '上传'}
          <input
            type="file"
            accept="image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {value && <img src={assetUrl(value)} className="mt-1 h-10 w-10 object-contain rounded border border-garden-100" alt="" />}
    </div>
  );
}

// ===================== Tab2：全局参数 =====================

function ConfigTab() {
  const toast = useToast();
  const [global, setGlobal] = useState<GlobalConfigRow[] | null>(null);
  const [level, setLevel] = useState<LevelConfigRow[] | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = async () => {
    try {
      const { data, effects } = await apiAdmin.config();
      playEffects(effects);
      setGlobal(data.global);
      setLevel(data.level);
      const d: Record<string, string> = {};
      for (const g of data.global) d[g.key] = g.value;
      setDraft(d);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '加载失败', 'error');
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveConfig = async (key: string) => {
    setBusyKey(key);
    try {
      const { effects } = await apiAdmin.updateConfig(key, draft[key] ?? '');
      playEffects(effects);
      toast('已保存', 'success');
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '保存失败', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const saveLevel = async (rows: LevelConfigRow[]) => {
    try {
      const { effects } = await apiAdmin.updateLevelConfig(rows);
      playEffects(effects);
      toast('等级配置已保存', 'success');
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '保存失败', 'error');
    }
  };

  if (global == null || level == null) return <Spinner />;

  return (
    <div className="space-y-5">
      <Card className="p-4">
        <h3 className="font-semibold text-gray-800 mb-3">全局参数</h3>
        <div className="space-y-2">
          {global.map((g) => (
            <div key={g.key} className="flex items-center gap-2">
              <div className="w-56 shrink-0">
                <div className="text-sm text-gray-700">{CONFIG_LABELS[g.key] ?? g.key}</div>
                <div className="text-[11px] text-gray-400">{g.key}</div>
              </div>
              <input
                className={inputCls}
                value={draft[g.key] ?? ''}
                onChange={(e) => setDraft((d) => ({ ...d, [g.key]: e.target.value }))}
              />
              <Button variant="secondary" disabled={busyKey === g.key} onClick={() => void saveConfig(g.key)}>
                保存
              </Button>
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-4">
        <h3 className="font-semibold text-gray-800 mb-3">等级配置</h3>
        <LevelEditor rows={level} onSave={saveLevel} />
      </Card>
    </div>
  );
}

function LevelEditor({ rows, onSave }: { rows: LevelConfigRow[]; onSave: (rows: LevelConfigRow[]) => Promise<void> }) {
  const [draft, setDraft] = useState<LevelConfigRow[]>(rows.map((r) => ({ ...r })));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDraft(rows.map((r) => ({ ...r })));
  }, [rows]);

  const set = (i: number, k: keyof LevelConfigRow, v: number) => {
    setDraft((d) => d.map((r, idx) => (idx === i ? { ...r, [k]: v } : r)));
  };

  const add = () => {
    const last = draft[draft.length - 1];
    setDraft((d) => [
      ...d,
      { level: d.length + 1, total_earned_threshold: (last?.total_earned_threshold ?? 0) + 200, water_cap_bonus: 2 },
    ]);
  };

  const remove = (i: number) => {
    setDraft((d) => d.filter((_, idx) => idx !== i).map((r, idx) => ({ ...r, level: idx + 1 })));
  };

  return (
    <div className="space-y-2">
      {draft.map((r, i) => (
        <div key={i} className="flex items-center gap-2">
          <span className="w-10 text-sm text-gray-600">Lv{r.level}</span>
          <input
            className={inputCls}
            type="number"
            min={0}
            value={r.total_earned_threshold}
            onChange={(e) => set(i, 'total_earned_threshold', Number(e.target.value))}
            placeholder="累计积分阈值"
          />
          <input
            className={inputCls}
            type="number"
            min={0}
            value={r.water_cap_bonus}
            onChange={(e) => set(i, 'water_cap_bonus', Number(e.target.value))}
            placeholder="水滴加成"
          />
          <Button variant="ghost" disabled={draft.length <= 1} onClick={() => remove(i)}>
            删除
          </Button>
        </div>
      ))}
      <div className="flex gap-2 pt-2">
        <Button variant="secondary" onClick={add}>＋ 增加等级</Button>
        <Button disabled={busy} onClick={() => { setBusy(true); void onSave(draft).finally(() => setBusy(false)); }}>
          保存等级配置
        </Button>
      </div>
    </div>
  );
}

// ===================== Tab3：玩家列表 =====================

function PlayersTab() {
  const toast = useToast();
  const [players, setPlayers] = useState<AdminPlayerRow[] | null>(null);
  const [q, setQ] = useState('');
  const [resetTarget, setResetTarget] = useState<AdminPlayerRow | null>(null);
  const [newPw, setNewPw] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async (query = '') => {
    try {
      const { data, effects } = await apiAdmin.players(query);
      playEffects(effects);
      setPlayers(data);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '加载失败', 'error');
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resetPw = async () => {
    if (!resetTarget) return;
    if (newPw.length < 6 || newPw.length > 72) {
      toast('密码长度需在 6~72 之间', 'error');
      return;
    }
    setBusy(true);
    try {
      const { effects } = await apiAdmin.resetPassword(resetTarget.id, newPw);
      playEffects(effects);
      toast(`已重置 ${resetTarget.nickname} 的密码`, 'success');
      setResetTarget(null);
      setNewPw('');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '重置失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="flex gap-2 mb-4">
        <input
          className={inputCls}
          placeholder="按 ID 或昵称搜索"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void load(q)}
        />
        <Button onClick={() => void load(q)}>搜索</Button>
      </div>

      {players == null ? (
        <Spinner />
      ) : players.length === 0 ? (
        <EmptyState text="暂无玩家" />
      ) : (
        <div className="space-y-2">
          {players.map((p) => (
            <Card key={p.id} className="px-4 py-3 flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <div className="font-medium text-gray-800">{p.nickname}</div>
                <div className="text-xs text-gray-500">ID: {p.id}</div>
              </div>
              <div className="text-sm text-gray-600">⭐ {p.level} 级</div>
              <div className="text-sm text-gray-600">🪙 {p.coin}</div>
              <div className="text-sm text-gray-600">📈 {p.total_earned}</div>
              <Button variant="secondary" onClick={() => setResetTarget(p)}>
                重置密码
              </Button>
            </Card>
          ))}
        </div>
      )}

      <Modal open={resetTarget != null} title={`重置密码：${resetTarget?.nickname ?? ''}`} onClose={() => setResetTarget(null)}>
        <div className="space-y-3">
          <input
            className={inputCls}
            type="password"
            placeholder="新密码（6-72 位）"
            value={newPw}
            onChange={(e) => setNewPw(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setResetTarget(null)}>取消</Button>
            <Button disabled={busy} onClick={() => void resetPw()}>{busy ? '重置中…' : '确认重置'}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
