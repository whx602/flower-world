import type { ReactNode } from 'react';
import { useStore, type View } from '../store';

const NAV: { key: View['name']; label: string; icon: string; adminOnly?: boolean }[] = [
  { key: 'garden', label: '花园', icon: '🏡' },
  { key: 'shop', label: '商店', icon: '🛒' },
  { key: 'shelf', label: '花架', icon: '🏪' },
  { key: 'bag', label: '仓库', icon: '📦' },
  { key: 'album', label: '图鉴', icon: '📖' },
  { key: 'friends', label: '好友', icon: '👥' },
  { key: 'admin', label: '管理后台', icon: '⚙️', adminOnly: true },
];

export function Layout({ children }: { children: ReactNode }) {
  const user = useStore((s) => s.user);
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const logout = useStore((s) => s.logout);

  if (!user) return null;

  const activeKey = view.name === 'friend' ? 'friends' : view.name;

  return (
    <div className="h-full flex">
      {/* 侧边栏 */}
      <aside className="w-16 sm:w-44 shrink-0 bg-garden-700 text-white flex flex-col">
        <div className="px-2 sm:px-4 py-4 font-bold text-lg hidden sm:block">🌷 花园小站</div>
        <nav className="flex-1 flex flex-col gap-1 px-2">
          {NAV.filter((n) => !n.adminOnly || user.is_admin).map((n) => (
            <button
              key={n.key}
              onClick={() => setView({ name: n.key } as View)}
              className={`flex items-center gap-2 px-2 sm:px-3 py-2 rounded-lg text-sm transition ${
                activeKey === n.key ? 'bg-white/20 font-medium' : 'hover:bg-white/10'
              }`}
              title={n.label}
            >
              <span className="text-lg">{n.icon}</span>
              <span className="hidden sm:inline">{n.label}</span>
            </button>
          ))}
        </nav>
        <div className="p-2">
          <button
            onClick={logout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm hover:bg-white/10"
          >
            <span>🚪</span>
            <span className="hidden sm:inline">退出登录</span>
          </button>
        </div>
      </aside>

      {/* 主区 */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white/70 backdrop-blur border-b border-garden-100 px-4 py-2 flex items-center gap-3 shrink-0">
          <div className="flex-1 min-w-0">
            <span className="font-semibold text-gray-800">{user.nickname}</span>
            <span className="ml-2 text-xs text-gray-500">ID: {user.id}</span>
            {user.is_admin && (
              <span className="ml-2 text-xs bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">管理员</span>
            )}
          </div>
          <div className="flex items-center gap-4 text-sm">
            <span className="flex items-center gap-1" title="等级">
              <span>⭐</span>
              <span className="font-semibold">{user.level}</span>
              <span className="text-xs text-gray-500">级</span>
            </span>
            <span className="flex items-center gap-1" title="金币">
              <span>🪙</span>
              <span className="font-semibold">{user.coin}</span>
            </span>
            <span className="flex items-center gap-1" title="总收益">
              <span>📈</span>
              <span className="font-semibold">{user.total_earned}</span>
            </span>
            <span className="flex items-center gap-1" title="水滴">
              <span>💧</span>
              <span className="font-semibold">{user.water}</span>
            </span>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto p-4">{children}</main>
      </div>
    </div>
  );
}
