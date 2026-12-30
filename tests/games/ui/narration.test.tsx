// @vitest-environment jsdom
/** Spoken narration: what is read, what must never be, and how failures show. */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MatchBoard } from "@/components/games/werewolf/match-board";
import { readEnvelope, type UiEvent } from "@/lib/game-ui/envelope";
import { eventEntry } from "@/lib/game-ui/labels";
import { chineseVoices, narrationLine } from "@/lib/game-ui/narration";
import { createNarrator, type NarratorStatus } from "@/lib/game-ui/narrator";
import { envelope } from "./envelope";
import { installFetchStub } from "./harness";

const SEATS = [0, 1, 2, 3, 4, 5];
const ZH = { lang: "zh-CN", localService: true, name: "zh" };
const EN = { lang: "en-US", localService: true, name: "en" };

class FakeUtterance {
  voice: { lang: string } | null = null;
  lang = "";
  pitch = 1;
  rate = 1;
  volume = 1;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly text: string) {}
}

function installSpeech(voices: unknown[] = [ZH], behaviour: "auto" | "manual" | "error" = "auto") {
  const spoken: FakeUtterance[] = [];
  const synth = {
    getVoices: () => voices,
    speak: vi.fn((u: FakeUtterance) => {
      if (u.volume === 0) return;
      spoken.push(u);
      if (behaviour === "manual") return;
      queueMicrotask(() => {
        if (behaviour === "error") return u.onerror?.();
        u.onstart?.();
        u.onend?.();
      });
    }),
    cancel: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  vi.stubGlobal("speechSynthesis", synth);
  vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
  return { spoken, synth, texts: () => spoken.map((u) => u.text) };
}

const say = (event: UiEvent, humanSeat = 0) => {
  const entry = eventEntry(event, humanSeat, SEATS);
  return entry === null ? null : narrationLine(entry, humanSeat, SEATS);
};
const line = (text: string) => ({ key: text, text, speaker: null, kind: "phase" as const });

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("narration lines", () => {
  it("reads phases, eliminations, AI speeches and the result", () => {
    expect(say({ type: "PHASE", round: 2, phase: "NIGHT" })?.text).toBe("第2夜，天黑请闭眼。");
    expect(say({ type: "ELIMINATION", record: { round: 1, kind: "NIGHT_KILL", seat: 2 } })?.text).toBe(
      "昨天夜里，3号慢慢离场了。",
    );
    expect(say({ type: "ELIMINATION", record: { round: 1, kind: "DAY_EXILE", seat: 0 } })?.text).toBe("你被投票离场。");
    // A colon inside the speech survives.
    expect(say({ type: "SPEECH", record: { round: 1, seat: 1, text: "我想说：再看看。" } })).toMatchObject({
      text: "2号阿橙说：我想说：再看看。",
      speaker: 0,
    });
    expect(say({ type: "SPEECH", record: { round: 1, seat: 1, text: null } })?.text).toBe("2号阿橙跳过发言。");
    expect(say({ type: "GAME_OVER", winner: "WOLF", reason: "WOLVES_MAJORITY" })?.text).toContain("狼人胜利");
  });

  it("stays silent for the player's own speech and for single votes", () => {
    expect(say({ type: "SPEECH", record: { round: 1, seat: 0, text: "我的话" } })).toBeNull();
    expect(say({ type: "VOTE", record: { round: 1, seat: 1, target: 2 } })).toBeNull();
  });

  it("prefers on-device Mandarin and ignores other languages", () => {
    const online = { lang: "zh-CN", localService: false };
    const cantonese = { lang: "zh-HK", localService: true };
    const android = { lang: "zh_CN", localService: true };
    expect(chineseVoices([EN, online, cantonese, android])).toEqual([android, online, cantonese]);
  });
});

describe("narrator", () => {
  const make = () => {
    const statuses: NarratorStatus[] = [];
    return { statuses, narrator: createNarrator(window, (s) => statuses.push(s)) };
  };

  it("waits for the first tap, then speaks one line at a time", () => {
    const { spoken, texts } = installSpeech([ZH], "manual");
    const { narrator } = make();
    narrator.enqueue([line("一"), line("二")]);
    expect(texts()).toEqual([]);
    narrator.unlock();
    expect(texts()).toEqual(["一"]);
    spoken[0].onstart?.();
    spoken[0].onend?.();
    expect(texts()).toEqual(["一", "二"]);
  });

  it("reports a missing Chinese voice, a missing API and an engine error", async () => {
    installSpeech([EN]);
    const noVoice = make();
    noVoice.narrator.enqueue([line("一")]);
    noVoice.narrator.unlock();
    expect(noVoice.statuses).toEqual(["no-voice"]);

    installSpeech([ZH], "error");
    const failing = make();
    failing.narrator.enqueue([line("一")]);
    failing.narrator.unlock();
    await waitFor(() => expect(failing.statuses).toEqual(["failed"]));

    vi.stubGlobal("speechSynthesis", undefined);
    expect(make().statuses).toEqual(["unsupported"]);
  });

  it("moves on when an utterance never starts", () => {
    vi.useFakeTimers();
    const { texts } = installSpeech([ZH], "manual");
    const { narrator, statuses } = make();
    narrator.enqueue([line("一"), line("二")]);
    narrator.unlock();
    vi.advanceTimersByTime(5_000);
    expect(statuses).toEqual(["failed"]);
    expect(texts()).toEqual(["一", "二"]);
  });

  it("drops the queue and stops the voice when cleared", () => {
    const { spoken, synth, texts } = installSpeech([ZH], "manual");
    const { narrator } = make();
    narrator.enqueue([line("一"), line("二")]);
    narrator.unlock();
    narrator.clear();
    expect(synth.cancel).toHaveBeenCalled();
    spoken[0].onend?.(); // a late event from the cancelled utterance
    expect(texts()).toEqual(["一"]);
  });
});

describe("match board sound", () => {
  const SESSION = "11111111-1111-4111-8111-111111111111";
  const NIGHT: UiEvent = { type: "PHASE", round: 1, phase: "NIGHT" };

  function mount(options: Parameters<typeof envelope>[0], after?: Parameters<typeof envelope>[0]) {
    const raw = envelope({ sessionId: SESSION, ...options });
    installFetchStub((call) => {
      if (call.method === "GET") return { body: raw };
      if (call.path.endsWith("/actions") && after) {
        return { body: { ...envelope({ sessionId: SESSION, revision: 2, ...after }), applied: true } };
      }
      return undefined;
    });
    return render(<MatchBoard initial={readEnvelope(raw)} />);
  }
  const ready = () =>
    waitFor(() => expect(screen.getByTestId("game-shell").getAttribute("data-restore")).toBe("ready"));

  it("reads new public events and never the private check result", async () => {
    const { texts } = installSpeech();
    mount(
      {
        roles: ["SEER", "WOLF", "WOLF", "VILLAGER", "VILLAGER", "VILLAGER"],
        legalActions: ["seer-check@0:2"],
        increments: [NIGHT],
      },
      {
        roles: ["SEER", "WOLF", "WOLF", "VILLAGER", "VILLAGER", "VILLAGER"],
        phase: "DAY_DISCUSSION",
        seerChecks: [{ round: 1, target: 2, isWolf: true }],
        legalActions: ["speech@0"],
        increments: [
          { type: "PHASE", round: 1, phase: "DAY_DISCUSSION" },
          { type: "SPEECH", record: { round: 1, seat: 1, text: "大家好。" } },
        ],
      },
    );
    await ready();
    fireEvent.click(screen.getByTestId("seat-2"));
    fireEvent.click(screen.getByTestId("confirm-action"));
    await waitFor(() => expect(texts()).toContain("2号阿橙说：大家好。"));
    expect(texts()).toEqual(["第1夜，天黑请闭眼。", "天亮了，请大家轮流发言。", "2号阿橙说：大家好。"]);
    expect(screen.getByTestId("seer-checks").textContent).toContain("狼人");
    expect(texts().join()).not.toMatch(/狼人|预言家|查验|轮到你/);
  });

  it("does not replay history when a running game is reopened", async () => {
    const { texts } = installSpeech();
    mount({
      phase: "DAY_DISCUSSION",
      legalActions: ["speech@0"],
      increments: [NIGHT, { type: "PHASE", round: 1, phase: "DAY_DISCUSSION" }],
    });
    await ready();
    fireEvent.click(document.body);
    expect(texts()).toEqual([]);
  });

  it("turns off, remembers it, and confirms aloud when turned on again", async () => {
    const { texts, synth } = installSpeech();
    const first = mount({ legalActions: ["wolf-kill@0:2"], increments: [NIGHT] });
    await ready();
    const toggle = screen.getByTestId("sound-toggle");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(synth.cancel).toHaveBeenCalled();
    first.unmount();

    mount({ legalActions: ["wolf-kill@0:2"], increments: [NIGHT] });
    await ready();
    expect(screen.getByTestId("sound-toggle").getAttribute("aria-pressed")).toBe("false");
    const before = texts().length;
    fireEvent.click(document.body);
    expect(texts()).toHaveLength(before);
    fireEvent.click(screen.getByTestId("sound-toggle"));
    expect(texts().slice(before)).toEqual(["声音已开启。"]);
  });

  it("explains why there is no sound", async () => {
    installSpeech([EN]);
    mount({ legalActions: ["wolf-kill@0:2"], increments: [NIGHT] });
    await ready();
    expect(screen.getByTestId("sound-problem").textContent).toBe("");
    act(() => void fireEvent.click(document.body));
    expect(screen.getByTestId("sound-problem").textContent).toContain("没有中文语音");
  });
});
