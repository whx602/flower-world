import type {
  ApiFail,
  ApiOk,
  EffectEvent,
  AdminPlayerRow,
  AlbumItemView,
  AuthResult,
  BagResult,
  BuySeedResult,
  FriendActionResult,
  FriendPageView,
  FriendRequestsResult,
  FriendRespondResult,
  FriendSearchResult,
  FriendView,
  GardenPageView,
  GlobalConfigRow,
  HarvestBatchResult,
  HarvestResult,
  LevelConfigRow,
  MeResult,
  PlantBatchResult,
  PlantResult,
  Seed,
  SellSystemResult,
  ShelfBuyResult,
  ShelfDelistResult,
  ShelfEntryView,
  ShelfListResult,
  ShopItemView,
  StealResult,
  UnlockPageResult,
  UprootResult,
  WaterResult,
} from '@garden/shared';

// 后端 API 基地址。本地开发时 wrangler dev 默认 8787；生产部署用 Pages 环境变量 VITE_API_BASE 指向 Worker 域名。
const API_BASE: string = (import.meta.env.VITE_API_BASE as string | undefined) ?? 'http://localhost:8787';

export function assetUrl(key: string | null | undefined): string {
  if (!key) return '';
  return `${API_BASE}/assets/${key}`;
}

const TOKEN_KEY = 'garden_token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(t: string | null): void {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface ApiResult<T> {
  data: T;
  effects: EffectEvent[];
}

