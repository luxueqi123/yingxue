import type { DirectorLight, DirectorObject, DirectorScene, DirectorShot } from "@/types/director";
import type { PrevisScene, PrevisShot } from "@/types/previs";
import { directorSceneForShot, savedWorldEngineShot } from "./director-shot-state";
import { directorCameraMotionFrames } from "./director-camera-motion";

/** Convert only the selected shot's staging, preserving the original document. */
export function directorToWorldEngine(scene: DirectorScene): PrevisScene {
    const saved = savedWorldEngineShot(scene, scene.activeShotId);
    const shot = scene.shots.find((item) => item.id === scene.activeShotId) || scene.shots[0];
    const selected = directorSceneForShot(scene, shot?.id || scene.activeShotId);
    function convertShot(value: DirectorShot): PrevisShot {
        const { stage: _stage, actorStates: _actorStates, ...fields } = value;
        return { ...fields, legacyCameraMove: value.cameraMove, cameraMove: supportedMove(value.cameraMove) };
    }
    if (saved) {
        // Native procedurally generated sets remain editable in the world; shared
        // actors, lights, camera and timing are always taken from the latest shot.
        return structuredClone({
            ...saved,
            title: scene.title,
            activeShotId: scene.activeShotId,
            updatedAt: scene.updatedAt,
            objects: [...selected.objects, ...saved.objects.filter((object) => object.kind === "layout" || object.kind === "prop")],
            lights: [...selected.lights, ...saved.lights.filter((light) => light.type === "hemisphere")],
            cameras: [...saved.cameras.map((camera) => scene.cameras.find((item) => item.id === camera.id) ?? camera), ...scene.cameras.filter((camera) => camera.id === shot?.cameraId && !saved.cameras.some((item) => item.id === camera.id))],
            shots: saved.shots.map((item) => (item.id === shot?.id ? { ...item, name: shot.name, duration: shot.duration, cameraId: shot.cameraId, cameraMove: supportedMove(shot.cameraMove) } : item)),
        });
    }
    return structuredClone({
        id: scene.id,
        version: 1,
        title: scene.title,
        background: scene.background,
        environmentIntensity: scene.environmentIntensity,
        environment: scene.environment,
        groundVisible: scene.groundVisible,
        gridVisible: scene.gridVisible,
        objects: selected.objects,
        lights: selected.lights,
        cameras: scene.cameras
            .filter((camera) => camera.id === shot?.cameraId)
            .map((camera) => ({ ...camera, keyframes: shot && supportedMove(shot.cameraMove) !== shot.cameraMove && !camera.keyframes.length ? directorCameraMotionFrames(camera, shot.cameraMove, shot.duration) : camera.keyframes })),
        shots: shot ? [convertShot(shot)] : [],
        activeShotId: shot?.id || scene.activeShotId,
        createdAt: scene.createdAt,
        updatedAt: scene.updatedAt,
    });
}

function supportedMove(move: DirectorShot["cameraMove"]): PrevisShot["cameraMove"] {
    return ["truck_left", "truck_right", "pedestal_up", "pedestal_down"].includes(move) ? "static" : (move as PrevisShot["cameraMove"]);
}

// All shots remain addressable by the canvas output handler. Only the active
// native world is projected; other worlds stay attached to their source shot.
export function directorCanvasDocument(director: DirectorScene, existing?: PrevisScene): PrevisScene {
    const active = directorToWorldEngine(director);
    const shots = director.shots.map((shot): PrevisShot => {
        const prior = existing?.shots.find((item) => item.id === shot.id);
        const { stage: _stage, actorStates: _actorStates, ...fields } = shot;
        return { ...fields, previewNodeId: prior?.previewNodeId, depthNodeId: prior?.depthNodeId, depthVideoNodeId: prior?.depthVideoNodeId, clayVideoNodeId: prior?.clayVideoNodeId, cameraMove: supportedMove(shot.cameraMove) };
    });
    return { ...active, shots, director };
}

/** Merge the latest production document, retaining row bindings and untouched shots. */
export function worldEngineToDirector(base: DirectorScene, world: PrevisScene): DirectorScene {
    if (base.id !== world.id) throw new Error("World engine scene mismatch");
    const key = Object.entries(base.worldEngine || {}).find(([, item]) => item.shots.some((shot) => world.shots.some((next) => next.id === shot.id)))?.[0] || base.activeShotId;
    const source = base.shots.find((shot) => shot.id === key);
    const lights = world.lights.flatMap((light): DirectorLight[] => (light.type === "hemisphere" ? [] : [{ ...light, type: light.type }]));
    const objects = world.objects.flatMap((object): DirectorObject[] => {
        if (object.kind === "layout" || object.kind === "prop") return [];
        const original = base.objects.find((item) => item.id === object.id);
        return [{ ...original, ...object, kind: object.kind }];
    });
    const updated = world.shots.map((shot): DirectorShot => {
        const original = base.shots.find((item) => item.id === shot.id);
        const aspectRatio = shot.aspectRatio ?? original?.aspectRatio;
        const cameraMove = shot.cameraMove === "static" && shot.legacyCameraMove && supportedMove(shot.legacyCameraMove) === "static" ? shot.legacyCameraMove : shot.cameraMove;
        return {
            sourceStoryboardNodeId: source?.sourceStoryboardNodeId,
            sourceStoryboardRowId: source?.sourceStoryboardRowId,
            sourceFingerprint: source?.sourceFingerprint,
            ...original,
            ...shot,
            cameraMove,
            aspectRatio,
            actorStates: undefined,
            stage: { objects, lights },
        };
    });
    return {
        ...base,
        title: world.title,
        updatedAt: world.updatedAt,
        activeShotId: world.activeShotId,
        objects,
        lights,
        cameras: [...base.cameras.map((camera) => ({ ...camera, ...world.cameras.find((item) => item.id === camera.id) })), ...world.cameras.filter((camera) => !base.cameras.some((item) => item.id === camera.id))],
        shots: [...base.shots.map((shot) => updated.find((next) => next.id === shot.id) || shot), ...updated.filter((shot) => !base.shots.some((item) => item.id === shot.id))],
        worldEngine: { ...base.worldEngine, [key]: structuredClone(world) },
    };
}
