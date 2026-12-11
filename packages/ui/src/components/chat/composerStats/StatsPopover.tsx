import React from 'react';
import { createPortal } from 'react-dom';

type StatsPopoverProps = {
    /** 触发器元素，用于定位与关闭后焦点返还 */
    anchorRef: React.RefObject<HTMLElement | null>;
    open: boolean;
    onClose: () => void;
    /** role="dialog" 的描述性 aria-label */
    label: string;
    children: React.ReactNode;
    /** 面板宽度上限，默认 264px */
    maxWidth?: number;
};

const VIEWPORT_MARGIN = 12;
const TRIGGER_GAP = 8;

/**
 * 输入框下方状态栏的详情面板：
 * - portal 到 body，position: fixed，触发器正上方 8px、水平居中对齐
 * - 超出视口自动夹取（上下左右至少 12px）
 * - Esc / 面板外 pointerdown 关闭，关闭后焦点还给触发器
 */
export const StatsPopover: React.FC<StatsPopoverProps> = ({
    anchorRef,
    open,
    onClose,
    label,
    children,
    maxWidth = 264,
}) => {
    const panelRef = React.useRef<HTMLDivElement | null>(null);
    const [position, setPosition] = React.useState<{ left: number; top: number } | null>(null);

    // 两阶段定位：先离屏渲染拿到面板高度，再计算最终位置。若在渲染门上要求
    // position 已存在，而计算又依赖已渲染的面板，首次打开会互相等待而死锁。
    React.useLayoutEffect(() => {
        if (!open) {
            setPosition(null);
            return;
        }
        const compute = () => {
            const anchor = anchorRef.current;
            if (!anchor) return;
            const rect = anchor.getBoundingClientRect();
            const width = Math.min(maxWidth, window.innerWidth - VIEWPORT_MARGIN * 2);
            const panel = panelRef.current;
            const height = panel?.offsetHeight || 0;
            let left = rect.left + rect.width / 2 - width / 2;
            left = Math.max(VIEWPORT_MARGIN, Math.min(left, window.innerWidth - VIEWPORT_MARGIN - width));
            let top = rect.top - TRIGGER_GAP - height;
            if (height > 0 && top < VIEWPORT_MARGIN) {
                top = rect.bottom + TRIGGER_GAP;
            }
            top = Math.max(VIEWPORT_MARGIN, Math.min(top, window.innerHeight - VIEWPORT_MARGIN - Math.max(height, 40)));
            setPosition({ left, top });
        };
        compute();
        window.addEventListener('resize', compute);
        return () => window.removeEventListener('resize', compute);
    }, [open, anchorRef, maxWidth]);

    // Esc 关闭并把焦点还给触发器
    React.useEffect(() => {
        if (!open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.stopPropagation();
                onClose();
                anchorRef.current?.focus();
            }
        };
        document.addEventListener('keydown', onKeyDown, true);
        return () => document.removeEventListener('keydown', onKeyDown, true);
    }, [open, onClose, anchorRef]);

    // 面板外 pointerdown 关闭（面板与触发器内部不关）
    React.useEffect(() => {
        if (!open) return;
        const onPointerDown = (event: PointerEvent) => {
            const target = event.target as Node | null;
            if (!target) return;
            if (panelRef.current?.contains(target)) return;
            if (anchorRef.current?.contains(target)) return;
            onClose();
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        return () => document.removeEventListener('pointerdown', onPointerDown, true);
    }, [open, onClose, anchorRef]);

    // 定位完成后把焦点移入面板
    React.useEffect(() => {
        if (open && position) {
            panelRef.current?.focus();
        }
    }, [open, position]);

    if (!open) return null;

    const width = Math.min(maxWidth, window.innerWidth - VIEWPORT_MARGIN * 2);

    return createPortal(
        <div
            ref={panelRef}
            role="dialog"
            aria-label={label}
            tabIndex={-1}
            className="fixed z-[80] outline-none"
            style={{
                // 未完成测量前先离屏渲染（不可见），量完高度再落到最终位置
                left: position ? position.left : -9999,
                top: position ? position.top : -9999,
                width,
                backgroundColor: 'var(--surface-elevated)',
                border: '1px solid var(--interactive-border)',
                borderRadius: '10px',
                boxShadow: '0 12px 32px rgba(0, 0, 0, 0.24)',
            }}
        >
            {children}
        </div>,
        document.body,
    );
};
