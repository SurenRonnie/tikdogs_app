export interface Author {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl?: string;
}

export interface FeedVideo {
  id: string;
  caption: string;
  hashtags: string[];
  hlsUrl: string;
  thumbnailUrl?: string;
  durationSec?: number;
  width?: number;
  height?: number;
  stats: { views: number; likes: number; comments: number; shares: number };
  breeds: string[];
  labels: string[];
  dogThought?: string;
  credit?: string;
  createdAt: string;
  author: Author;
  likedByMe: boolean;
  followingAuthor: boolean;
}

export interface FeedPage {
  items: FeedVideo[];
  nextCursor: number | string | null;
}

export interface Me {
  _id: string;
  handle: string;
  displayName: string;
  avatarUrl?: string;
  bio?: string;
  pointsBalance: number;
  counts: { followers: number; following: number; likes: number };
}

export interface CommentItem {
  _id: string;
  text: string;
  createdAt: string;
  user: { _id: string; handle: string; displayName: string; avatarUrl?: string };
}

export interface RewardsSummary {
  balance: number;
  held: number;
  pendingRedemptions: { _id: string; points: number; createdAt: string }[];
  linkedToWebsite: boolean;
  rules: Record<string, number>;
  dailyCap: number;
  minRedeem: number;
}

export interface LedgerEntry {
  _id: string;
  delta: number;
  reason: string;
  status: 'credited' | 'held' | 'reversed';
  createdAt: string;
}
