import { useEffect, useState } from 'react';

interface FlowerIconProps {
  src?: string | null;
  fallback: string;
  className?: string;
  alt?: string;
}

/** 花朵图标：加载失败时回退为 emoji，避免占位素材缺失导致破图。 */
export function FlowerIcon({ src, fallback, className, alt }: FlowerIconProps) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  if (!src || failed) {
    return (
      <span className={className} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
        {fallback}
      </span>
    );
  }
  return (
    <img
      src={src}
      className={className}
      alt={alt ?? ''}
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}
