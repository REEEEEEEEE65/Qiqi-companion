export type Memory = { id: string; text: string; createdAt: number; source: "auto" | "manual" };
export type CharacterProfile = { name: string; age: number; personality: string; traits: string; speechStyle: string; likes: string; dislikes: string; backstory: string; greeting: string; flirtLevel: number; affectionLevel: number; independence: number };
export type Behavior = { criticism: number; stubbornness: number; sarcasm: number; irritability: number; withdrawal: number; maxPauseMinutes: number; upsetUntil: number; frustration: number };
export type Relationship = { familiarity: number; trust: number; affection: number; interactions: number };
