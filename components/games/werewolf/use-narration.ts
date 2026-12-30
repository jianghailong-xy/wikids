"use client";

/**
 * Reads the public timeline aloud. Rows already on screen when the board
 * opens are not replayed, except the opening night of a game just started.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { UiEnvelope } from "@/lib/game-ui/envelope";
import type { TimelineEntry } from "@/lib/game-ui/labels";
import { narrationLine, type NarrationLine } from "@/lib/game-ui/narration";
import { createNarrator, type Narrator, type NarratorStatus } from "@/lib/game-ui/narrator";

const STORAGE_KEY = "wikids.werewolf-sound";

function readPreference(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true; // storage blocked: the default, for this page only
  }
}

function writePreference(enabled: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    // Not remembered; the toggle still works for this page.
  }
}

const TURNED_ON: NarrationLine = { key: "sound:on", text: "声音已开启。", speaker: null, kind: "setup" };

export interface Narration {
  readonly enabled: boolean;
  readonly status: NarratorStatus;
  toggle(): void;
}

export function useNarration(envelope: UiEnvelope, timeline: readonly TimelineEntry[]): Narration {
  const [enabled, setEnabled] = useState(true);
  const [status, setStatus] = useState<NarratorStatus>("ok");
  const narratorRef = useRef<Narrator | null>(null);
  const enabledRef = useRef(true);
  const seenRef = useRef<Set<string> | null>(null);
  const { humanSeat, seats } = envelope.projectView;
  const stopped = envelope.status === "abandoned" || envelope.status === "aborted";

  useEffect(() => {
    enabledRef.current = readPreference();
    setEnabled(enabledRef.current);
    const narrator = createNarrator(window, setStatus);
    narratorRef.current = narrator;
    const onGesture = (): void => {
      if (enabledRef.current) narrator.unlock();
    };
    document.addEventListener("click", onGesture);
    document.addEventListener("keydown", onGesture);
    return () => {
      document.removeEventListener("click", onGesture);
      document.removeEventListener("keydown", onGesture);
      narrator.dispose();
      narratorRef.current = null;
    };
  }, []);

  useEffect(() => {
    let fresh: readonly TimelineEntry[];
    if (seenRef.current === null) {
      const events = timeline.filter((entry) => entry.kind !== "setup");
      const justStarted = events.length === 1 && events[0].kind === "phase" && events[0].round === 1;
      fresh = justStarted ? events : [];
      seenRef.current = new Set();
    } else {
      const seen = seenRef.current;
      fresh = timeline.filter((entry) => !seen.has(entry.key));
    }
    for (const entry of timeline) seenRef.current.add(entry.key);
    if (!enabledRef.current) return;
    const lines = fresh
      .map((entry) => narrationLine(entry, humanSeat, seats))
      .filter((line): line is NarrationLine => line !== null);
    if (lines.length > 0) narratorRef.current?.enqueue(lines);
  }, [timeline, humanSeat, seats]);

  useEffect(() => {
    if (stopped) narratorRef.current?.clear();
  }, [stopped]);

  const toggle = useCallback(() => {
    const on = !enabledRef.current;
    enabledRef.current = on;
    setEnabled(on);
    writePreference(on);
    if (on) {
      // Heard at once, inside the tap: it confirms sound works on this device.
      narratorRef.current?.enqueue([TURNED_ON]);
      narratorRef.current?.unlock();
    } else {
      narratorRef.current?.clear();
      setStatus((current) => (current === "failed" ? "ok" : current));
    }
  }, []);

  return { enabled, status, toggle };
}
