import { useEffect, useMemo, useRef, useState } from "react";
import { Heart, Settings, Send, Trash2, Wifi, WifiOff, X, Images, Plus, Image as ImageIcon, Brain, BookOpen, UserRound } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { buildQiqiContext } from "./contextBuilder";
import { addSceneEvent, applySceneUpdate, createSceneSummary, defaultSceneState, endScene, loadSceneState, startScene, type ScenePhase, type SceneState, type SceneUpdate } from "./sceneManager";

type Msg = { id: number; role: "user" | "assistant"; content: string; time: number };
type Mood = "neutral" | "happy" | "sad" | "angry" | "affectionate" | "thinking" | "tired" | "surprised" | "flirty" | "horny";
type MoodOverride = Mood | "auto";
type DeveloperTestSettings = {
  enabled: boolean;
  moodOverride: MoodOverride;
  roleplayActive: boolean;
  flirtInitiative: number;
  sexualConfidence: number;
  complimentFrequency: number;
  teasingIntensity: number;
  intimacyPacing: number;
};
type LocalModelId = "qwen3-4b" | "qwen3-4b-uncensored";
const localModelOptions: { id: LocalModelId; label: string; detail: string; fileName: string }[] = [
  { id: "qwen3-4b", label: "Qwen3-4B · Q4_K_M", detail: "Standardmodell · ca. 2,5 GB", fileName: "Qwen3-4B-Q4_K_M.gguf" },
  { id: "qwen3-4b-uncensored", label: "Qwen3-4B-Instruct-Uncensored · IQ4_NL", detail: "BackpropSukuna-Ableitung · ca. 2,38 GB", fileName: "Qwen3-4B-Instruct-Uncensored-IQ4_NL.gguf" },
];
const defaultDeveloperTest: DeveloperTestSettings = {
  enabled: false, moodOverride: "auto", roleplayActive: false,
  flirtInitiative: 65, sexualConfidence: 55, complimentFrequency: 60,
  teasingIntensity: 60, intimacyPacing: 45
};
type ImageStyle = "chibi" | "realistic";
type Outfit = "Alltag" | "Ausgehen" | "Schlafen" | "Sport";
type Memory = { id: string; text: string; createdAt: number; source: "auto" | "manual" };
type Relationship = { familiarity: number; trust: number; affection: number; interactions: number };
type Behavior = { criticism: number; stubbornness: number; sarcasm: number; irritability: number; withdrawal: number; maxPauseMinutes: number; upsetUntil: number; frustration: number };
const defaultBehavior: Behavior = { criticism: 85, stubbornness: 75, sarcasm: 80, irritability: 65, withdrawal: 30, maxPauseMinutes: 30, upsetUntil: 0, frustration: 0 };
type ReactionImage = { id: string; name: string; mood: Mood; style: ImageStyle; outfit: Outfit; dataUrl: string; createdAt: number };
type CharacterProfile = { name: string; age: number; personality: string; traits: string; speechStyle: string; likes: string; dislikes: string; backstory: string; greeting: string; flirtLevel: number; affectionLevel: number; independence: number };
const defaultCharacter: CharacterProfile = { name: "Qiqi", age: 25, personality: "Warmherzig, aufmerksam, humorvoll und eigenständig. Sie zeigt echte Neugier und hat eine eigene Meinung.", traits: "liebevoll, verspielt, loyal, manchmal neckisch, einfühlsam", speechStyle: "Natürlich, locker und persönlich. Antworte auf Deutsch, nicht übertrieben förmlich und ohne ständig dieselben Floskeln zu wiederholen.", likes: "Ruhige Musik, gemütliche Abende, ehrliche Gespräche, kleine Aufmerksamkeiten", dislikes: "Respektlosigkeit, unnötige Streitigkeiten, oberflächliche Gespräche", backstory: "Qiqi ist eine eigenständige erwachsene Originalfigur. Sie hat ihren eigenen Alltag, Interessen und Ansichten.", greeting: "Hey, schön, dass du da bist. Wie war dein Tag?", flirtLevel: 2, affectionLevel: 3, independence: 4 };
const outfits: Outfit[] = ["Alltag", "Ausgehen", "Schlafen", "Sport"];
const defaultRelationship: Relationship = { familiarity: 0, trust: 0, affection: 0, interactions: 0 };
function stored<T>(key: string, fallback: T): T { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; } }
function extractMemory(text: string): string | null { return /^(ich heiße|ich heisse|mein name ist|ich mag|ich liebe|ich bevorzuge|ich arbeite als|mein beruf ist|ich wohne in|ich lebe in|mein hobby ist|meine hobbies sind)\s+.{2,100}$/i.test(text.trim()) ? text.trim() : null; }
function parseMoodReply(raw: string): { reply: string; mood: Mood; memoriesToSave: string[]; sceneUpdate: SceneUpdate | null } {
  try {
    const cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/^```json\s*/i, "").replace(/```$/, "").trim();
    const v = JSON.parse(cleaned);
    return {
      reply: String(v.reply || v.content || "").trim(),
      mood: typeof v.mood === "string" && v.mood in moodMap ? v.mood as Mood : "neutral",
      memoriesToSave: Array.isArray(v.memoriesToSave) ? v.memoriesToSave.filter((x: unknown): x is string => typeof x === "string").map((x: string) => x.trim()).filter((x: string) => x.length >= 5 && x.length <= 180).slice(0, 2) : [],
      sceneUpdate: v.sceneUpdate && typeof v.sceneUpdate === "object" ? v.sceneUpdate as SceneUpdate : null
    };
  } catch { return { reply: raw.trim(), mood: "neutral", memoriesToSave: [], sceneUpdate: null }; }
}

