import {
  Activity,
  Baby,
  Battery,
  Bed,
  Brain,
  Calendar,
  Clock,
  Cloud,
  CloudRain,
  Coins,
  Droplet,
  Eye,
  Flame,
  Frown,
  Gem,
  Heart,
  Home,
  Key,
  MapPin,
  Moon,
  Shirt,
  Shield,
  Smile,
  Sparkles,
  Star,
  Sun,
  Sword,
  Target,
  Utensils,
  Users,
  Wallet,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { CSSProperties } from 'react';

/** Icon key → lucide icon. Keys are stored on TrackField.icon (see STAT_ICONS in lib/stats.ts). */
export const STAT_ICON_MAP: Record<string, LucideIcon> = {
  heart: Heart,
  flame: Flame,
  sparkles: Sparkles,
  shield: Shield,
  smile: Smile,
  frown: Frown,
  users: Users,
  baby: Baby,
  wallet: Wallet,
  coins: Coins,
  calendar: Calendar,
  clock: Clock,
  cloud: Cloud,
  'cloud-rain': CloudRain,
  sun: Sun,
  moon: Moon,
  'map-pin': MapPin,
  shirt: Shirt,
  star: Star,
  sword: Sword,
  brain: Brain,
  eye: Eye,
  droplet: Droplet,
  battery: Battery,
  bed: Bed,
  utensils: Utensils,
  activity: Activity,
  target: Target,
  zap: Zap,
  gem: Gem,
  home: Home,
  key: Key,
};

export const STAT_ICON_KEYS = Object.keys(STAT_ICON_MAP);

export function StatIcon({
  name,
  size = 14,
  className,
  style,
}: {
  name: string;
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const Icon = STAT_ICON_MAP[name] ?? Sparkles;
  return <Icon size={size} className={className} style={style} aria-hidden />;
}
