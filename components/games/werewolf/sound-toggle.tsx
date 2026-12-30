"use client";

import { Volume2, VolumeX } from "lucide-react";
import type { NarratorStatus } from "@/lib/game-ui/narrator";
import { FOCUS_RING } from "./constants";
import type { Narration } from "./use-narration";

const PROBLEM: Readonly<Record<Exclude<NarratorStatus, "ok">, string>> = {
  unsupported: "这个浏览器不支持朗读，可以换 Safari、Chrome 或 Edge 打开。",
  "no-voice": "这台设备没有中文语音，请在系统设置里安装中文语音，或换一个浏览器。",
  failed: "朗读没有成功。请检查设备音量和静音开关，再关闭并重新打开声音。",
};

export function SoundToggle({ enabled, toggle }: Narration) {
  const Icon = enabled ? Volume2 : VolumeX;
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={enabled}
      aria-label="朗读声音"
      data-testid="sound-toggle"
      className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-medium text-werewolf-moon hover:underline ${FOCUS_RING}`}
    >
      <Icon aria-hidden="true" className="h-4 w-4" />
      {enabled ? "声音：开" : "声音：关"}
    </button>
  );
}

export function SoundProblem({ enabled, status }: Narration) {
  return (
    <p role="status" data-testid="sound-problem" className="mt-2 text-[13px] text-werewolf-amber empty:hidden">
      {enabled && status !== "ok" ? PROBLEM[status] : null}
    </p>
  );
}
