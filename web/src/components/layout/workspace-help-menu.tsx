import { useState, type ReactNode } from "react";
import Menu from "antd/es/menu";
import Popover from "antd/es/popover";
import type { MenuProps } from "antd";
import { BookOpen, CircleHelp, Info, LifeBuoy, ShieldCheck, Sparkles, Tickets, Users } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { useAppearanceStore } from "@/stores/use-appearance-store";

export function WorkspaceHelpMenu({ collapsed, onNavigate, className }: { collapsed: boolean; onNavigate: () => void; className: string }) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const brand = useAppearanceStore((state) => state.appearance.brandName);
    const [open, setOpen] = useState(false);
    const [openKeys, setOpenKeys] = useState<string[]>([]);
    const changeOpen = (next: boolean) => {
        setOpen(next);
        if (!next) setOpenKeys([]);
    };
    const item = (to: string, label: string, icon?: ReactNode) => ({
        key: to,
        icon,
        label: <Link to={to}>{label}</Link>,
    });
    const items: MenuProps["items"] = [
        item("/about", t("creator.aboutUs"), <Info size={16} />),
        item("/help#tutorial", t("creator.tutorials"), <BookOpen size={16} />),
        {
            key: "rights",
            label: t("creator.privacyAndRights"),
            icon: <ShieldCheck size={16} />,
            popupClassName: "workspace-help-submenu",
            children: [
                item("/terms", t("creator.userAgreement")),
                item("/privacy", t("creator.dataPrivacy")),
                item("/legal/refund", t("creator.refundPolicy")),
                item("/legal/acceptable-use", t("creator.acceptableUse")),
                item("/help#rights", t("creator.accountRights")),
                item("/help#benefits", t("creator.serviceBenefits")),
                {
                    type: "group",
                    key: "rights-information",
                    label: (
                        <div className="workspace-help-rights-note">
                            <strong>{t("creator.helpServicesTitle", { brand })}</strong>
                            <p>{t("creator.helpServicesProjects")}</p>
                            <p>{t("creator.helpServicesPlans")}</p>
                            <p>{t("creator.helpServicesAccount")}</p>
                        </div>
                    ),
                },
            ],
        },
        item("/help#support", t("creator.contactSupport"), <LifeBuoy size={16} />),
        item("/pricing", t("creator.contactSales"), <Tickets size={16} />),
        item("/help#community", t("creator.followCommunity"), <Users size={16} />),
        item("/help#join", t("creator.joinUs"), <Sparkles size={16} />),
    ];

    return (
        <Popover
            trigger="click"
            placement="rightBottom"
            arrow={false}
            open={open}
            onOpenChange={changeOpen}
            destroyOnHidden
            rootClassName="workspace-help-popover"
            content={
                <Menu
                    mode="vertical"
                    selectable={false}
                    items={items}
                    triggerSubMenuAction="click"
                    motion={{ motionAppear: false, motionEnter: false, motionLeave: false }}
                    openKeys={openKeys}
                    onOpenChange={setOpenKeys}
                    aria-label={t("creator.supportMenu")}
                    onKeyDown={(event) => {
                        if (event.key === "Escape" && !openKeys.length) changeOpen(false);
                    }}
                    onClick={({ key, domEvent }) => {
                        if (!domEvent.defaultPrevented) navigate(key);
                        changeOpen(false);
                        onNavigate();
                    }}
                />
            }
        >
            <button type="button" className={className} aria-haspopup="menu" aria-expanded={open} aria-label={t("creator.supportMenu")} title={t("creator.supportMenu")}>
                <CircleHelp aria-hidden size={16} />
                {!collapsed && t("creator.supportMenu")}
            </button>
        </Popover>
    );
}
