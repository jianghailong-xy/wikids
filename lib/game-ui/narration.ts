/**
 * What the werewolf workspace reads aloud, as pure functions of the public
 * timeline.
 *
 * PRIVACY: the input is a TimelineEntry and nothing else — a row that is
 * already public to every seat. The own role, a seer check, a teammate and
 * "it is your turn" during the night never become a line: anyone in the room
 * can hear the speaker.
 */
import type { TimelineEntry } from "./labels";
import { seatDisplayOf } from "./roster";

export interface NarrationLine {
  readonly key: string;
  readonly text: string;
  /** The AI seat's index among the personas, or null for the narrator. */
  readonly speaker: number | null;
  readonly kind: TimelineEntry["kind"];
}

/** `elimination:1:NIGHT_KILL:3` / `speech:1:3` → 3 */
function seatOfKey(key: string): number | null {
  const seat = Number(key.slice(key.lastIndexOf(":") + 1));
  return Number.isInteger(seat) ? seat : null;
}

/** One public row → one spoken line, or null for a row that stays silent. */
export function narrationLine(
  entry: TimelineEntry,
  humanSeat: number,
  seats: readonly number[],
): NarrationLine | null {
  const line = (text: string, speaker: number | null = null): NarrationLine => ({
    key: entry.key,
    text,
    speaker,
    kind: entry.kind,
  });

  switch (entry.kind) {
    case "phase":
      if (entry.phase === "NIGHT") return line(`第${entry.round}夜，天黑请闭眼。`);
      if (entry.phase === "DAY_DISCUSSION") return line("天亮了，请大家轮流发言。");
      if (entry.phase === "DAY_VOTE") return line("发言结束，开始投票。");
      return null; // END: the result row says it
    case "elimination": {
      const seat = seatOfKey(entry.key);
      if (seat === null) return null;
      const who = spokenName(seat, humanSeat, seats);
      return line(entry.phase === "NIGHT" ? `昨天夜里，${who}离场了。` : `${who}被投票离场。`);
    }
    case "speech": {
      const seat = seatOfKey(entry.key);
      // The player's own words are not read back to them.
      if (seat === null || seat === humanSeat) return null;
      const who = spokenName(seat, humanSeat, seats);
      const colon = entry.text.indexOf("：");
      if (colon < 0) return line(`${who}跳过发言。`);
      return line(`${who}说：${entry.text.slice(colon + 1)}`, speakerIndex(seat, humanSeat, seats));
    }
    case "result":
      return line(`游戏结束，${entry.text.replace(/\s*·\s*/g, "，")}。`);
    case "vote": // five rows in a row would drown the table; they stay on screen
    case "setup":
      return null;
  }
}

function spokenName(seat: number, humanSeat: number, seats: readonly number[]): string {
  const display = seatDisplayOf(seat, humanSeat, seats);
  return display.isHuman ? "你" : `${seat + 1}号${display.persona?.name ?? ""}`;
}

function speakerIndex(seat: number, humanSeat: number, seats: readonly number[]): number {
  return [...seats].sort((a, b) => a - b).filter((s) => s !== humanSeat).indexOf(seat);
}

/** Pitch and rate per persona, so the voices differ even with one installed. */
const PERSONA_TONE = [
  { pitch: 1.25, rate: 1.1 },
  { pitch: 0.85, rate: 0.95 },
  { pitch: 1.45, rate: 1.05 },
  { pitch: 0.7, rate: 1 },
  { pitch: 1.1, rate: 1.15 },
] as const;
const NARRATOR_TONE = { pitch: 1, rate: 1 } as const;

export function toneOf(speaker: number | null): { readonly pitch: number; readonly rate: number } {
  return speaker === null ? NARRATOR_TONE : PERSONA_TONE[speaker % PERSONA_TONE.length];
}

type VoiceLike = Pick<SpeechSynthesisVoice, "lang" | "localService">;

/**
 * The usable Chinese voices, best first: Mandarin before other Chinese, and
 * on-device before online (an online voice is silent without its service).
 */
export function chineseVoices<T extends VoiceLike>(voices: readonly T[]): T[] {
  const score = (voice: T): number => {
    const lang = voice.lang.toLowerCase().replace("_", "-");
    const mandarin = lang === "zh" || lang.startsWith("zh-cn") || lang.startsWith("zh-hans") || lang.startsWith("cmn");
    return (mandarin ? 0 : 2) + (voice.localService ? 0 : 1);
  };
  return voices
    .filter((voice) => /^(zh|cmn)([-_]|$)/i.test(voice.lang))
    .map((voice, index) => ({ voice, index, rank: score(voice) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ voice }) => voice);
}