async function request<T>(
  path: string,
  opts: { method?: string; body?: unknown } = {},
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`${API_BASE}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body,
  });
  let json: ApiOk<T> | ApiFail;
  try {
    json = (await res.json()) as ApiOk<T> | ApiFail;
  } catch {
    throw new ApiError('NETWORK', '服务器响应异常，请稍后再试');
  }
  if (!json.ok) {
    throw new ApiError((json as ApiFail).error.code, (json as ApiFail).error.message);
  }
  return { data: json.data, effects: json.effects ?? [] };
}

const get = <T>(path: string) => request<T>(path);
const post = <T>(path: string, body: unknown) => request<T>(path, { method: 'POST', body });

export function newRequestId(): string {
  return crypto.randomUUID();
}

// ---- 账号 ----
export const apiAuth = {
  register: (nickname: string, password: string) =>
    post<AuthResult>('/auth/register', { nickname, password }),
  login: (id: string, password: string) => post<AuthResult>('/auth/login', { id, password }),
  me: () => get<MeResult>('/auth/me'),
};

// ---- 花园 ----
export const apiGarden = {
  page: (page: number) => get<GardenPageView>(`/garden?page=${page}`),
  plant: (page: number, slot: number, seedId: string) =>
    post<PlantResult>('/garden/plant', { page, slot, seed_id: seedId, request_id: newRequestId() }),
  plantBatch: (page: number) =>
    post<PlantBatchResult>('/garden/plant_batch', { page, request_id: newRequestId() }),
  water: (page: number, slot: number) =>
    post<WaterResult>('/garden/water', { page, slot, request_id: newRequestId() }),
  harvest: (page: number, slot: number) =>
    post<HarvestResult>('/garden/harvest', { page, slot, request_id: newRequestId() }),
  harvestBatch: (page: number) =>
    post<HarvestBatchResult>('/garden/harvest_batch', { page, request_id: newRequestId() }),
  uproot: (page: number, slot: number) =>
    post<UprootResult>('/garden/uproot', { page, slot, request_id: newRequestId() }),
  unlockPage: (page: number) =>
    post<UnlockPageResult>('/garden/unlock_page', { page, request_id: newRequestId() }),
};

// ---- 商店 ----
export const apiShop = {
  list: () => get<ShopItemView[]>('/shop'),
  buy: (seedId: string) => post<BuySeedResult>('/shop/buy', { seed_id: seedId, request_id: newRequestId() }),
};

// ---- 仓库 ----
export const apiBag = {
  list: () => get<BagResult>('/bag'),
  sell: (instanceIds: string[]) =>
    post<SellSystemResult>('/bag/sell', { instance_ids: instanceIds, request_id: newRequestId() }),
};

// ---- 花架 ----
export const apiShelf = {
  mine: () => get<ShelfEntryView[]>('/shelf/me'),
  list: (instanceIds: string[], unitPrice: number) =>
    post<ShelfListResult>('/shelf/list', {
      instance_ids: instanceIds,
      unit_price: unitPrice,
      request_id: newRequestId(),
    }),
  buy: (entryId: string, quantity: number) =>
    post<ShelfBuyResult>('/shelf/buy', { entry_id: entryId, quantity, request_id: newRequestId() }),
  delist: (entryId: string) =>
    post<ShelfDelistResult>('/shelf/delist', { entry_id: entryId, request_id: newRequestId() }),
};

// ---- 好友 ----
export const apiFriends = {
  search: (q: string) => get<FriendSearchResult>(`/friends/search?q=${encodeURIComponent(q)}`),
  list: () => get<FriendView[]>('/friends'),
  requests: () => get<FriendRequestsResult>('/friends/requests'),
  request: (toId: string) =>
    post<FriendActionResult>('/friends/request', { to_id: toId, request_id: newRequestId() }),
  respond: (id: number, action: 'accept' | 'reject') =>
    post<FriendRespondResult>('/friends/respond', { id, action, request_id: newRequestId() }),
  cancel: (id: number) =>
    post<FriendActionResult>('/friends/cancel', { id, request_id: newRequestId() }),
  home: (id: string, page: number) => get<FriendPageView>(`/friends/${encodeURIComponent(id)}?page=${page}`),
  steal: (id: string, page: number, slot: number) =>
    post<StealResult>(`/friends/${encodeURIComponent(id)}/steal`, {
      page,
      slot,
      request_id: newRequestId(),
    }),
};

// ---- 图鉴 ----
export const apiAlbum = {
  list: () => get<AlbumItemView[]>('/album'),
};

// ---- 管理员 ----
export const apiAdmin = {
  players: (q = '', page = 1, pageSize = 20) =>
    get<AdminPlayerRow[]>(
      `/admin/players?q=${encodeURIComponent(q)}&page=${page}&page_size=${pageSize}`,
    ),
  seeds: () => get<Seed[]>('/admin/seeds'),
  createSeed: (seed: Partial<Seed> & { id: string; name: string }) =>
    post<{ id: string }>('/admin/seeds', seed),
  updateSeed: (id: string, seed: Partial<Seed> & { name: string }) =>
    post<{ id: string }>(`/admin/seeds/${encodeURIComponent(id)}`, seed),
  archiveSeed: (id: string) => post<{ id: string; status: string }>(`/admin/seeds/${encodeURIComponent(id)}/archive`, {}),
  config: () => get<{ global: GlobalConfigRow[]; level: LevelConfigRow[] }>('/admin/config'),
  updateConfig: (key: string, value: string) =>
    post<{ key: string; value: string }>('/admin/config', { key, value }),
  updateLevelConfig: (rows: LevelConfigRow[]) => post<{ rows: LevelConfigRow[] }>('/admin/level-config', { rows }),
  resetPassword: (id: string, newPassword: string) =>
    post<{ id: string }>(`/admin/players/${encodeURIComponent(id)}/reset-password`, { new_password: newPassword }),
  upload: async (file: File): Promise<{ key: string }> => {
    const token = getToken();
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(`${API_BASE}/admin/upload`, { method: 'POST', headers, body: fd });
    const json = (await res.json()) as ApiOk<{ key: string }> | ApiFail;
    if (!json.ok) throw new ApiError((json as ApiFail).error.code, (json as ApiFail).error.message);
    return json.data;
  },
};

/** 播放特效：按需求在控制台打印占位，后续可接真实动画。 */
export function playEffects(effects: EffectEvent[]): void {
  for (const e of effects) {
    console.log('[effect]', e.type, e.payload ?? {});
  }
}