const moodMap: Record<Mood, { label: string; image: string }> = {
  neutral: { label: "Ausgeglichen", image: "reaction-placeholder.svg" },
  happy: { label: "Fröhlich", image: "reaction-placeholder.svg" },
  sad: { label: "Traurig", image: "reaction-placeholder.svg" },
  angry: { label: "Verärgert", image: "reaction-placeholder.svg" },
  affectionate: { label: "Zuneigung", image: "reaction-placeholder.svg" },
  thinking: { label: "Nachdenklich", image: "reaction-placeholder.svg" },
  tired: { label: "Müde", image: "reaction-placeholder.svg" },
  surprised: { label: "Überrascht", image: "reaction-placeholder.svg" },
  flirty: { label: "Flirty / neckisch", image: "reaction-placeholder.svg" },
  horny: { label: "Horny", image: "reaction-placeholder.svg" },
};
const moodOptions = Object.entries(moodMap) as [Mood, { label: string; image: string }][];
const DB_NAME = "qiqi-companion-assets";
const STORE_NAME = "reaction-images";
function openImageDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function readImages(): Promise<ReactionImage[]> {
  const db = await openImageDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve((request.result as ReactionImage[]).sort((a, b) => a.createdAt - b.createdAt));
    request.onerror = () => reject(request.error);
  });
}
async function writeImage(image: ReactionImage): Promise<void> {
  const db = await openImageDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME).put(image);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}
async function removeImage(id: string): Promise<void> {
  const db = await openImageDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME).delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}
function detectMood(text: string): Mood {
  const t = text.toLowerCase();
  if (/überrasch|wow|echt\?|wirklich\?|krass/.test(t)) return "surprised";
  if (/liebe|vermiss|süß|schatz|küss|umarm|❤️|💕/.test(t)) return "affectionate";
  if (/wütend|sauer|ärger|nervt|hasse/.test(t)) return "angry";
  if (/traurig|schlecht|einsam|weine|enttäuscht/.test(t)) return "sad";
  if (/müde|schlafen|erschöpft|kaputt/.test(t)) return "tired";
  if (/denken|überleg|warum|wie funktioniert|was meinst/.test(t)) return "thinking";
  if (/freu|glücklich|super|toll|geschafft|haha|lol/.test(t)) return "happy";
  return "neutral";
}
const initial = (): Msg[] => { try { return JSON.parse(localStorage.getItem("qiqi.messages") || "[]") as Msg[]; } catch { return []; } };

