import { useEffect, useState } from "react";
import { catalogCounts } from "../../../shared/overview";
import { api, ApiError } from "../lib/api";
import { Button, Icon, Spinner, ToolArt } from "../components/ui";
import { formatNumber, languageNames, shortDate } from "../lib/data";
import type { HistoryItem, Language, Page, Stats } from "../lib/types";

const tools = [
  { page: "translation", title: "Dịch và đọc", icon: "translate" },
  { page: "live", title: "Live", icon: "live" },
  { page: "voices", title: "Chọn giọng đọc", icon: "mic" },
  { page: "audiobooks", title: "Audio Truyện", icon: "book" },
] as const;

const jobStatus = { PENDING: "Đang chờ", PROCESSING: "Đang xử lý", FAILED: "Thất bại" } as const;

export default function Dashboard({
  history,
  languages,
  navigate,
  openRecording,
  playingJobId,
  loadingHistory,
  historyError,
  reloadHistory,
}: {
  history: HistoryItem[];
  languages: Language[];
  navigate: (page: Page) => void;
  openRecording: (item: HistoryItem) => Promise<void>;
  playingJobId: string | null;
  loadingHistory: boolean;
  historyError: string;
  reloadHistory: () => Promise<void>;
}) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [statsError, setStatsError] = useState("");
  const [statsRequest, setStatsRequest] = useState(0);
  const historyRevision = JSON.stringify(history.map(({ jobId, status, charCount }) => [jobId, status, charCount]));

  const waitingForHistory = loadingHistory && !history.length;

  useEffect(() => {
    if (waitingForHistory) return;
    const controller = new AbortController();
    setStatsError("");
    void api.stats(controller.signal).then((result) => {
      if (!controller.signal.aborted) setStats(result);
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setStatsError(error instanceof ApiError && error.status === 503
        ? "Thống kê tạm chưa sẵn sàng." : "Chưa tải được thống kê.");
    });
    return () => controller.abort();
  }, [historyRevision, waitingForHistory, statsRequest]);

  const showStatsError = !stats && !!statsError;
  const { languages: languageCount } = catalogCounts(languages);
  const metrics = [
    { label: "Bản thu", value: stats?.totalJobs, icon: "headphones" },
    { label: "Ký tự", value: stats?.totalChars, icon: "file" },
    { label: "Ngôn ngữ", value: languageCount, icon: "translate" },
  ];

  return (
    <div className="dashboard page-content">
      <div className="dashboard-tools">
        <section className="featured-tool surface" aria-labelledby="featured-tool-title">
          <div className="featured-copy">
            <h2 id="featured-tool-title">Tạo giọng đọc</h2>
            <Button className="primary-button" onClick={() => navigate("studio")}>
              Tạo bản thu <Icon name="arrow" size={17} />
            </Button>
          </div>
          <div className="record-art"><ToolArt /></div>
        </section>
        <section className="tools-card surface" aria-labelledby="dashboard-tools-title">
          <h2 id="dashboard-tools-title">Công cụ</h2>
          <div className="tool-list">
            {tools.map(({ page, title, icon }) => (
              <Button className="companion-tool" data-tool={page} key={page} onClick={() => navigate(page)}>
                <Icon name={icon} size={22} className="companion-icon" />
                <span>{title}</span>
                <Icon name="chevron-right" size={13} />
              </Button>
            ))}
          </div>
        </section>
      </div>

      <section className="overview-stats surface" aria-label="Thống kê">
        {!stats && !statsError && <span className="sr-only" role="status">Đang tải thống kê…</span>}
        {showStatsError && (
          <div className="dashboard-error">
            <span role="alert">{statsError}</span>
            <Button className="text-button" onClick={() => setStatsRequest((count) => count + 1)}>Thử lại</Button>
          </div>
        )}
        {metrics.slice(showStatsError ? 2 : 0).map(({ label, value, icon }) => (
          <div className="overview-stat" key={label}>
            <Icon name={icon} size={25} className="stat-icon" />
            <div>
              <small>{label}</small>
              <strong>{value === undefined ? "—" : formatNumber(value)}</strong>
            </div>
          </div>
        ))}
      </section>

      <section className="recent-card surface" aria-labelledby="recent-title">
        <header className="section-title">
          <h2 id="recent-title">Bản thu gần đây</h2>
          <Button className="text-button" onClick={() => navigate("library")}>
            Xem tất cả <Icon name="arrow" size={15} />
          </Button>
        </header>
        {history.length ? (
          <ul className="recent-records">
            {history.slice(0, 3).map((item) => {
              const title = item.title || item.text;
              const playable = item.status === "DONE";
              const playing = playingJobId === item.jobId;
              const details = <>
                <span className="recent-play" data-ready={playable}>
                  <Icon name={playable ? (playing ? "pause" : "play") : item.status === "FAILED" ? "alert" : "clock"} size={17} />
                </span>
                <span className="recent-info">
                  <strong title={title}>{title}</strong>
                  <small>{languageNames[item.lang] || item.lang}</small>
                </span>
                {item.status === "DONE"
                  ? <time dateTime={item.createdAt}>{shortDate(item.createdAt)}</time>
                  : <span className="recent-status">{jobStatus[item.status]}</span>}
              </>;
              return (
                <li key={item.jobId}>
                  {playable ? <Button className="recent-row" onClick={() => void openRecording(item)}
                    aria-label={`${playing ? "Tạm dừng" : "Phát"}: ${title}`}>{details}</Button>
                    : <div className="recent-row">{details}</div>}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="recent-empty">
            {loadingHistory ? <div role="status"><Spinner /> Đang tải bản thu…</div>
              : historyError ? <><p>{historyError}</p><Button className="text-button" onClick={() => void reloadHistory()}>Tải lại lịch sử</Button></>
              : <><Icon name="headphones" size={22} /><p>Chưa có bản thu</p></>}
          </div>
        )}
      </section>
    </div>
  );
}
