import { Modal } from "antd";
import { DIRECTOR_TEMPLATES, createDirectorSceneFromTemplate } from "@/lib/canvas/director/director-templates";
import { directorCanvasDocument } from "@/lib/canvas/director/director-world-engine";
import { useI18n } from "@/lib/canvas/director/director-locale";
import type { PrevisScene } from "@/types/previs";

export function DirectorProjectTemplate({ onCreate, onClose }: { onCreate: (scene: PrevisScene) => void; onClose: () => void }) {
    const { t } = useI18n();
    return (
        <Modal open onCancel={onClose} footer={null} width={560} title={t("canvasExtra.directorTpl.title")}>
            <div className="grid grid-cols-2 gap-2">
                {DIRECTOR_TEMPLATES.map((template) => (
                    <button
                        key={template.id}
                        type="button"
                        className="rounded-md border border-[var(--workspace-border)] px-3 py-2 text-left hover:bg-[var(--workspace-surface-strong)]"
                        onClick={() => {
                            onCreate(directorCanvasDocument(createDirectorSceneFromTemplate(template.id, template.name)));
                            onClose();
                        }}
                    >
                        {template.name}
                    </button>
                ))}
            </div>
        </Modal>
    );
}
