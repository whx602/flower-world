import { useEffect } from 'react';
import { useStore } from './store';
import { Layout } from './components/Layout';
import { Spinner, ToastContainer } from './components/ui';
import { AuthPage } from './pages/AuthPage';
import { GardenPage } from './pages/GardenPage';
import { ShopPage } from './pages/ShopPage';
import { BagPage } from './pages/BagPage';
import { ShelfPage } from './pages/ShelfPage';
import { AlbumPage } from './pages/AlbumPage';
import { FriendsPage } from './pages/FriendsPage';
import { FriendHomePage } from './pages/FriendHomePage';
import { AdminPage } from './pages/AdminPage';

export default function App() {
  const initialized = useStore((s) => s.initialized);
  const user = useStore((s) => s.user);
  const view = useStore((s) => s.view);
  const init = useStore((s) => s.init);
  const refreshMe = useStore((s) => s.refreshMe);

  useEffect(() => {
    void init();
  }, [init]);

  // 定期刷新个人资料（水滴懒恢复、等级），30 秒一次。
  useEffect(() => {
    if (!user) return;
    const t = setInterval(() => void refreshMe().catch(() => {}), 30000);
    return () => clearInterval(t);
  }, [user, refreshMe]);

  if (!initialized) {
    return (
      <div className="h-full">
        <Spinner />
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthPage />
        <ToastContainer />
      </>
    );
  }

  return (
    <Layout>
      {view.name === 'garden' && <GardenPage />}
      {view.name === 'shop' && <ShopPage />}
      {view.name === 'bag' && <BagPage />}
      {view.name === 'shelf' && <ShelfPage />}
      {view.name === 'album' && <AlbumPage />}
      {view.name === 'friends' && <FriendsPage />}
      {view.name === 'friend' && <FriendHomePage userId={view.userId} />}
      {view.name === 'admin' && <AdminPage />}
      <ToastContainer />
    </Layout>
  );
}
