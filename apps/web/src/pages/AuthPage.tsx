import { useState, type FormEvent } from 'react';
import { useStore } from '../store';
import { ApiError } from '../api';
import { Button, Card } from '../components/ui';

export function AuthPage() {
  const login = useStore((s) => s.login);
  const register = useStore((s) => s.register);
  const toast = useStore((s) => s.toast);

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [id, setId] = useState('');
  const [nickname, setNickname] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      if (mode === 'login') {
        await login(id.trim(), password);
        toast('欢迎回来！', 'success');
      } else {
        await register(nickname.trim(), password);
        toast('注册成功，欢迎加入花园小站！', 'success');
      }
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '操作失败，请重试', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full flex items-center justify-center p-4">
      <Card className="w-full max-w-sm p-6">
        <div className="text-center mb-6">
          <div className="text-4xl mb-2">🌷</div>
          <h1 className="text-2xl font-bold text-garden-700">花园小站</h1>
          <p className="text-sm text-gray-500 mt-1">和好友一起种花的小天地</p>
        </div>

        <div className="flex rounded-lg bg-garden-50 p-1 mb-5">
          <button
            className={`flex-1 py-1.5 rounded-md text-sm font-medium transition ${
              mode === 'login' ? 'bg-white shadow text-garden-700' : 'text-gray-500'
            }`}
            onClick={() => setMode('login')}
          >
            登录
          </button>
          <button
            className={`flex-1 py-1.5 rounded-md text-sm font-medium transition ${
              mode === 'register' ? 'bg-white shadow text-garden-700' : 'text-gray-500'
            }`}
            onClick={() => setMode('register')}
          >
            注册
          </button>
        </div>

        <form onSubmit={submit} className="flex flex-col gap-3">
          {mode === 'login' ? (
            <input
              className="border border-garden-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-garden-300"
              placeholder="玩家 ID（8 位）"
              value={id}
              onChange={(e) => setId(e.target.value)}
              autoComplete="username"
            />
          ) : (
            <input
              className="border border-garden-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-garden-300"
              placeholder="昵称（1-20 字）"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              maxLength={20}
            />
          )}
          <input
            className="border border-garden-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-garden-300"
            placeholder="密码（6-72 位）"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          />
          <Button type="submit" disabled={busy}>
            {busy ? '请稍候…' : mode === 'login' ? '登录' : '注册并开始种花'}
          </Button>
        </form>

        <p className="text-xs text-gray-400 mt-4 text-center">
          {mode === 'login'
            ? '没有账号？切到「注册」生成你的专属 ID'
            : '注册后将自动生成 8 位玩家 ID，请务必记住'}
        </p>
      </Card>
    </div>
  );
}
