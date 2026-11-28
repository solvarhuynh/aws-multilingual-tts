import assert from "node:assert/strict";
import test from "node:test";
import React, { act } from "react";
import { environment, recording, settle } from "./environment.mjs";

test("Dashboard dùng GET /stats: tải, rỗng, dữ liệu thật và lỗi 503", async (suite) => {
  const env = await environment();
  const { api, ApiError } = await env.load("lib/api.ts");
  const { default: Dashboard } = await env.load("views/Dashboard.tsx");
  const props = {
    history: [], languages: [], navigate: () => {}, openRecording: async () => {}, playingJobId: null,
    loadingHistory: false, historyError: "", reloadHistory: async () => {},
  };
  let revision = 0;
  const values = () => [...env.mount.querySelectorAll(".overview-stat strong")].map(item => item.textContent);
  const render = async (history = [], overrides = {}, remount = true) => act(async () => {
    if (remount) revision++;
    env.root.render(React.createElement(Dashboard, { ...props, history, key: revision, ...overrides }));
    await settle();
  });
  try {
    await suite.test("đang tải và bucket chưa có job", async () => {
      let resolve;
      api.stats = () => new Promise(done => { resolve = done; });
      await render();
      assert.match(env.mount.querySelector('[role="status"]').textContent, /Đang tải thống kê/);
      assert.deepEqual(values().slice(0, 2), ["—", "—"]);
      await act(async () => { resolve({ totalJobs: 0, totalChars: 0, byLang: {}, cacheHits: 0 }); await settle(); });
      assert.deepEqual(values().slice(0, 2), ["0", "0"]);
      assert.match(env.mount.textContent, /Chưa có bản thu/);
    });
    await suite.test("hiển thị số thật từ API, không dùng độ dài trang lịch sử đã tải", async () => {
      api.stats = async () => ({ totalJobs: 123, totalChars: 4567, byLang: { "vi-VN": 123 }, cacheHits: 0 });
      await render([recording()]);
      assert.deepEqual(values().slice(0, 2), ["123", "4.567"]);
    });
    await suite.test("503 giữ các mục khác dùng được và cho tải lại thống kê", async () => {
      let calls = 0;
      api.stats = async () => {
        if (++calls === 1) throw new ApiError("Scan cap", "STATS_UNAVAILABLE", 503);
        return { totalJobs: 5, totalChars: 80, byLang: { "vi-VN": 5 }, cacheHits: 0 };
      };
      await render();
      assert.match(env.mount.querySelector('[role="alert"]').textContent, /Thống kê tạm chưa sẵn sàng/);
      assert.ok(env.mount.textContent.includes("Tạo bản thu"));
      await act(async () => { env.mount.querySelector(".dashboard-error button").click(); await settle(); });
      assert.equal(calls, 2);
      assert.deepEqual(values().slice(0, 2), ["5", "80"]);
      assert.equal(env.mount.querySelector('[role="alert"]'), null);
    });
    await suite.test("đồng bộ lịch sử giữ số liệu và bỏ qua thay đổi link phát", async () => {
      let calls = 0;
      let reject;
      api.stats = async () => {
        if (++calls === 1) return { totalJobs: 39, totalChars: 27001, byLang: {}, cacheHits: 0 };
        return new Promise((_, fail) => { reject = fail; });
      };
      const item = recording();
      await render([item]);
      assert.deepEqual(values().slice(0, 2), ["39", "27.001"]);
      await render([{ ...item, audioUrl: "https://audio.test/renewed.mp3" }], {}, false);
      assert.equal(calls, 1);
      await render([recording("two"), item], {}, false);
      assert.equal(calls, 2);
      assert.deepEqual(values().slice(0, 2), ["39", "27.001"]);
      await act(async () => { reject(new Error("Offline")); await settle(); });
      assert.deepEqual(values().slice(0, 2), ["39", "27.001"]);
    });
    await suite.test("gộp công cụ, đếm ngôn ngữ khả dụng và chỉ phát bản thu đã xong", async () => {
      api.stats = async () => ({ totalJobs: 2, totalChars: 34, byLang: {}, cacheHits: 0 });
      const jobs = [recording(), { ...recording("pending"), text: "Chưa có âm thanh", status: "PROCESSING", audioUrl: null }];
      const selected = [];
      await render(jobs, {
        languages: [
          { lang: "vi-VN", provider: "azure", voices: [{ id: "Linh" }] },
          { lang: "vi-VN", provider: "gemini", voices: [{ id: "Kore" }] },
          { lang: "fr-FR", provider: "gemini", voices: [{ id: "Kore" }], available: false },
          { lang: "en-US", provider: "polly", voices: [{ id: "Joanna" }] },
          { lang: "ja-JP", provider: "vieneu", voices: [] },
        ],
        openRecording: async (item) => { selected.push(item.jobId); },
        navigate: (page) => { selected.push(page); },
      });
      assert.equal(values()[2], "2");
      assert.equal(env.mount.querySelectorAll(".tools-card button").length, 3);
      assert.match(env.mount.querySelector(".recent-records").textContent, /Đang xử lý/);
      assert.equal(env.mount.querySelectorAll(".recent-records button").length, 1);
      await act(async () => {
        env.mount.querySelector(".recent-records button").click();
        env.mount.querySelector(".tools-card button:last-child").click();
      });
      assert.deepEqual(selected, ["one", "audiobooks"]);
    });
  } finally {
    await act(() => env.root.unmount());
    await env.close();
  }
});
