import assert from "node:assert/strict";
import test from "node:test";
import React, { act } from "react";
import { environment, recording, settle } from "./environment.mjs";

const click = async (element) => {
  assert.ok(element, "Không tìm thấy phần tử cần bấm");
  await act(async () => { element.click(); await settle(); });
};

test("Audio Truyện: mở sâu hơn thì về đầu trang, quay lại thì về chỗ đang xem", async () => {
  const env = await environment();
  const { storyApi } = await env.load("lib/story-api.ts");
  const { default: Audiobooks } = await env.load("views/Audiobooks.tsx");
  const book = { projectId: "c".repeat(32), title: "Truyện dài", sourceLang: "vi-VN", targetLang: "vi-VN", chapterCount: 1 };
  storyApi.projects = async () => [book];
  storyApi.project = async () => book;
  storyApi.chapters = async () => [];
  try {
    await act(async () => { env.root.render(React.createElement("main", { className: "route-view" }, React.createElement(Audiobooks))); await settle(); });
    const page = env.mount.querySelector(".route-view");
    page.scrollTop = 420;
    page.dispatchEvent(new env.win.Event("scroll"));
    await click(env.mount.querySelector(".story-book"));
    assert.ok(env.mount.querySelector(".story-book-heading"));
    assert.equal(page.scrollTop, 0);
    await click(env.mount.querySelector(".story-detail-nav button"));
    assert.equal(page.scrollTop, 420);
  } finally { await act(async () => { env.root.unmount(); }); await env.close(); }
});

test("Bản thu: số đếm còn trang sau, khóa xóa khi đang xử lý, lỗi tải không báo trống, bấm lại mục thì về đầu trang", async () => {
  const env = await environment();
  const { api } = await env.load("lib/api.ts");
  const { default: App } = await env.load("App.tsx");
  api.voices = async () => [{ lang: "vi-VN", voices: [{ id: "Linh", gender: "F" }], provider: "azure", engine: null }];
  api.stats = async () => ({ totalJobs: 1, totalChars: 17, byLang: {}, cacheHits: 0 });
  let failing = true;
  api.history = async () => {
    if (failing) throw new Error("Mất kết nối.");
    return { items: [recording("xong"), { ...recording("cho"), status: "PROCESSING", audioUrl: null }], nextCursor: "tiep" };
  };
  try {
    await act(async () => { env.root.render(React.createElement(App)); await settle(); });
    const library = () => env.mount.querySelector('.sidebar a[href="#library"]');
    await click(library());
    assert.match(env.mount.querySelector(".history-panel").textContent, /Mất kết nối/);
    assert.equal(env.mount.querySelector(".empty-state"), null);
    failing = false;
    await click(env.mount.querySelector('[aria-label="Làm mới lịch sử"]'));
    const remove = [...env.mount.querySelectorAll(".delete-record")];
    assert.deepEqual(remove.map(button => button.disabled), [false, true]);
    assert.equal(env.mount.querySelector(".nav-count").textContent, "2+");
    const moves = [];
    env.mount.querySelector("#main-content").scrollTo = value => moves.push(value.top);
    await click(library());
    assert.deepEqual(moves, [0]);
  } finally { await act(async () => { env.root.unmount(); }); await env.close(); }
});
