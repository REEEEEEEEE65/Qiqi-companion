import { buildPersonaPrompt, type PersonaContext } from "./personality";
import { buildSceneContext, type SceneState } from "./sceneManager";

/** Combines Qiqi's stable persona, memories, runtime settings and current scene. */
export function buildQiqiContext(persona: PersonaContext, scene: SceneState): string {
  const sceneRoleplayIsActive = scene.active && scene.consentEstablished && scene.phase === "roleplay";
  const roleplayActive = persona.nsfwMode && (persona.roleplayActive === true || sceneRoleplayIsActive);

  return buildPersonaPrompt({
    ...persona,
    roleplayActive,
    sceneContext: buildSceneContext(scene, persona.nsfwMode),
  });
}
