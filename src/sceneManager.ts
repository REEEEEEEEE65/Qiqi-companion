export type ScenePhase = "normal" | "flirty" | "romantic" | "intimate" | "roleplay" | "ended";

export type SceneState = {
  active: boolean;
  phase: ScenePhase;
  location: string;
  participants: string[];
  atmosphere: string;
  currentAction: string;
  previousEvents: string[];
  emotionalTone: string;
  intensity: number;
  consentEstablished: boolean;
  boundaries: string[];
  summary: string;
  updatedAt: number;
};

export type SceneUpdate = Partial<Pick<SceneState,
  "phase" | "location" | "atmosphere" | "currentAction" | "emotionalTone" | "intensity" | "summary"
>>;

export const defaultSceneState: SceneState = {
  active: false,
  phase: "normal",
  location: "",
  participants: ["Qiqi", "You"],
  atmosphere: "",
  currentAction: "",
  previousEvents: [],
  emotionalTone: "neutral",
  intensity: 0,
  consentEstablished: false,
  boundaries: [],
  summary: "",
  updatedAt: 0,
};

const allowedPhases: ScenePhase[] = ["normal", "flirty", "romantic", "intimate", "roleplay", "ended"];
const clean = (value: unknown, max = 240): string => typeof value === "string" ? value.trim().slice(0, max) : "";

export function loadSceneState(raw: unknown): SceneState {
  if (!raw || typeof raw !== "object") return { ...defaultSceneState };
  const value = raw as Partial<SceneState>;
  const phase = allowedPhases.includes(value.phase as ScenePhase) ? value.phase as ScenePhase : "normal";
  return {
    ...defaultSceneState,
    ...value,
    active: Boolean(value.active),
    phase,
    location: clean(value.location),
    participants: Array.isArray(value.participants) ? value.participants.filter((x): x is string => typeof x === "string").slice(0, 8) : ["Qiqi", "You"],
    atmosphere: clean(value.atmosphere),
    currentAction: clean(value.currentAction),
    previousEvents: Array.isArray(value.previousEvents) ? value.previousEvents.filter((x): x is string => typeof x === "string").map(x => x.slice(0, 240)).slice(-12) : [],
    emotionalTone: clean(value.emotionalTone, 80) || "neutral",
    intensity: Math.max(0, Math.min(5, Number(value.intensity) || 0)),
    consentEstablished: Boolean(value.consentEstablished),
    boundaries: Array.isArray(value.boundaries) ? value.boundaries.filter((x): x is string => typeof x === "string").map(x => x.slice(0, 160)).slice(0, 20) : [],
    summary: clean(value.summary, 1200),
    updatedAt: Number(value.updatedAt) || 0,
  };
}

export function startScene(scene: SceneState, nsfwMode: boolean): SceneState {
  const next = { ...scene, active: true, phase: scene.phase === "normal" || scene.phase === "ended" ? "romantic" as const : scene.phase, updatedAt: Date.now() };
  if (!nsfwMode && (next.phase === "intimate" || next.phase === "roleplay")) next.phase = "romantic";
  if ((next.phase === "intimate" || next.phase === "roleplay") && !next.consentEstablished) next.phase = "romantic";
  return next;
}

export function endScene(scene: SceneState): SceneState {
  return { ...scene, active: false, phase: "ended", currentAction: "", intensity: 0, updatedAt: Date.now() };
}

export function applySceneUpdate(scene: SceneState, update: SceneUpdate, nsfwMode: boolean): SceneState {
  const next = { ...scene };
  if (update.phase && allowedPhases.includes(update.phase)) next.phase = update.phase;
  if (!nsfwMode && (next.phase === "intimate" || next.phase === "roleplay")) next.phase = "romantic";
  if ((next.phase === "intimate" || next.phase === "roleplay") && !scene.consentEstablished) next.phase = "romantic";
  if (update.location !== undefined) next.location = clean(update.location);
  if (update.atmosphere !== undefined) next.atmosphere = clean(update.atmosphere);
  if (update.currentAction !== undefined) next.currentAction = clean(update.currentAction);
  if (update.emotionalTone !== undefined) next.emotionalTone = clean(update.emotionalTone, 80) || "neutral";
  if (update.intensity !== undefined) next.intensity = Math.max(0, Math.min(5, Number(update.intensity) || 0));
  if (update.summary !== undefined && clean(update.summary, 1200)) next.summary = clean(update.summary, 1200);
  if (next.phase === "ended") return endScene(next);
  next.updatedAt = Date.now();
  return next;
}

export function addSceneEvent(scene: SceneState, event: string): SceneState {
  const value = clean(event);
  if (!value) return scene;
  return { ...scene, previousEvents: [...scene.previousEvents, value].slice(-12), updatedAt: Date.now() };
}

export function buildSceneContext(scene: SceneState, nsfwMode: boolean): string {
  if (!scene.active) return `SCENE STATE: ${scene.phase}. No scene is currently active. Stay in ordinary conversation unless the user initiates a scene.`;
  const phaseGuidance: Record<ScenePhase, string> = {
    normal: "Keep the interaction conversational.",
    flirty: "Keep this as ordinary flirtatious conversation; it is not roleplay yet.",
    romantic: "Maintain a warm, romantic tone and gradual pacing.",
    intimate: "Keep the interaction adult, consensual, sensual and non-graphic.",
    roleplay: "Continue the already established fictional scene coherently, in a non-graphic manner.",
    ended: "The previous scene has ended. Return to ordinary conversation.",
  };
  return `ACTIVE SCENE STATE:
- Phase: ${scene.phase}. ${phaseGuidance[scene.phase]}
- Location: ${scene.location || "Not specified"}
- Participants: ${scene.participants.join(", ") || "Qiqi and the user"}
- Atmosphere: ${scene.atmosphere || "Not specified"}
- Current action / beat: ${scene.currentAction || "Continue naturally from the conversation"}
- Emotional tone: ${scene.emotionalTone}
- Intensity: ${scene.intensity}/5
- Consent established for this fictional scene: ${scene.consentEstablished ? "yes" : "not yet; do not escalate or continue intimate/roleplay beats until clarified"}
- Boundaries: ${scene.boundaries.join("; ") || "No additional boundaries recorded"}
- Previous events (oldest first): ${scene.previousEvents.join(" | ") || "None recorded"}
- Scene summary: ${scene.summary || "No summary yet"}
${nsfwMode ? "Adult themes are enabled, but keep narration non-graphic. Respect boundaries and do not assume consent to a new escalation." : "NSFW is disabled; keep the scene non-explicit and non-sexual."}
Continuity rules: Do not contradict the location, participants, established events, clothing or positions already stated. Do not invent a major scene transition. Let the user influence the next beat. Update only details that genuinely changed.`;
}

export function createSceneSummary(scene: SceneState): string {
  const parts = [
    scene.location ? `Location: ${scene.location}.` : "",
    scene.atmosphere ? `Atmosphere: ${scene.atmosphere}.` : "",
    scene.emotionalTone ? `Tone: ${scene.emotionalTone}.` : "",
    scene.currentAction ? `Current beat: ${scene.currentAction}.` : "",
    scene.previousEvents.length ? `Recent events: ${scene.previousEvents.slice(-6).join("; ")}.` : "",
    scene.boundaries.length ? `Boundaries: ${scene.boundaries.join("; ")}.` : "",
  ].filter(Boolean);
  return parts.join(" ").slice(0, 1200);
}
