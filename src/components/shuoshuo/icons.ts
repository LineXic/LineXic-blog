/**
 * 说说卡片用到的内联 SVG 图标（24×24 描边风格，颜色跟随 currentColor）。
 *
 * 项目没有引入 FontAwesome，所以这里统一用内联 SVG，避免额外网络请求。
 */
const stroke = (paths: string) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;

export const ICONS = {
    image: stroke(
        '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m4.5 16.5 4.2-4.2a2 2 0 0 1 2.8 0L19 20"/>',
    ),
    video: stroke(
        '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9.2 5 2.8-5 2.8z"/>',
    ),
    music: stroke(
        '<path d="M9 17.5V6.2l9.5-2v11"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16" cy="15.5" r="2.5"/>',
    ),
    link: stroke(
        '<path d="M10.5 13.5a4.5 4.5 0 0 0 6.4 0l2.1-2.1a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M13.5 10.5a4.5 4.5 0 0 0-6.4 0l-2.1 2.1a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
    ),
    comment: stroke(
        '<path d="M21 11.5A8.4 8.4 0 0 1 12.6 20H8.5L4 23v-4.3A8.4 8.4 0 1 1 21 11.5z"/><circle cx="8.6" cy="11.8" r="1.05" fill="currentColor" stroke="none"/><circle cx="12.5" cy="11.8" r="1.05" fill="currentColor" stroke="none"/><circle cx="16.4" cy="11.8" r="1.05" fill="currentColor" stroke="none"/>',
    ),
    external: stroke(
        '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18.5 14.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7.5a2 2 0 0 1 2-2h3.5"/>',
    ),
    close: stroke('<path d="M18 6 6 18M6 6l12 12"/>'),
    chevronLeft: stroke('<path d="m15 5-7 7 7 7"/>'),
    chevronRight: stroke('<path d="m9 5 7 7-7 7"/>'),
} as const;

export type IconName = keyof typeof ICONS;
