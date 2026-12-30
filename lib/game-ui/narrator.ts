/**
 * Speaks narration lines one at a time through the browser's own speech
 * synthesis (no audio files, no service, nothing leaves the page here).
 *
 * Browsers fail silently in several ways — no Chinese voice, speech blocked
 * before the first tap, an utterance that never starts or never ends — so
 * every utterance has a watchdog and every failure becomes a status the UI
 * can show.
 */
import { chineseVoices, toneOf, type NarrationLine } from "./narration";

export type NarratorStatus = "ok" | "unsupported" | "no-voice" | "failed";

/** An utterance that has not started by then is not going to. */
const START_TIMEOUT_MS = 5_000;
/** Generous ceiling for one utterance: some engines never fire `end`. */
const endTimeoutMs = (text: string): number => 8_000 + text.length * 600;
/** Chrome fills its voice list asynchronously. */
const VOICES_TIMEOUT_MS = 1_500;

export interface Narrator {
  enqueue(lines: readonly NarrationLine[]): void;
  /** Call from a tap or key press: browsers allow speech only after one. */
  unlock(): void;
  /** Silence now and forget what was queued. */
  clear(): void;
  dispose(): void;
}

export function createNarrator(
  target: Window & typeof globalThis,
  onStatus: (status: NarratorStatus) => void,
): Narrator {
  const synth: SpeechSynthesis | undefined = target.speechSynthesis;
  if (synth === undefined || target.SpeechSynthesisUtterance === undefined) {
    onStatus("unsupported");
    const nothing = (): void => {};
    return { enqueue: nothing, unlock: nothing, clear: nothing, dispose: nothing };
  }

  let queue: NarrationLine[] = [];
  /** Held so the engine cannot garbage-collect it before `end` fires. */
  let current: SpeechSynthesisUtterance | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let unlocked = target.navigator.userActivation?.hasBeenActive ?? false;
  let primed = false;
  let voicesWaited = false;
  let disposed = false;

  const settle = (): void => {
    clearTimeout(timer);
    timer = undefined;
    current = null;
  };

  const next = (): void => {
    if (disposed || !unlocked || current !== null || timer !== undefined || queue.length === 0) return;
    const installed = synth.getVoices();
    if (installed.length === 0 && !voicesWaited) {
      timer = setTimeout(voicesReady, VOICES_TIMEOUT_MS);
      return;
    }
    const voices = chineseVoices(installed);
    if (installed.length > 0 && voices.length === 0) {
      queue = [];
      onStatus("no-voice");
      return;
    }

    const line = queue.shift() as NarrationLine;
    const utterance = new target.SpeechSynthesisUtterance(line.text);
    const voice = voices.length === 0 ? null : voices[line.speaker === null ? 0 : (line.speaker + 1) % voices.length];
    // Never leave the best class of voice for variety's sake alone.
    const same = voice !== null && voice.lang === voices[0].lang && voice.localService === voices[0].localService;
    if (voices.length > 0) utterance.voice = same ? voice : voices[0];
    utterance.lang = utterance.voice?.lang ?? "zh-CN";
    Object.assign(utterance, toneOf(line.speaker));

    const finish = (status: NarratorStatus | null): void => {
      if (current !== utterance) return; // cancelled, or already timed out
      settle();
      if (status !== null) onStatus(status);
      next();
    };
    const giveUp = (): void => {
      if (current !== utterance) return;
      settle();
      synth.cancel();
      onStatus("failed");
      next();
    };
    utterance.onstart = () => {
      if (current !== utterance) return;
      onStatus("ok");
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (current !== utterance) return;
        settle();
        synth.cancel();
        next();
      }, endTimeoutMs(line.text));
    };
    utterance.onend = () => finish(null);
    utterance.onerror = () => finish("failed");

    current = utterance;
    timer = setTimeout(giveUp, START_TIMEOUT_MS);
    synth.speak(utterance);
  };

  function voicesReady(): void {
    if (current !== null) return;
    clearTimeout(timer);
    timer = undefined;
    voicesWaited = true;
    next();
  }
  synth.addEventListener?.("voiceschanged", voicesReady);

  return {
    enqueue(lines) {
      if (disposed) return;
      for (const line of lines) {
        // A new night makes yesterday's unread speeches stale.
        if (line.kind === "phase" && line.text.includes("天黑")) {
          queue = queue.filter((queued) => queued.kind !== "speech");
        }
        queue.push(line);
      }
      next();
    },
    unlock() {
      if (disposed) return;
      unlocked = true;
      next();
      // iOS allows later speech only once some was started inside a tap.
      if (!primed && current === null) {
        const silent = new target.SpeechSynthesisUtterance(" ");
        silent.volume = 0;
        synth.speak(silent);
      }
      primed = true;
    },
    clear() {
      queue = [];
      settle();
      synth.cancel();
    },
    dispose() {
      disposed = true;
      queue = [];
      settle();
      synth.removeEventListener?.("voiceschanged", voicesReady);
      synth.cancel();
    },
  };
}
