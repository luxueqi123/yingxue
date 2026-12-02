import { describe, expect, it } from "bun:test";
import { createDirectorSceneFromTemplate } from "../src/lib/canvas/director/director-templates";
import { directorCanvasDocument, directorToWorldEngine, worldEngineToDirector } from "../src/lib/canvas/director/director-world-engine";
import { rememberDirectorStage, switchDirectorShot } from "../src/lib/canvas/director/director-timeline";
import { createDirectorActor } from "../src/lib/canvas/director/director-scene-data";

describe("director, world engine and persisted canvas document", () => {
    it("keeps edits, cameras, world-only sets and canvas references scoped to their shot across reopening", () => {
        const first = createDirectorSceneFromTemplate("empty", "访谈");
        first.objects.push(createDirectorActor("采访者"));
        const firstId = first.activeShotId;
        const next = rememberDirectorStage(first);
        const secondCamera = { ...structuredClone(first.cameras[0]), id: "second-camera" };
        next.cameras.push(secondCamera);
        next.shots.push({ ...next.shots[0], id: "second", cameraId: secondCamera.id, name: "近景" });
        const second = switchDirectorShot(next, "second");
        second.objects.push(createDirectorActor("嘉宾"));
        const world = directorToWorldEngine(second);
        expect(world.shots.map((shot) => shot.id)).toEqual(["second"]);
        world.objects[1].name = "改名";
        world.objects.push({ ...world.objects[0], id: "world-prop", kind: "prop", propId: "chair" });
        const edited = worldEngineToDirector(second, world);
        expect(edited.objects.map((obj) => obj.name)).toEqual(["采访者", "改名"]);
        const old = directorCanvasDocument(edited);
        old.shots[0].previewNodeId = "first-frame";
        old.shots[1].clayVideoNodeId = "second-video";
        const document = JSON.parse(JSON.stringify(directorCanvasDocument(edited, old)));
        expect(document.shots[0].previewNodeId).toBe("first-frame");
        expect(document.shots[1].clayVideoNodeId).toBe("second-video");
        const other = switchDirectorShot(document.director, firstId);
        expect(other.objects.map((obj) => obj.name)).toEqual(["采访者"]);
        expect(directorToWorldEngine(other).objects.some((obj) => obj.id === "world-prop")).toBe(false);
        const back = switchDirectorShot(other, "second");
        expect(directorToWorldEngine(back).objects.some((obj) => obj.id === "world-prop")).toBe(true);
        expect(directorToWorldEngine(back).shots[0].cameraId).toBe("second-camera");
    });
});
