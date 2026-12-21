import type { LiveSpeech } from "./live";

type ReadyRecording = Pick<LiveSpeech, "jobId" | "text" | "lang" | "voice" | "provider"> & {
  status: "DONE";
  audioUrl: string;
  createdAt: string;
  charCount: number;
};

type SavedRecording = Omit<ReadyRecording, "status" | "audioUrl" | "provider"> & {
  status: string;
  provider?: string | null;
  audioUrl: string | null;
};

type Update = { message: string; ready?: ReadyRecording };

export class LiveRecordings {
  private readonly pending = new Map<string, string>();

  accept(item: LiveSpeech): Update | undefined {
    const createdAt = this.pending.get(item.jobId);
    if (item.status === "accepted") {
      if (!createdAt && item.message) return;
      if (!createdAt) this.pending.set(item.jobId, new Date().toISOString());
      return { message: item.message ?? "Đang tạo bản thu…" };
    }
    if (!createdAt) return;
    this.pending.delete(item.jobId);
    return item.status === "DONE" && item.audioUrl
      ? { message: "", ready: { ...item, status: "DONE", audioUrl: item.audioUrl, createdAt, charCount: item.text.length } }
      : { message: item.message ?? "Chưa tạo được bản thu." };
  }

  status(update: { jobId: string; message: string } | undefined, history: SavedRecording[]): string {
    if (!update) return "";
    const stored = history.find(item => item.jobId === update.jobId);
    if (stored?.status === "DONE" && stored.audioUrl) return "";
    return stored?.status === "FAILED" ? "Chưa tạo được bản thu." : update.message;
  }

  recover(history: SavedRecording[]): ReadyRecording | undefined {
    let ready: ReadyRecording | undefined;
    for (const item of history) {
      if (!this.pending.has(item.jobId)) continue;
      if (item.status === "DONE" && item.audioUrl) {
        this.pending.delete(item.jobId);
        ready ??= { ...item, status: "DONE", audioUrl: item.audioUrl, provider: item.provider ?? "gemini" };
      } else if (item.status === "FAILED") {
        this.pending.delete(item.jobId);
      }
    }
    return ready;
  }
}
