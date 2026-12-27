import { ArrowRight, CirclePlay, Eye, MapPin, ThumbsUp, type LucideIcon } from 'lucide-react';
import type { QuickReply } from '@/types/quick-replies';

export const REPLY_ICONS: Record<QuickReply, LucideIcon> = { 'Sounds good': ThumbsUp, 'What’s next?': ArrowRight, 'Show me': Eye, 'Where are we?': MapPin, 'Go ahead': CirclePlay };
