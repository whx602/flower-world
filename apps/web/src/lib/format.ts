export function formatDuration(ms: number): string {
  if (ms <= 0) return '已完成';
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}时${m}分`;
  if (m > 0) return `${m}分${sec}秒`;
  return `${sec}秒`;
}

export function formatCountdown(ms: number): string {
  if (ms <= 0) return '00:00';
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

export const STAGE_LABEL = ['种子', '生长中', '花苞', '已开放'] as const;

export function stageLabel(stage: number): string {
  return STAGE_LABEL[stage] ?? '未知';
}

export const STAGE_EMOJI = ['🌱', '🌿', '🌼', '🌸'] as const;

export function stageEmoji(stage: number): string {
  return STAGE_EMOJI[stage] ?? '🌼';
}

const FLOWER_EMOJI: Record<string, string> = {
  rose: '🌹',
  tulip: '🌷',
  sunflower: '🌻',
  lily: '🌸',
  orchid: '🪷',
};

export function flowerEmoji(seedId: string): string {
  const lower = seedId.toLowerCase();
  for (const [k, v] of Object.entries(FLOWER_EMOJI)) {
    if (lower.includes(k)) return v;
  }
  return '🌸';
}