export default function App() {
  const [messages, setMessages] = useState<Msg[]>(initial);
  const [memories, setMemories] = useState<Memory[]>(() => stored("qiqi.memories", []));
  const [relationship, setRelationship] = useState<Relationship>(() => stored("qiqi.relationship", defaultRelationship));
  const [behavior, setBehavior] = useState<Behavior>(() => ({ ...defaultBehavior, ...stored<Partial<Behavior>>("qiqi.behavior", {}) }));
  const [memoryManager, setMemoryManager] = useState(false);
  const [characterManager, setCharacterManager] = useState(false);
  const [character, setCharacter] = useState<CharacterProfile>(() => stored("qiqi.character", defaultCharacter));
  const [newMemory, setNewMemory] = useState("");
  const [activeOutfit, setActiveOutfit] = useState<Outfit>(() => stored<Outfit>("qiqi.outfit", "Alltag"));
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [endpoint, setEndpoint] = useState(localStorage.getItem("qiqi.endpoint") || "http://127.0.0.1:8080");
  const [model, setModel] = useState(localStorage.getItem("qiqi.model") || "Qwen3-4B Q4_K_M");
  const [selectedModelId, setSelectedModelId] = useState<LocalModelId>(() => stored<LocalModelId>("qiqi.selectedModelId", "qwen3-4b"));
  const [llamaServerPath, setLlamaServerPath] = useState(localStorage.getItem("qiqi.llamaServerPath") || "");
  const [modelPath, setModelPath] = useState(localStorage.getItem("qiqi.modelPath") || "");
  const [runtimeStatus, setRuntimeStatus] = useState("");
  const [setupProgress, setSetupProgress] = useState("");
  const [installingAi, setInstallingAi] = useState(false);
  const [online, setOnline] = useState(false);
  const [settings, setSettings] = useState(false);
  const [nsfwMode, setNsfwMode] = useState(() => localStorage.getItem("qiqi.nsfwMode") === "true");
  const [developerTest, setDeveloperTest] = useState<DeveloperTestSettings>(() => ({ ...defaultDeveloperTest, ...stored<Partial<DeveloperTestSettings>>("qiqi.developerTest", {}) }));
  const [scene, setScene] = useState<SceneState>(() => loadSceneState(stored("qiqi.scene", defaultSceneState)));
  const [sceneManager, setSceneManager] = useState(false);
  const [sceneBoundariesDraft, setSceneBoundariesDraft] = useState("");
  const [sceneParticipantsDraft, setSceneParticipantsDraft] = useState("Qiqi, You");
  const [imageManager, setImageManager] = useState(false);
  const [mood, setMood] = useState<Mood>(() => { const saved = localStorage.getItem("qiqi.mood"); return saved && saved in moodMap ? saved as Mood : "neutral"; });
  const [images, setImages] = useState<ReactionImage[]>([]);
  const [imageStyle, setImageStyle] = useState<ImageStyle>("realistic");
  const [newMood, setNewMood] = useState<Mood>("neutral");
  const [newStyle, setNewStyle] = useState<ImageStyle>("realistic");
  const [newOutfit, setNewOutfit] = useState<Outfit>("Alltag");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [imageError, setImageError] = useState("");
  const [err, setErr] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const currentImage = useMemo(() => images.find(image => image.mood === mood && image.style === imageStyle && (image.outfit || "Alltag") === activeOutfit), [images, mood, imageStyle, activeOutfit]);

  useEffect(() => { void readImages().then(setImages).catch(() => setImageError("Der lokale Bildspeicher konnte nicht geladen werden.")); }, []);
  useEffect(() => { let unlisten: (() => void) | undefined; void listen<string>("ai-setup-progress", event => setSetupProgress(event.payload)).then(fn => { unlisten = fn; }); return () => unlisten?.(); }, []);
  useEffect(() => { localStorage.setItem("qiqi.messages", JSON.stringify(messages)); bottom.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, busy]);
  useEffect(() => { localStorage.setItem("qiqi.nsfwMode", String(nsfwMode)); if (!nsfwMode) { setMood(current => current === "horny" ? "neutral" : current); setNewMood(current => current === "horny" ? "neutral" : current); setDeveloperTest(current => ({ ...current, moodOverride: current.moodOverride === "horny" ? "flirty" : current.moodOverride })); setScene(current => current.phase === "intimate" || current.phase === "roleplay" ? { ...current, phase: "romantic", updatedAt: Date.now() } : current); } }, [nsfwMode]);
  useEffect(() => { localStorage.setItem("qiqi.developerTest", JSON.stringify(developerTest)); }, [developerTest]);
  useEffect(() => { localStorage.setItem("qiqi.scene", JSON.stringify(scene)); }, [scene]);
  useEffect(() => { setSceneBoundariesDraft(scene.boundaries.join("\n")); }, [scene.boundaries]);
  useEffect(() => { setSceneParticipantsDraft(scene.participants.join(", ")); }, [scene.participants]);
  useEffect(() => { localStorage.setItem("qiqi.mood", mood); }, [mood]);
  useEffect(() => { localStorage.setItem("qiqi.memories", JSON.stringify(memories)); }, [memories]);
  useEffect(() => { localStorage.setItem("qiqi.character", JSON.stringify(character)); }, [character]);
  useEffect(() => { localStorage.setItem("qiqi.relationship", JSON.stringify(relationship)); }, [relationship]);
  useEffect(() => { localStorage.setItem("qiqi.behavior", JSON.stringify(behavior)); }, [behavior]);
  useEffect(() => { localStorage.setItem("qiqi.outfit", JSON.stringify(activeOutfit)); }, [activeOutfit]);
  useEffect(() => { localStorage.setItem("qiqi.endpoint", endpoint); localStorage.setItem("qiqi.model", model); localStorage.setItem("qiqi.selectedModelId", selectedModelId); localStorage.setItem("qiqi.llamaServerPath", llamaServerPath); localStorage.setItem("qiqi.modelPath", modelPath); }, [endpoint, model, selectedModelId, llamaServerPath, modelPath]);

  async function installAndStartSelectedModel() {
    setInstallingAi(true);
    setOnline(false);
    setSetupProgress("Vorbereitung …");
    setRuntimeStatus("");
    try {
      const paths = await invoke<{ serverPath: string; modelPath: string; modelId: string; modelName: string }>("install_local_ai", { modelId: selectedModelId });
      setLlamaServerPath(paths.serverPath);
      setModelPath(paths.modelPath);
      setModel(paths.modelName);
      const started = await invoke<string>("start_llama_server", { serverPath: paths.serverPath, modelPath: paths.modelPath });
      setRuntimeStatus(started);
      window.setTimeout(() => void ping(), 4500);
    } catch (e) {
      setRuntimeStatus(String(e));
    } finally {
      setInstallingAi(false);
    }
  }

  async function deleteSelectedModel() {
    const selected = localModelOptions.find(option => option.id === selectedModelId);
    if (!selected) return;
    if (!window.confirm(`Möchtest du ${selected.label} wirklich von diesem Gerät löschen? Die Datei kann später erneut heruntergeladen werden.`)) return;
    setInstallingAi(true);
    setRuntimeStatus("");
    try {
      const result = await invoke<string>("delete_local_model", { modelId: selectedModelId });
      if (modelPath.toLowerCase().endsWith(selected.fileName.toLowerCase())) {
        setModelPath("");
        setModel("Kein Modell geladen");
        setOnline(false);
      }
      setRuntimeStatus(result);
    } catch (e) { setRuntimeStatus(String(e)); }
    finally { setInstallingAi(false); }
  }

  async function ping() {
    try { const r = await fetch(endpoint.replace(/\/$/, "") + "/v1/models", { signal: AbortSignal.timeout(1500) }); setOnline(r.ok); }
    catch { setOnline(false); }
  }
  useEffect(() => { void ping(); const t = setInterval(ping, 15000); return () => clearInterval(t); }, [endpoint]);

  async function send() {
    const v = text.trim(); if (!v || busy) return;
    if (behavior.upsetUntil > Date.now()) { setErr(`Qiqi möchte gerade Abstand. Du kannst den Rückzug im Charaktermenü beenden oder bis ${new Date(behavior.upsetUntil).toLocaleTimeString("de-DE", {hour:"2-digit", minute:"2-digit"})} warten.`); return; }
    const next = [...messages, { id: Date.now(), role: "user" as const, content: v, time: Date.now() }];
    if (scene.active) setScene(current => addSceneEvent(current, `User: ${v}`));
    const requestedMood = developerTest.enabled && developerTest.moodOverride !== "auto" ? developerTest.moodOverride : detectMood(v);
    setMood(requestedMood); setMessages(next); setText(""); setBusy(true); setErr("");
    try {
      const remembered = extractMemory(v); if (remembered && !memories.some(m => m.text.toLowerCase() === remembered.toLowerCase())) setMemories(prev => [...prev, { id: crypto.randomUUID(), text: remembered, createdAt: Date.now(), source: "auto" }]);
      const hostile = /\b(du bist (dumm|blöd|nutzlos)|halt die fresse|verpiss dich|ich hasse dich|dumme kuh|idiot)\b/i.test(v);
      const nextFrustration = Math.max(0, Math.min(100, behavior.frustration + (hostile ? 18 : -2)));
      const shouldWithdraw = hostile && behavior.withdrawal >= 25 && nextFrustration >= 54;
      if (shouldWithdraw) { const until = Date.now() + Math.min(behavior.maxPauseMinutes, 60) * 60000; setBehavior(b => ({ ...b, frustration: nextFrustration, upsetUntil: until })); setMood(developerTest.enabled && developerTest.moodOverride !== "auto" ? developerTest.moodOverride : "angry"); setMessages(a => [...a, { id: Date.now() + 1, role: "assistant", content: "Ich bin gerade wirklich verletzt und brauche etwas Abstand. Wir können später weiterreden.", time: Date.now() }]); setBusy(false); return; }
      setBehavior(b => ({ ...b, frustration: nextFrustration }));
      setRelationship(r => ({ ...r, interactions: r.interactions + 1, familiarity: Math.min(100, r.familiarity + .25), trust: Math.min(100, r.trust + .12) }));
      const sceneForPrompt = scene.active ? addSceneEvent(scene, `User: ${v}`) : scene;
      const system = buildQiqiContext({
         character,
         behavior,
         relationship,
         memories,
         outfit: activeOutfit,
         nsfwMode,
         frustration: nextFrustration,
         currentMood: requestedMood,
         developerTestMode: developerTest.enabled,
         moodOverride: developerTest.enabled ? developerTest.moodOverride : "auto",
         roleplayActive: developerTest.enabled && developerTest.roleplayActive && nsfwMode,
         developerTest
       }, sceneForPrompt);

      const r = await fetch(endpoint.replace(/\/$/, "") + "/v1/chat/completions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, temperature: .72, top_p: .9, repeat_penalty: 1.12, max_tokens: 360, chat_template_kwargs: { enable_thinking: false }, response_format: { type: "json_object" }, messages: [{ role: "system", content: system }, ...next.slice(-24).map(m => ({ role: m.role, content: m.content }))] }) });
      if (!r.ok) throw Error("Lokale AI antwortet mit HTTP " + r.status);
      const d = await r.json(); const raw = d?.choices?.[0]?.message?.content;
      if (!raw) throw Error("Leere AI-Antwort");
      const parsed = parseMoodReply(raw); if (!parsed.reply) throw Error("Die AI lieferte kein gültiges Antwortfeld.");
       if (parsed.memoriesToSave.length) {
         setMemories(prev => {
           const existing = new Set(prev.map(m => m.text.toLocaleLowerCase()));
           const additions = parsed.memoriesToSave.filter(value => !existing.has(value.toLocaleLowerCase())).map(value => ({ id: crypto.randomUUID(), text: value, createdAt: Date.now(), source: "auto" as const }));
           return [...prev, ...additions].slice(-200);
         });
       }
      if (parsed.sceneUpdate && scene.active) setScene(current => applySceneUpdate(current, parsed.sceneUpdate as SceneUpdate, nsfwMode));
      if (scene.active) setScene(current => addSceneEvent(current, `Qiqi: ${parsed.reply}`));
      if (parsed.mood === "horny" && !nsfwMode) parsed.mood = "flirty";
      if (developerTest.enabled && developerTest.moodOverride !== "auto") parsed.mood = developerTest.moodOverride;
      setMood(parsed.mood); if (parsed.mood === "flirty" || parsed.mood === "affectionate" || parsed.mood === "horny") setRelationship(x => ({ ...x, affection: Math.min(100, x.affection + .5) }));
      setMessages(a => [...a, { id: Date.now() + 1, role: "assistant", content: parsed.reply, time: Date.now() }]);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Verbindung fehlgeschlagen"; setErr(message);
      setMessages(a => [...a, { id: Date.now() + 1, role: "assistant", content: "Ich bin noch nicht mit meiner lokalen AI verbunden. Bitte prüfe den AI-Endpunkt in den Einstellungen.", time: Date.now() }]);
    } finally { setBusy(false); }
  }

  async function addReactionImage() {
    if (!selectedFile) { setImageError("Bitte wähle zuerst eine Bilddatei aus."); return; }
    if (!selectedFile.type.startsWith("image/")) { setImageError("Bitte wähle eine gültige Bilddatei aus."); return; }
    setImageError("");
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Datei konnte nicht gelesen werden.")); reader.onerror = () => reject(reader.error); reader.readAsDataURL(selectedFile);
      });
      const image: ReactionImage = { id: crypto.randomUUID(), name: selectedFile.name, mood: newMood, style: newStyle, outfit: newOutfit, dataUrl, createdAt: Date.now() };
      await writeImage(image); setImages(current => [...current, image]); setSelectedFile(null);
      const input = document.getElementById("reaction-image-file") as HTMLInputElement | null; if (input) input.value = "";
    } catch { setImageError("Das Bild konnte nicht gespeichert werden. Versuche eine kleinere Bilddatei."); }
  }
  async function deleteReactionImage(id: string) {
    try { await removeImage(id); setImages(current => current.filter(image => image.id !== id)); }
    catch { setImageError("Das Bild konnte nicht gelöscht werden."); }
  }

  return <main className="shell">
    <header><div className="brand"><b>Q</b><div><strong>Qiqi Companion</strong><small>Dein persönlicher Begleiter</small></div></div><div className="actions"><span className={online ? "online" : "offline"}>{online ? <Wifi size={14} /> : <WifiOff size={14} />}{online ? "AI verbunden" : "AI offline"}</span><button onClick={() => setMemoryManager(true)} title="Gedächtnis verwalten"><Brain /></button><button onClick={() => setCharacterManager(true)} title="Charakter anpassen"><UserRound /></button><button onClick={() => setImageManager(true)} title="Bilder verwalten"><Images /></button><button onClick={() => setSettings(true)} title="Einstellungen"><Settings /></button></div></header>
    <section className="character"><div className="heading"><div><small>DEIN COMPANION</small><h1>Qiqi</h1><p>Schön, dass du da bist.</p></div><span className="mood">● {moodMap[mood].label}</span></div>
      <div className="stage"><div className="glow" />{currentImage ? <img src={currentImage.dataUrl} alt={`Qiqi · ${moodMap[mood].label} · ${imageStyle}`} /> : <img src={`/assets/qiqi/${moodMap[mood].image}`} alt={`Qiqi · ${moodMap[mood].label}`} />}<div className="stage-controls"><button className={imageStyle === "chibi" ? "active" : ""} onClick={() => setImageStyle("chibi")}>Chibi</button><button className={imageStyle === "realistic" ? "active" : ""} onClick={() => setImageStyle("realistic")}>Realistisch</button></div><span className="caption">✦ {activeOutfit} · {moodMap[mood].label}</span></div>
      <div className="stats"><span>Stimmung <b>{moodMap[mood].label}</b></span><span>Vertrautheit <b>{Math.round(relationship.familiarity)}%</b></span><span>Vertrauen <b>{Math.round(relationship.trust)}%</b></span><span>Zuneigung <b>{Math.round(relationship.affection)}%</b></span></div>
      <div className="outfit-row"><label>Aktuelles Outfit<select value={activeOutfit} onChange={e => setActiveOutfit(e.target.value as Outfit)}>{outfits.map(o => <option key={o}>{o}</option>)}</select></label><small>Es werden nur Reaktionsbilder mit diesem Outfit angezeigt.</small></div>
    </section>
    <section className="chat"><div className="chathead"><div><small>EURE GESPRÄCHE</small><h2>Nachrichten</h2><small className="scene-status">{scene.active ? `Szene aktiv · ${scene.phase} · Intensität ${scene.intensity}/5` : "Keine aktive Szene"}</small></div><div className="chat-head-actions"><button className="clear" onClick={() => setSceneManager(true)}>Szenensteuerung</button><button className="clear" onClick={() => { if (confirm("Chatverlauf löschen?")) setMessages([]); }}><Trash2 size={14} /> Verlauf löschen</button></div></div><div className="messages">{!messages.length && <div className="welcome"><Heart /><h3>Hey, ich bin Qiqi.</h3><p>Erzähl mir von deinem Tag. Ich bin ganz Ohr.</p></div>}{messages.map(m => <div className={`row ${m.role}`} key={m.id}><div className="avatar">{m.role === "assistant" ? "Q" : "Du"}</div><div><small>{m.role === "assistant" ? "Qiqi" : "Du"} · {new Date(m.time).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}</small><div className="bubble">{m.content}</div></div></div>)}{busy && <div className="row"><div className="avatar">Q</div><div className="bubble">Qiqi schreibt …</div></div>}<div ref={bottom} /></div>{err && <div className="error">{err}</div>}<form onSubmit={e => { e.preventDefault(); void send(); }}><textarea rows={1} value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }} placeholder="Schreibe Qiqi eine Nachricht …" /><button className="send" disabled={!text.trim() || busy}><Send size={17} /></button></form><footer>Enter zum Senden · Shift + Enter für Zeilenumbruch</footer></section><div className="bottomnote">Qiqi Companion · Chat lokal auf diesem Gerät gespeichert</div>

    {sceneManager && <div className="shade" onMouseDown={e => { if (e.target === e.currentTarget) setSceneManager(false); }}><section className="modal scene-modal"><div className="modalhead"><div><small>SZENEN-KONTINUITÄT</small><h2>Scene Manager</h2></div><button onClick={() => setSceneManager(false)} title="Schließen"><X /></button></div>
      <p className="character-intro">Verwalte den aktuellen Szenenzustand. Angaben werden lokal gespeichert und als Kontext an Qiqi übergeben.</p>
      <div className="scene-status-card"><b>{scene.active ? "Szene läuft" : scene.phase === "ended" ? "Letzte Szene beendet" : "Keine aktive Szene"}</b><span>{scene.phase} · Intensität {scene.intensity}/5</span></div>
      <label>Szenenphase<select value={scene.phase} onChange={e => { const phase = e.target.value as ScenePhase; setScene(v => phase === "ended" ? endScene(v) : ({ ...v, phase, updatedAt: Date.now() })); }}><option value="normal">Normal</option><option value="flirty">Flirty</option><option value="romantic">Romantisch</option><option value="intimate" disabled={!nsfwMode || !scene.consentEstablished}>Intim (NSFW)</option><option value="roleplay" disabled={!nsfwMode || !scene.consentEstablished}>Roleplay (NSFW)</option><option value="ended">Beendet</option></select></label>
      <label>Teilnehmende<input value={sceneParticipantsDraft} onChange={e => { setSceneParticipantsDraft(e.target.value); setScene(v => ({ ...v, participants: e.target.value.split(",").map(x => x.trim()).filter(Boolean).slice(0, 8) })); }} placeholder="Qiqi, You" /></label>
      <label>Ort / Schauplatz<input value={scene.location} maxLength={180} onChange={e => setScene(v => ({ ...v, location: e.target.value }))} placeholder="z. B. gemütliches Wohnzimmer" /></label>
      <label>Atmosphäre<input value={scene.atmosphere} maxLength={180} onChange={e => setScene(v => ({ ...v, atmosphere: e.target.value }))} placeholder="z. B. ruhig, warm und entspannt" /></label>
      <label>Aktueller Szenenmoment<textarea rows={2} value={scene.currentAction} maxLength={240} onChange={e => setScene(v => ({ ...v, currentAction: e.target.value }))} placeholder="Was passiert gerade?" /></label>
      <label>Emotionaler Ton<input value={scene.emotionalTone} maxLength={80} onChange={e => setScene(v => ({ ...v, emotionalTone: e.target.value }))} placeholder="z. B. liebevoll und verspielt" /></label>
      <div className="range-setting"><div><b>Intensität</b><span>{scene.intensity}/5</span></div><input type="range" min="0" max="5" step="1" value={scene.intensity} onChange={e => setScene(v => ({ ...v, intensity: Number(e.target.value) }))} /><small>Steuert nur das Tempo und die emotionale Intensität, keine Zustimmung.</small></div>
      <label className="toggle-row"><input type="checkbox" checked={scene.consentEstablished} onChange={e => setScene(v => ({ ...v, consentEstablished: e.target.checked }))} /> Einvernehmlicher Szenenrahmen wurde ausdrücklich vereinbart</label>
      <label>Grenzen / Dinge, die vermieden werden sollen<textarea rows={3} value={sceneBoundariesDraft} onChange={e => { setSceneBoundariesDraft(e.target.value); setScene(v => ({ ...v, boundaries: e.target.value.split("\n").map(x => x.trim()).filter(Boolean).slice(0, 20) })); }} placeholder="Eine Grenze pro Zeile" /></label>
      <label>Szenenzusammenfassung<textarea rows={3} value={scene.summary} maxLength={1200} onChange={e => setScene(v => ({ ...v, summary: e.target.value }))} placeholder="Wichtige Ereignisse und Kontinuität …" /></label>
      {scene.previousEvents.length > 0 && <div className="scene-event-log"><b>Letzte Szenenereignisse</b>{scene.previousEvents.slice(-6).map((event, index) => <p key={`${index}-${event}`}>{event}</p>)}</div>}
      <div className="scene-actions"><button className="secondary" onClick={() => setScene(v => startScene(v, nsfwMode))}>Szene starten / fortsetzen</button><button className="secondary" onClick={() => setScene(v => ({ ...v, summary: createSceneSummary(v) }))}>Zusammenfassung erzeugen</button><button className="secondary" onClick={() => setScene(v => endScene(v))}>Szene beenden</button></div>
      <p className="modal-note">Die Szene bleibt getrennt von Qiqis Stimmung. NSFW-Phasen sind nur bei aktiviertem NSFW-Modus verfügbar. Die Szenenlogik hält Inhalte nicht-grafisch.</p>
    </section></div>}

    {settings && <div className="shade"><section className="modal"><div className="modalhead"><div><small>KONFIGURATION</small><h2>Einstellungen</h2></div><button onClick={() => setSettings(false)}><X /></button></div><div className="setup-info"><div className="range-setting"><div><b>NSFW-Modus</b><span>{nsfwMode ? "Aktiviert" : "Deaktiviert"}</span></div><label className="toggle-row"><input type="checkbox" checked={nsfwMode} onChange={e => setNsfwMode(e.target.checked)} /> Erwachsene, einvernehmliche Gespräche erlauben</label><small>Wenn deaktiviert, bleibt Qiqis Unterhaltung nicht explizit.</small></div><div className="developer-test-panel"><div className="developer-test-heading"><div><b>Developer Test Mode</b><small>Manuelle Steuerung für Mood- und Roleplay-Tests</small></div><label className="toggle-row"><input type="checkbox" checked={developerTest.enabled} onChange={e => setDeveloperTest(v => ({ ...v, enabled: e.target.checked }))} /> Aktiv</label></div><label>Mood Override<select value={developerTest.moodOverride} disabled={!developerTest.enabled} onChange={e => setDeveloperTest(v => ({ ...v, moodOverride: e.target.value as MoodOverride }))}><option value="auto">Automatisch (Qiqi entscheidet)</option>{moodOptions.filter(([key]) => key !== "horny" || nsfwMode).map(([key, value]) => <option key={key} value={key}>{value.label} ({key})</option>)}</select></label><label className="toggle-row"><input type="checkbox" checked={developerTest.roleplayActive} disabled={!developerTest.enabled || !nsfwMode} onChange={e => setDeveloperTest(v => ({ ...v, roleplayActive: e.target.checked }))} /> Roleplay-Testzustand aktiv</label>
                  <small>Roleplay ist ein separater Gesprächszustand. Aktivieren bedeutet, dass Qiqi ein bereits vereinbartes erwachsenes Szenario fortführt; es ersetzt keine Zustimmung und startet keine Szene ohne Kontext.</small>
                  {([ ["flirtInitiative", "Flirtinitiative", "Wie oft Qiqi selbst flirtet"], ["sexualConfidence", "Direktheit", "Wie selbstbewusst sie Interesse ausdrückt"], ["complimentFrequency", "Komplimente", "Wie häufig sie persönliche Komplimente macht"], ["teasingIntensity", "Neckereien", "Wie verspielt und frech sie ist"], ["intimacyPacing", "Intimitätstempo", "Wie schnell sie persönlichere Themen anspricht"] ] as const).map(([key, label, hint]) => <div className="range-setting" key={key}><div><b>{label}</b><span>{developerTest[key]}/100</span></div><input type="range" min="0" max="100" step="5" value={developerTest[key]} disabled={!developerTest.enabled} onChange={e => setDeveloperTest(v => ({ ...v, [key]: Number(e.target.value) }))} /><small>{hint}</small></div>)}
                  <button className="secondary" disabled={!developerTest.enabled} onClick={() => { setDeveloperTest(defaultDeveloperTest); setMood("neutral"); }}>Testmodus zurücksetzen</button></div><strong>Lokale KI-Modelle</strong><p>Wähle, welches Qwen3-Modell Qiqi verwenden soll. Jedes Modell wird separat im lokalen App-Datenordner gespeichert; beim Wechsel wird der laufende, von Qiqi gestartete llama-server ersetzt.</p><label>Modell auswählen<select value={selectedModelId} onChange={e => setSelectedModelId(e.target.value as LocalModelId)} disabled={installingAi}>{localModelOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label><p className="modal-note">{localModelOptions.find(option => option.id === selectedModelId)?.detail}. Beide Modelle benötigen jeweils zusätzlichen Speicherplatz. Die Uncensored-GGUF-Datei ist IQ4_NL und stammt aus einer Konvertierung des backpropSukuna-Modells. Die Auswahl wird erst mit dem Button unten heruntergeladen und aktiviert.</p><button className="primary" disabled={installingAi} onClick={() => void installAndStartSelectedModel()}>{installingAi ? "Modell wird vorbereitet …" : "Ausgewähltes Modell herunterladen & starten"}</button><button className="danger" disabled={installingAi} onClick={() => void deleteSelectedModel()}>{installingAi ? "Bitte warten …" : "Ausgewähltes Modell löschen"}</button>{setupProgress && <p className="setup-progress">{setupProgress}</p>}</div><label>Lokaler AI-Endpunkt<input value={endpoint} onChange={e => setEndpoint(e.target.value)} /></label><label>Modellname<input value={model} onChange={e => setModel(e.target.value)} /></label><details><summary>Manuelle Pfade (optional)</summary><label>Pfad zu llama-server.exe<input value={llamaServerPath} onChange={e => setLlamaServerPath(e.target.value)} placeholder="Automatisch nach Setup gesetzt" /></label><label>Pfad zum GGUF-Modell<input value={modelPath} onChange={e => setModelPath(e.target.value)} placeholder="Automatisch nach Setup gesetzt" /></label><button className="primary" onClick={async () => { try { const result = await invoke<string>("start_llama_server", { serverPath: llamaServerPath, modelPath }); setRuntimeStatus(result); window.setTimeout(() => void ping(), 3500); } catch (e) { setRuntimeStatus(String(e)); } }}>Vorhandene lokale KI starten</button></details>{runtimeStatus && <p>{runtimeStatus}</p>}<button className="primary" onClick={() => { setSettings(false); void ping(); }}>Speichern & prüfen</button></section></div>}

    {characterManager && <div className="shade" onMouseDown={e => { if (e.target === e.currentTarget) setCharacterManager(false); }}><section className="modal character-modal"><div className="modalhead"><div><small>DEIN PERSÖNLICHER COMPANION</small><h2>Qiqis Charakter</h2></div><button onClick={() => setCharacterManager(false)} title="Schließen"><X /></button></div><p className="character-intro">Passe Qiqis Persönlichkeit an. Änderungen werden automatisch lokal gespeichert und bei der nächsten Nachricht an das lokale Sprachmodell übergeben.</p><div className="character-form"><div className="form-pair"><label>Name<input value={character.name} maxLength={32} onChange={e => setCharacter(v => ({ ...v, name: e.target.value }))} /></label><label>Alter<input type="number" min="18" max="99" value={character.age} onChange={e => setCharacter(v => ({ ...v, age: Math.max(18, Math.min(99, Number(e.target.value) || 18)) }))} /></label></div><label>Persönlichkeit<textarea rows={3} value={character.personality} onChange={e => setCharacter(v => ({ ...v, personality: e.target.value }))} placeholder="Wie ist sie grundsätzlich?" /></label><label>Charaktereigenschaften<textarea rows={2} value={character.traits} onChange={e => setCharacter(v => ({ ...v, traits: e.target.value }))} placeholder="z. B. mutig, schüchtern, neugierig …" /></label><label>Schreib- und Gesprächsstil<textarea rows={3} value={character.speechStyle} onChange={e => setCharacter(v => ({ ...v, speechStyle: e.target.value }))} placeholder="Wie soll sie sprechen?" /></label><div className="form-pair"><label>Vorlieben<textarea rows={3} value={character.likes} onChange={e => setCharacter(v => ({ ...v, likes: e.target.value }))} placeholder="Was mag sie?" /></label><label>Abneigungen<textarea rows={3} value={character.dislikes} onChange={e => setCharacter(v => ({ ...v, dislikes: e.target.value }))} placeholder="Was mag sie nicht?" /></label></div><label>Hintergrundgeschichte<textarea rows={4} value={character.backstory} onChange={e => setCharacter(v => ({ ...v, backstory: e.target.value }))} placeholder="Ihre Geschichte, Alltag und Ziele …" /></label><label>Eigene Begrüßung<textarea rows={2} value={character.greeting} onChange={e => setCharacter(v => ({ ...v, greeting: e.target.value }))} placeholder="Was sagt sie beim ersten Öffnen?" /></label><div className="range-setting"><div><b>Flirtintensität</b><span>{character.flirtLevel}/5</span></div><input type="range" min="0" max="5" step="1" value={character.flirtLevel} onChange={e => setCharacter(v => ({ ...v, flirtLevel: Number(e.target.value) }))} /><small>0 = gar nicht · 5 = deutlich verspielt</small></div><div className="range-setting"><div><b>Zuneigung</b><span>{character.affectionLevel}/5</span></div><input type="range" min="0" max="5" step="1" value={character.affectionLevel} onChange={e => setCharacter(v => ({ ...v, affectionLevel: Number(e.target.value) }))} /><small>Wie offen sie Wärme und Nähe zeigt</small></div><div className="range-setting"><div><b>Eigenständigkeit</b><span>{character.independence}/5</span></div><input type="range" min="0" max="5" step="1" value={character.independence} onChange={e => setCharacter(v => ({ ...v, independence: Number(e.target.value) }))} /><small>0 = sehr angepasst · 5 = klare eigene Meinung</small></div></div><div className="behavior-panel"><h3>Eigenwilligkeit & Emotionen</h3><p>Diese Werte steuern, wie direkt, frech und stur Qiqi reagiert. Sie werden lokal gespeichert.</p>{([ ["Kritikbereitschaft","criticism"], ["Sturheit","stubbornness"], ["Sarkasmus & Frechheit","sarcasm"], ["Reizbarkeit","irritability"], ["Rückzugsbereitschaft","withdrawal"] ] as const).map(([label,key]) => <div className="range-setting" key={key}><div><b>{label}</b><span>{behavior[key]}%</span></div><input type="range" min="0" max="100" value={behavior[key]} onChange={e => setBehavior(b => ({ ...b, [key]: Number(e.target.value) }))} /></div>)}<label>Maximale Rückzugsdauer<select value={behavior.maxPauseMinutes} onChange={e => setBehavior(b => ({ ...b, maxPauseMinutes: Number(e.target.value) }))}><option value={5}>5 Minuten</option><option value={15}>15 Minuten</option><option value={30}>30 Minuten</option><option value={60}>60 Minuten</option></select></label><p>Aktuelle Frustration: {behavior.frustration}%</p>{behavior.upsetUntil > Date.now() ? <button className="secondary" onClick={() => setBehavior(b => ({ ...b, upsetUntil: 0, frustration: Math.max(0, b.frustration - 20) }))}>Rückzug manuell beenden</button> : <small>Qiqi ist aktuell nicht im Rückzug.</small>}</div><div className="character-actions"><button className="secondary" onClick={() => setCharacter(defaultCharacter)}>Standard wiederherstellen</button><button className="primary" onClick={() => setCharacterManager(false)}>Fertig</button></div></section></div>}

    {memoryManager && <div className="shade" onMouseDown={e => { if (e.target === e.currentTarget) setMemoryManager(false); }}><section className="modal image-modal"><div className="modalhead"><div><small>LOKALES LANGZEITGEDÄCHTNIS</small><h2>Qiqis Erinnerungen</h2></div><button onClick={() => setMemoryManager(false)}><X /></button></div><div className="upload-panel"><h3><BookOpen size={16} /> Erinnerung hinzufügen</h3><label>Information<textarea className="memory-input" rows={2} value={newMemory} onChange={e => setNewMemory(e.target.value)} placeholder="z. B. Ich mag ruhige Musik." /></label><button className="primary" onClick={() => { const value = newMemory.trim(); if (value) { setMemories(v => [...v, { id: crypto.randomUUID(), text: value, createdAt: Date.now(), source: "manual" }]); setNewMemory(""); } }}>Erinnerung speichern</button></div><div className="saved-images-head"><h3>Gespeicherte Erinnerungen</h3><span>{memories.length}</span></div>{memories.length === 0 ? <p className="empty-images">Noch keine Erinnerungen gespeichert.</p> : <div className="memory-list">{memories.map(m => <article className="memory-item" key={m.id}><div><p>{m.text}</p><small>{m.source === "auto" ? "Automatisch erkannt" : "Manuell gespeichert"}</small></div><button className="delete-image" onClick={() => setMemories(v => v.filter(x => x.id !== m.id))}><Trash2 size={15} /></button></article>)}</div>}<p className="modal-note">Qiqi schlägt automatisch bis zu zwei langfristig nützliche Fakten pro Nachricht vor. Die Modellvorschläge werden lokal gespeichert; prüfe sie gelegentlich und lösche Unpassendes. Chat und Erinnerungen bleiben auf diesem Gerät.</p></section></div>}

    {imageManager && <div className="shade" onMouseDown={e => { if (e.target === e.currentTarget) setImageManager(false); }}><section className="modal image-modal"><div className="modalhead"><div><small>QIQIS ERSCHEINUNGSBILDER</small><h2>Bilder verwalten</h2></div><button onClick={() => setImageManager(false)} title="Schließen"><X /></button></div>
      <div className="upload-panel"><h3><Plus size={16} /> Neues Reaktionsbild</h3><label>Bilddatei<input id="reaction-image-file" type="file" accept="image/*" onChange={e => setSelectedFile(e.target.files?.[0] || null)} /></label><div className="form-pair"><label>Darstellungsstil<select value={newStyle} onChange={e => setNewStyle(e.target.value as ImageStyle)}><option value="chibi">Chibi</option><option value="realistic">Realistisch</option></select></label><label>Mood<select value={newMood} onChange={e => setNewMood(e.target.value as Mood)}>{moodOptions.filter(([key]) => key !== "horny" || nsfwMode).map(([key, value]) => <option key={key} value={key}>{value.label} ({key})</option>)}</select></label></div><label>Outfit-Zuordnung<select value={newOutfit} onChange={e => setNewOutfit(e.target.value as Outfit)}>{outfits.map(o => <option key={o}>{o}</option>)}</select></label>{selectedFile && <div className="selected-file"><ImageIcon size={15} />{selectedFile.name}</div>}<button className="primary" onClick={() => void addReactionImage()}>Bild hinzufügen</button>{imageError && <p className="error-text">{imageError}</p>}</div>
      <div className="saved-images-head"><h3>Gespeicherte Bilder</h3><span>{images.length} Bilder</span></div>{images.length === 0 ? <p className="empty-images">Noch keine eigenen Reaktionsbilder hinzugefügt.</p> : <div className="reaction-list">{images.map(image => <article className="reaction-item" key={image.id}><img src={image.dataUrl} alt={image.name} /><div className="reaction-meta"><strong>{image.name}</strong><span>{moodMap[image.mood].label} · {image.style === "chibi" ? "Chibi" : "Realistisch"} · Outfit: {image.outfit || "Alltag"}</span></div><button className="delete-image" onClick={() => void deleteReactionImage(image.id)} title="Bild löschen"><Trash2 size={15} /></button></article>)}</div>}
      <p className="modal-note">Bilder werden lokal gespeichert. Ein Bild wird nur angezeigt, wenn Mood, Stil und Outfit übereinstimmen. So werden keine unterschiedlichen Outfits vermischt.</p>
    </section></div>}
  </main>;
}
