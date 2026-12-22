import assert from "node:assert/strict";
import test from "node:test";
import React, { act } from "react";
import { environment, settle } from "./environment.mjs";

async function mountLive(options, props) {
  const env = await environment(options);
  const { default: LiveVoice } = await env.load("views/LiveVoice.tsx");
  await act(async () => { env.root.render(React.createElement(LiveVoice, props)); await settle(); });
  return env;
}

async function click(element) {
  assert.ok(element, "Không tìm thấy phần tử cần bấm");
  await act(async () => { element.click(); await settle(); });
}

async function type(env, input, value) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(env.win.HTMLTextAreaElement.prototype, "value").set.call(input, value);
    input.dispatchEvent(new env.win.Event("input", { bubbles: true }));
    await settle();
  });
}

test("Live: chế độ, đảo ngôn ngữ, lưu ngữ cảnh và ẩn mô tả dưới nút bắt đầu", async () => {
  const env = await mountLive();
  try {
    assert.doesNotMatch(env.mount.textContent, /Giọng nói được gửi trực tuyến/);
    assert.match(env.mount.querySelector(".live-empty").textContent, /Nói bằng Tiếng Việt/);
    const modes = env.mount.querySelectorAll('.live-segmented [role="tab"]');
    assert.equal(modes.length, 2);
    assert.equal(modes[0].getAttribute("aria-selected"), "true");
    assert.equal(modes[1].textContent, "Trợ lý TTS");
    await click(modes[1]);
    assert.equal(modes[1].getAttribute("aria-selected"), "true");
    assert.match(env.mount.querySelector(".live-language").textContent, /Ngôn ngữ giao tiếp/);
    assert.equal(env.mount.querySelectorAll(".live-pair label").length, 1);
    assert.equal(env.mount.querySelector(".live-swap"), null);
    assert.doesNotMatch(env.mount.textContent, /Trò chuyện song ngữ/);

    const area = env.mount.querySelector(".live-context textarea");
    await type(env, area, "Cuộc họp về sản phẩm mới với HCMUTE");
    const saved = JSON.parse(localStorage.getItem("voxa.live.v1"));
    assert.equal(saved.context, "Cuộc họp về sản phẩm mới với HCMUTE");
    assert.equal(saved.mode, "assistant");
    assert.equal(saved.assistantLang, "vi-VN");
    await click(modes[0]);
    await click(env.mount.querySelector('[aria-label="Đảo ngôn ngữ nói và ngôn ngữ đích"]'));
    const pairText = env.mount.querySelector(".live-pair").textContent;
    assert.match(pairText, /Tiếng Anh/);
    assert.match(pairText, /Tiếng Việt/);
  } finally {
    await act(() => env.root.unmount());
    await env.close();
  }
});

test("Live: chế độ demo không mở phiên và báo cần backend", async () => {
  const env = await mountLive({ demo: true });
  try {
    await click(env.mount.querySelector(".live-start"));
    assert.match(env.mount.querySelector(".live-error").textContent, /chế độ demo/);
  } finally {
    await act(() => env.root.unmount());
    await env.close();
  }
});

test("Live: thiếu quyền micro báo lỗi rõ và có nút thử lại", async () => {
  const env = await mountLive();
  try {
    await click(env.mount.querySelector(".live-start"));
    const error = env.mount.querySelector(".live-error");
    assert.ok(error);
    assert.match(error.textContent, /micro/);
    assert.ok(error.querySelector(".text-button"));
    assert.equal(env.mount.querySelector(".live-start").disabled, false);
  } finally {
    await act(() => env.root.unmount());
    await env.close();
  }
});

test("Trợ lý giữ quả cầu và chuyển bản thu sang trình phát chung", async () => {
  let socket;
  const names = ["isSecureContext", "AudioContext", "WebSocket"];
  const original = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, "isSecureContext", { value: true, configurable: true });
  globalThis.AudioContext = class {
    audioWorklet = { addModule: async () => {} };
    async resume() {}
    async close() {}
  };
  globalThis.WebSocket = class {
    readyState = 1;
    constructor() { socket = this; }
    send() {}
    close() {}
    emit(event) { this.onmessage({ data: JSON.stringify(event) }); }
  };
  const loaded = [];
  const env = await mountLive(undefined, { showRecording: item => loaded.push(item) });
  try {
    Object.defineProperty(env.win.navigator, "mediaDevices", {
      value: { getUserMedia: () => new Promise(() => {}) }, configurable: true,
    });
    await click(env.mount.querySelectorAll('[role="tab"]')[1]);
    assert.ok(env.mount.querySelector(".live-stage .live-orb"));
    await click(env.mount.querySelector(".live-start"));
    assert.ok(socket);
    const record = { type: "speech", jobId: "track-1", text: "Xin chào", lang: "vi-VN", provider: "gemini", voice: "Kore", voiceName: "Kore" };
    await act(async () => {
      socket.emit({ type: "ready", mode: "assistant", sourceLang: "vi-VN", targetLang: "vi-VN", remainingSeconds: 30 });
      socket.emit({ type: "transcript", turnId: "t1", role: "user", text: "Tạo bản thu", final: true });
      socket.emit({ type: "transcript", turnId: "t1", role: "assistant", text: "Mình đã nhận yêu cầu.", final: true });
      socket.emit({ ...record, status: "accepted" });
    });
    assert.equal(env.mount.querySelectorAll(".live-chat li.live-turn").length, 2);
    assert.match(env.mount.querySelector(".live-chat .live-notice").textContent, /Đang tạo bản thu/);
    const list = env.mount.querySelector(".live-turns");
    Object.defineProperty(list, "scrollHeight", { value: 900, configurable: true });
    Object.defineProperty(list, "clientHeight", { value: 300, configurable: true });
    const scrollTo = top => act(async () => { list.scrollTop = top; list.dispatchEvent(new env.win.Event("scroll")); });
    const say = id => act(async () => { socket.emit({ type: "transcript", turnId: id, role: "user", text: "Tiếp", final: true }); });
    await scrollTo(120);
    await say("t2");
    assert.equal(list.scrollTop, 120, "Đang đọc lại lời thoại cũ thì không bị kéo xuống");
    await scrollTo(600);
    await say("t3");
    assert.equal(list.scrollTop, 900);
    const done = { ...record, status: "DONE", audioUrl: "https://audio.test/track.mp3" };
    await act(async () => {
      socket.emit(done);
      socket.emit(done);
    });
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].audioUrl, done.audioUrl);
    assert.equal(loaded[0].provider, "gemini");
    assert.equal(env.mount.querySelector("audio"), null);
    assert.equal(env.mount.querySelector(".live-chat .live-notice"), null);
  } finally {
    await act(() => env.root.unmount());
    await env.close();
    names.forEach((name, i) => original[i] ? Object.defineProperty(globalThis, name, original[i]) : delete globalThis[name]);
  }
});
