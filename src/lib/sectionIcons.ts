import React from 'react';
import {
  BookOpen,
  Code2,
  Crown,
  Flame,
  Gamepad2,
  Gift,
  Globe,
  KeyRound,
  Layers,
  Play,
  Shield,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Star,
  Trophy,
  Tv,
  Zap,
} from 'lucide-react';

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  layers: Layers,
  sparkles: Sparkles,
  shield: Shield,
  play: Play,
  keyround: KeyRound,
  globe: Globe,
  zap: Zap,
  gift: Gift,
  gamepad: Gamepad2,
  shoppingbag: ShoppingBag,
  star: Star,
  trophy: Trophy,
  bookopen: BookOpen,
  smartphone: Smartphone,
  flame: Flame,
  crown: Crown,
  tv: Tv,
  code: Code2,
};

export function getSectionIconComponent(
  iconName?: string,
): React.ComponentType<{ className?: string }> {
  const key = String(iconName || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return ICON_MAP[key] || Sparkles;
}
