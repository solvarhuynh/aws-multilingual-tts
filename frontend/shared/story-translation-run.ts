import type { createStoryClient } from './story-client';
import type { StoryChapter, StoryProject } from './story';
import { currentStoryTranslation, type ApprovedTranslation, type TranslationProgress } from './story-translation';

type TranslationApi = ReturnType<typeof createStoryClient>['storyTranslationApi'];
export type StoryTranslationStep = { chapter: StoryChapter; planId: string | null; completed: number; total: number };

export async function translateStoryChapter(api: TranslationApi, chapter: StoryChapter, targetLang: string,
  signal: AbortSignal, onProgress?: (done: number, total: number) => void,
  onPlan?: (planId: string) => void): Promise<ApprovedTranslation> {
  const check = () => { if (signal.aborted) throw new Error('Đã dừng dịch.'); };
  check();
  const previous = await api.approvedOrNull(chapter, signal);
  check();
  const saved = currentStoryTranslation(previous, chapter, targetLang);
  if (saved) return saved;

  const plan = await api.create(chapter, targetLang, signal);
  check();
  onPlan?.(plan.planId);
  const done = (state: TranslationProgress) => (state.counts.DONE ?? 0) + (state.counts.EDITED ?? 0);
  let state = await api.progress(chapter, plan.planId, signal);
  check();
  if (state.status === 'DRAFT') state = await api.action(chapter, plan.planId, 'start', signal);
  else if (['PAUSED', 'BLOCKED_QUOTA'].includes(state.status) ||
      (state.status === 'NEEDS_ATTENTION' && state.counts.BLOCKED_QUOTA && !state.counts.UNCERTAIN))
    state = await api.action(chapter, plan.planId, 'resume', signal);
  else if (state.status === 'NEEDS_ATTENTION' && !state.counts.UNCERTAIN && state.failedIndex != null)
    state = await api.retry(chapter, plan.planId, state.failedIndex, signal);

  let idleTicks = 0;
  while (state.status === 'RUNNING') {
    check();
    const count = done(state);
    onProgress?.(count, state.total);
    state = await api.action(chapter, plan.planId, 'tick', signal);
    if (state.status === 'RUNNING' && done(state) === count) {
      if (++idleTicks >= 30) throw new Error('Chương đang được dịch ở phiên khác. Hãy thử lại sau.');
      await new Promise(resolve => setTimeout(resolve, 750));
    } else idleTicks = 0;
  }
  check();
  if (state.status !== 'READY_FOR_REVIEW' && done(state) !== state.total) {
    if (state.counts.UNCERTAIN) throw new Error('Có phần chưa xác định được kết quả dịch. Cần đối soát trước khi gửi lại.');
    if (state.counts.BLOCKED_QUOTA) throw new Error('Đã hết hạn mức dịch. Hãy thử lại khi hạn mức được cấp lại.');
    throw new Error(`Chưa dịch xong chương ${chapter.chapterNumber}${state.problemCode ? ` (${state.problemCode})` : ''}. Hãy thử lại.`);
  }
  onProgress?.(state.total, state.total);
  return api.approve(chapter, plan.planId, previous?.version ?? 0, signal);
}

export async function translateStoryChapters(api: TranslationApi, project: StoryProject, chapters: StoryChapter[],
  signal: AbortSignal, onStep: (step: StoryTranslationStep) => void): Promise<number> {
  const chosen = chapters.filter(item => item.contentRevision && item.sourceLang !== project.targetLang);
  let completed = 0;
  for (const chapter of chosen) {
    onStep({ chapter, planId: null, completed, total: chosen.length });
    await translateStoryChapter(api, chapter, project.targetLang, signal, undefined,
      planId => onStep({ chapter, planId, completed, total: chosen.length }));
    completed++;
  }
  return completed;
}
