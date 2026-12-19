/**
 * `HeaderNav.svelte` 的类型声明。
 *
 * 编辑器里的 Svelte 虚拟 TSX 生成失败时会回退成 `Error` 类型，导致
 * `Header.astro` 中的 `<HeaderNav />` 报 ts(2604)。
 * 开启 `allowArbitraryExtensions` 后，TypeScript 会优先使用这里的声明。
 * 仅影响类型检查，运行时仍由 Vite 加载 `HeaderNav.svelte`。
 */
type HeaderNavProps = {
	/** Astro 插槽内容（`slot="avatar"`） */
	children?: unknown;
};

declare const HeaderNav: (props: HeaderNavProps) => any;

export default HeaderNav;
