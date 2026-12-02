import { useMemo, useRef, useState, type ComponentProps } from "react";
import { canonicalize } from "json-canonicalize";
import { getRemoteCanvasProject } from "@/services/api/user-data";
import { CanvasDirectorWorkbench } from "./canvas-director-workbench";
import { CanvasPrevisWorkbench } from "../previs/canvas-previs-workbench";
import { directorToWorldEngine, worldEngineToDirector, directorCanvasDocument } from "@/lib/canvas/director/director-world-engine";
import type { DirectorScene, DirectorSceneOutput } from "@/types/director";
import type { CanvasConnection, CanvasNodeData } from "@/types/canvas";

type HostProps = ComponentProps<typeof CanvasPrevisWorkbench> & { nodeId?: string; nodes?: CanvasNodeData[]; connections?: CanvasConnection[] };

export function DirectorHost(props: HostProps) {
    const [worldOpen, setWorldOpen] = useState(false);
    const director = props.scene?.director;
    const latest = useRef(director);
    latest.current = director;
    const world = useMemo(() => (director && worldOpen ? directorToWorldEngine(director) : null), [director, worldOpen]);
    if (!director) return null;

    const publish = (document: DirectorScene) => {
        latest.current = document;
        props.onChange(directorCanvasDocument(document, props.scene ?? undefined));
    };
    const apply = async (output: DirectorSceneOutput) => {
        const scene = directorCanvasDocument(output.scene, props.scene ?? undefined);
        const shot = scene.shots.find((item) => item.id === output.shot.id);
        if (!shot) throw new Error("镜头已移除");
        await props.onApply({ ...output, scene, shot });
    };
    const flush = async () => {
        const expected = latest.current;
        try {
            await props.onFlush?.();
        } catch (error) {
            if (!expected || !props.canvasId) throw error;
            // A busy global sync can time out after this canvas write already reached the server.
            const { project } = await getRemoteCanvasProject(props.canvasId);
            const stored = project.previsScenes.find((item) => item.id === expected.id)?.director;
            if (!stored || canonicalize(stored) !== canonicalize(expected)) throw error;
        }
    };

    if (worldOpen && world) {
        return (
            <CanvasPrevisWorkbench
                {...props}
                scene={world}
                initialMode="animate"
                initialInspector="world"
                onClose={() => setWorldOpen(false)}
                onChange={(next) => {
                    if (latest.current) publish(worldEngineToDirector(latest.current, next));
                }}
                onApply={async (output) => {
                    if (!latest.current) throw new Error("镜头已移除");
                    publish(worldEngineToDirector(latest.current, output.scene));
                    await props.onApply(output);
                }}
            />
        );
    }
    return (
        <CanvasDirectorWorkbench
            {...props}
            scene={director}
            onFlush={flush}
            onChange={publish}
            onApply={apply}
            onOpenWorld={(document) => {
                publish(document);
                setWorldOpen(true);
            }}
        />
    );
}
