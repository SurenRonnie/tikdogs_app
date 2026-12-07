import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { api } from './api';
import type { CommentItem, FeedPage, FeedVideo, LedgerEntry, Me, RewardsSummary } from './types';

export type FeedTab = 'for-you' | 'following';

export function useFeed(tab: FeedTab) {
  return useInfiniteQuery({
    queryKey: ['feed', tab],
    initialPageParam: null as FeedPage['nextCursor'],
    queryFn: async ({ pageParam }) =>
      (await api.get<FeedPage>(`/feed/${tab}`, { params: pageParam != null ? { cursor: pageParam } : {} })).data,
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** Patch one video everywhere it appears in cached feeds (optimistic UI) */
function patchVideo(qc: ReturnType<typeof useQueryClient>, id: string, fn: (v: FeedVideo) => FeedVideo) {
  qc.setQueriesData<InfiniteData<FeedPage>>({ queryKey: ['feed'] }, (data) =>
    data && {
      ...data,
      pages: data.pages.map((p) => ({ ...p, items: p.items.map((v) => (v.id === id ? fn(v) : v)) })),
    }
  );
}

export function useToggleLike() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, like }: { id: string; like: boolean }) =>
      like ? api.post(`/videos/${id}/like`) : api.delete(`/videos/${id}/like`),
    onMutate: ({ id, like }) =>
      patchVideo(qc, id, (v) =>
        v.likedByMe === like ? v : { ...v, likedByMe: like, stats: { ...v.stats, likes: v.stats.likes + (like ? 1 : -1) } }
      ),
    onError: (_e, { id, like }) =>
      patchVideo(qc, id, (v) => ({ ...v, likedByMe: !like, stats: { ...v.stats, likes: v.stats.likes + (like ? -1 : 1) } })),
  });
}

export function useToggleFollow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, follow }: { userId: string; follow: boolean }) =>
      follow ? api.post(`/users/${userId}/follow`) : api.delete(`/users/${userId}/follow`),
    onMutate: ({ userId, follow }) =>
      qc.setQueriesData<InfiniteData<FeedPage>>({ queryKey: ['feed'] }, (data) =>
        data && {
          ...data,
          pages: data.pages.map((p) => ({
            ...p,
            items: p.items.map((v) => (v.author.id === userId ? { ...v, followingAuthor: follow } : v)),
          })),
        }
      ),
  });
}

export function useComments(videoId: string | null) {
  return useQuery({
    queryKey: ['comments', videoId],
    enabled: !!videoId,
    queryFn: async () => (await api.get<CommentItem[]>(`/videos/${videoId}/comments`)).data,
  });
}

export function useAddComment(videoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (text: string) => (await api.post<CommentItem>(`/videos/${videoId}/comments`, { text })).data,
    onSuccess: (c) => {
      qc.setQueryData<CommentItem[]>(['comments', videoId], (old) => [c, ...(old ?? [])]);
      patchVideo(qc, videoId, (v) => ({ ...v, stats: { ...v.stats, comments: v.stats.comments + 1 } }));
    },
  });
}

export function useMe() {
  return useQuery({ queryKey: ['me'], queryFn: async () => (await api.get<Me>('/auth/me')).data });
}

export function useRewards() {
  return useQuery({
    queryKey: ['rewards'],
    queryFn: async () => (await api.get<RewardsSummary>('/rewards/summary')).data,
  });
}

export function useLedger() {
  return useQuery({
    queryKey: ['ledger'],
    queryFn: async () => (await api.get<LedgerEntry[]>('/rewards/history')).data,
  });
}

export function reportView(id: string, watchedSec: number) {
  api.post(`/videos/${id}/view`, { watchedSec: Math.min(600, Math.round(watchedSec)) }).catch(() => {});
}

export function useAiStatus() {
  return useQuery({
    queryKey: ["ai-status"],
    staleTime: 5 * 60_000,
    queryFn: async () => (await api.get<{ enabled: boolean }>("/ai/status")).data,
  });
}

export function useAiSearch(q: string) {
  return useQuery({
    queryKey: ["ai-search", q],
    enabled: q.trim().length > 1,
    queryFn: async () => (await api.get<{ mode: "ai" | "text"; items: FeedVideo[] }>("/ai/search", { params: { q } })).data,
  });
}

export function useReport() {
  return useMutation({
    mutationFn: async ({ videoId, reason }: { videoId: string; reason: string }) =>
      api.post(`/videos/${videoId}/report`, { reason }),
  });
}

export function useBlockUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) => api.post(`/users/${userId}/block`),
    onSuccess: (_d, userId) => {
      // Drop the blocked author from cached feeds immediately
      qc.setQueriesData<InfiniteData<FeedPage>>({ queryKey: ["feed"] }, (data) =>
        data && { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.filter((v) => v.author.id !== userId) })) }
      );
    },
  });
}

/** Human message for API errors */
export function apiError(e: any, fallback = "Something went wrong") {
  const code = e?.response?.data?.error;
  const map: Record<string, string> = {
    ai_not_configured: "AI features are being set up — try again soon 🐾",
    ai_unavailable: "Our AI is taking a nap. Try again in a moment.",
    daily_limit: "You reached today’s limit. Come back tomorrow!",
    comment_blocked: "That comment breaks our community rules 🐶",
  };
  return map[code] ?? (e?.response ? fallback : "Can’t reach the server. Check your connection.");
}
