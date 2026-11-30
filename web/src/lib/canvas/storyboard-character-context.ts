import type { StoryboardRow } from "@/types/canvas";

const EMPTY_STORYBOARD_SOUND_FIELD = /^(?:[-—/]|无|暂无|无台词|无旁白|无对白|无音效|（无）|\(无\))$/;

function cleanStoryboardSoundField(value: string | undefined) {
    const trimmed = value?.trim() || "";
    return EMPTY_STORYBOARD_SOUND_FIELD.test(trimmed) ? "" : trimmed;
}

export function storyboardCharacterContext(row: Pick<StoryboardRow, "characters">) {
    const people = (row.characters || []).filter(character => !character.characterAssetId || character.characterDescription);
    const descriptions = people.filter(character => character.characterName.trim()).map(character => `${character.characterName.trim()}：${character.characterDescription?.trim() || "沿用已确认人物外观"}`);
    return descriptions.length ? `当前人物要求（人物细节以此为准）：\n${descriptions.join("\n")}` : "";
}

export function storyboardRowPrompt(row: StoryboardRow, kind: "image" | "video") {
    const video = kind === "video";
    let prompt = (video ? row.videoMotionPrompt : row.imageGenerationPrompt)?.trim() || row.plotDescription?.trim() || "";
    if (!prompt) return "";
    const append = (label: string, value?: string) => {
        const text = value?.trim();
        if (text && !prompt.includes(text)) prompt += `\n${label}：${text}`;
    };
    append("景别", row.shotSize);
    append("机位", row.camera);
    if (video) append("运动", row.motion);
    append("光线与氛围", row.lightingAndAtmosphere);
    append("表演调度", row.performanceBlocking);
    if (video) {
        append("节拍", row.timeBeats);
        append("台词/旁白", cleanStoryboardSoundField(row.dialogue));
        append("音效", cleanStoryboardSoundField(row.audioEffects));
        append("落幅", row.continuityOut);
    }
    const characters = storyboardCharacterContext(row);
    return characters && !prompt.includes(characters) ? `${prompt}\n\n${characters}` : prompt;
}
