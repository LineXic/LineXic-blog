/**
 * 说说页面客户端逻辑。
 *
 * 结构：
 *  1. 工具函数（URL 解析、DOM 构造、缓存）
 *  2. 数据获取（Echo 接口 + localStorage 缓存 + 失败兜底）
 *  3. 字段规范化（把接口返回的原始数据整理成渲染需要的形状）
 *  4. 渲染（骨架屏 / 卡片 / 空态 / 错误态）
 *  5. 瀑布流多列布局（按容器宽度分列，不依赖绝对定位）
 *  6. 图片灯箱（原生 <dialog>）
 *  7. 「回复」按钮：把说说引用到 Twikoo 评论框
 */
import { SHUOSHUO_CONFIG as CONFIG } from "./config";
import { ICONS, type IconName } from "./icons";

/* ------------------------------------------------------------------ *
 * 类型
 * ------------------------------------------------------------------ */

type UnknownRecord = Record<string, unknown>;

interface LinkPreview {
    type: "WEBSITE" | "GITHUBPROJ" | "MUSIC";
    url: string;
    title: string;
    subtitle: string;
    badge: string;
    icon: IconName;
}

interface VideoFile {
    url: string;
    type: string;
}

interface MusicInfo {
    server: string;
    id: string;
    type: string;
}

interface Talk {
    id: string;
    author: string;
    avatar: string;
    content: string;
    createdAt: number;
    dateText: string;
    isoText: string;
    tags: string[];
    images: string[];
    videos: VideoFile[];
    extensionType: string;
    linkPreview: LinkPreview | null;
    musicInfo: MusicInfo | null;
    videoEmbedUrl: string;
    tickerText: string;
    tickerIcons: IconName[];
}

/* ------------------------------------------------------------------ *
 * 1. 工具函数
 * ------------------------------------------------------------------ */

function pad2(value: number): string {
    return String(value).padStart(2, "0");
}

/** 接口里的 JSON 字段有时是字符串、有时已经是对象，统一解析成对象 */
function parseMaybeJson(input: unknown): UnknownRecord | null {
    if (!input) return null;
    if (typeof input === "object") return input as UnknownRecord;
    if (typeof input === "string") {
        const text = input.trim();
        if (!text) return null;
        try {
            const parsed: unknown = JSON.parse(text);
            return parsed && typeof parsed === "object" ? (parsed as UnknownRecord) : null;
        } catch {
            return null;
        }
    }
    return null;
}

function toNumber(input: unknown): number {
    const value = Number(input);
    return Number.isFinite(value) ? value : 0;
}

/** 把相对路径 / 协议相对地址补全成完整地址 */
function resolveUrl(input: unknown): string {
    const raw = typeof input === "string" ? input.trim() : "";
    if (!raw) return "";
    if (/^https?:\/\//i.test(raw)) return raw;
    if (raw.startsWith("//")) return `https:${raw}`;
    if (raw.startsWith("/")) return `${CONFIG.mediaOrigin}${raw}`;
    return `${CONFIG.mediaOrigin}/${raw.replace(/^\/+/, "")}`;
}

/** 只允许 http(s) 链接，挡掉 javascript: / data: 之类 */
function safeHttpUrl(input: unknown): string {
    const resolved = resolveUrl(input);
    if (!resolved) return "";
    try {
        const url = new URL(resolved);
        return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
    } catch {
        return "";
    }
}

function hostOf(input: string): string {
    try {
        return new URL(input).host;
    } catch {
        return input;
    }
}

function debounce<T extends (...args: never[]) => void>(fn: T, delay: number): T {
    let timer = 0;
    return ((...args: Parameters<T>) => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => fn(...args), delay);
    }) as T;
}

function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    return node;
}

/** 创建内联 SVG 图标节点（用 innerHTML 是因为内容来自本文件的常量，不含外部输入） */
function icon(name: IconName, className?: string): SVGElement {
    const wrapper = el("span", className ? `shuoshuo-icon ${className}` : "shuoshuo-icon");
    wrapper.innerHTML = ICONS[name];
    const svg = wrapper.firstElementChild;
    if (svg instanceof SVGElement) {
        wrapper.remove();
        return svg;
    }
    return wrapper as unknown as SVGElement;
}

/* ------------------------------------------------------------------ *
 * 2. 缓存与数据获取
 * ------------------------------------------------------------------ */

function readCache(): UnknownRecord[] | null {
    try {
        const raw = window.localStorage.getItem(CONFIG.cacheKey);
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return null;
        const { ts, items } = parsed as { ts?: unknown; items?: unknown };
        if (!Array.isArray(items)) return null;
        if (Date.now() - toNumber(ts) > CONFIG.cacheDuration) return null;
        return items as UnknownRecord[];
    } catch {
        return null;
    }
}

/** 忽略有效期地读取缓存，用于请求失败时的兜底 */
function readStaleCache(): UnknownRecord[] | null {
    try {
        const raw = window.localStorage.getItem(CONFIG.cacheKey);
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        const items = (parsed as { items?: unknown } | null)?.items;
        return Array.isArray(items) ? (items as UnknownRecord[]) : null;
    } catch {
        return null;
    }
}

function writeCache(items: UnknownRecord[]): void {
    try {
        window.localStorage.setItem(
            CONFIG.cacheKey,
            JSON.stringify({ ts: Date.now(), items: items.slice(0, CONFIG.fetchLimit) }),
        );
    } catch {
        /* 隐私模式 / 配额不足时忽略 */
    }
}

async function fetchTalks(signal?: AbortSignal): Promise<UnknownRecord[]> {
    const response = await fetch(CONFIG.api, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ page: 1, pageSize: CONFIG.fetchLimit, search: "" }),
        signal,
    });
    if (!response.ok) {
        throw new Error(`请求说说接口失败：${response.status}`);
    }
    const payload: unknown = await response.json();
    const data = (payload as { code?: unknown; data?: { items?: unknown } } | null) ?? null;
    const items = data?.data?.items;
    if (data?.code !== 1 || !Array.isArray(items)) {
        throw new Error("说说接口返回格式不符合预期");
    }
    return (items as UnknownRecord[]).slice(0, CONFIG.fetchLimit);
}

async function loadTalks(signal?: AbortSignal): Promise<UnknownRecord[]> {
    const cached = readCache();
    if (cached) return cached;
    try {
        const items = await fetchTalks(signal);
        writeCache(items);
        return items;
    } catch (error) {
        // 请求失败时优先用过期缓存兜底，避免页面直接空白
        const stale = readStaleCache();
        if (stale) return stale;
        throw error;
    }
}

/* ------------------------------------------------------------------ *
 * 3. 字段规范化
 * ------------------------------------------------------------------ */

function getExtension(raw: UnknownRecord): UnknownRecord | null {
    return parseMaybeJson(raw.extension);
}

function getExtensionType(raw: UnknownRecord): string {
    const extension = getExtension(raw);
    const type = extension?.type;
    return typeof type === "string" ? type.toUpperCase() : "";
}

function getExtensionPayload(raw: UnknownRecord): UnknownRecord {
    const extension = getExtension(raw);
    return parseMaybeJson(extension?.payload) ?? {};
}

function getEchoFiles(raw: UnknownRecord): UnknownRecord[] {
    const files = raw.echo_files;
    if (!Array.isArray(files)) return [];
    const result: UnknownRecord[] = [];
    for (const entry of files) {
        if (!entry) continue;
        if (typeof entry === "object" && "file" in entry) {
            const file = (entry as { file?: unknown }).file;
            if (file && typeof file === "object") result.push(file as UnknownRecord);
        } else if (typeof entry === "object") {
            result.push(entry as UnknownRecord);
        }
    }
    return result;
}

function getImages(raw: UnknownRecord): string[] {
    return getEchoFiles(raw)
        .filter((file) => {
            const category = String(file.category ?? "").toLowerCase();
            const contentType = String(file.content_type ?? "").toLowerCase();
            return category === "image" || contentType.startsWith("image/");
        })
        .map((file) => safeHttpUrl(file.url))
        .filter(Boolean);
}

/**
 * Ech0 视频附件：echo_files[].file.category === "video"
 * （或 content_type 为 video/*），file.url 为视频直链。
 * 另外兼容 extension VIDEO 的 payload.url 直接指向 mp4/webm 等文件的情况。
 */
function getVideos(raw: UnknownRecord): VideoFile[] {
    const videos: VideoFile[] = [];
    const seen = new Set<string>();
    const push = (url: string, type: string) => {
        if (!url || seen.has(url)) return;
        seen.add(url);
        videos.push({ url, type });
    };

    for (const file of getEchoFiles(raw)) {
        const category = String(file.category ?? "").toLowerCase();
        const contentType = String(file.content_type ?? "").toLowerCase();
        if (category === "video" || contentType.startsWith("video/")) {
            push(safeHttpUrl(file.url), contentType.startsWith("video/") ? contentType : "");
        }
    }

    if (getExtensionType(raw) === "VIDEO") {
        const payload = getExtensionPayload(raw);
        const url = safeHttpUrl(payload.url);
        if (/\.(mp4|webm|ogg|ogv|mov|m4v)(\?|#|$)/i.test(url)) push(url, "");
    }
    return videos;
}

function getTags(raw: UnknownRecord): string[] {
    // Ech0 接口：tags 为 Tag 对象数组 [{ id, name, usage_count }]，无标签时字段省略；
    // 兼容 echo_tags 关联表形状 [{ tag: { name } }] 与纯字符串数组。
    const source = Array.isArray(raw.tags) ? raw.tags : raw.echo_tags;
    if (!Array.isArray(source)) return [];
    const names = source.map((tag) => {
        if (typeof tag === "string") return tag;
        const record = tag as UnknownRecord | null;
        const nested = record?.tag as UnknownRecord | null | undefined;
        return String(record?.name ?? nested?.name ?? "");
    });
    return [...new Set(names.map((tag) => tag.trim().replace(/^#+/, "").trim()).filter(Boolean))];
}

function formatDate(timestamp: number): string {
    if (!timestamp) return "";
    const ms = timestamp < 1e10 ? timestamp * 1000 : timestamp;
    const date = new Date(ms);
    if (Number.isNaN(date.getTime())) return "";
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function toIsoString(timestamp: number): string {
    if (!timestamp) return "";
    const ms = timestamp < 1e10 ? timestamp * 1000 : timestamp;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

/** 去掉 Markdown 标记，得到纯文本摘要 */
function summarize(content: string): string {
    return (
        content
            .replace(/#(.*?)\s/g, "")
            .replace(/\{.*?\}/g, "")
            .replace(/!\[.*?\]\(.*?\)/g, "")
            .replace(/\[([^\]]*?)\]\(.*?\)/g, "$1")
            .replace(/- \[ \]/g, "[]")
            .replace(/- \[x\]/gi, "[x]")
            .replace(/\s+/g, " ")
            .trim() || "..."
    );
}

/** 根据内容与扩展类型推导「这条说说包含什么」的图标集合 */
function deriveIcons(raw: UnknownRecord): IconName[] {
    const content = String(raw.content ?? "");
    const hasImageMarkdown = /!\[.*?\]\(.*?\)/.test(content);
    const hasLinkMarkdown = /\[.*?\]\(.*?\)/.test(content);
    const extensionType = getExtensionType(raw);
    const images = getImages(raw);

    const icons: IconName[] = [];
    if (images.length || hasImageMarkdown) icons.push("image");
    if (extensionType === "VIDEO" || getVideos(raw).length) icons.push("video");
    if (extensionType === "MUSIC") icons.push("music");
    if (extensionType === "WEBSITE" || hasLinkMarkdown) icons.push("link");
    if (extensionType === "GITHUBPROJ") icons.push("link");
    return [...new Set(icons)];
}

function repoNameFromUrl(url: string): string {
    const matched = url.match(/^https?:\/\/github\.com\/[^/]+\/([^/?#]+)/i);
    if (matched?.[1]) return matched[1];
    try {
        return new URL(url).pathname.split("/").filter(Boolean).pop() || url;
    } catch {
        return url;
    }
}

function getLinkPreview(raw: UnknownRecord): LinkPreview | null {
    const extensionType = getExtensionType(raw);
    const payload = getExtensionPayload(raw);

    if (extensionType === "WEBSITE") {
        const url = safeHttpUrl(payload.site ?? payload.url);
        if (!url) return null;
        return {
            type: "WEBSITE",
            url,
            title: String(payload.title || hostOf(url) || url),
            subtitle: hostOf(url),
            badge: "网站",
            icon: "link",
        };
    }

    if (extensionType === "GITHUBPROJ") {
        const url = safeHttpUrl(payload.repoUrl ?? payload.url);
        if (!url) return null;
        return {
            type: "GITHUBPROJ",
            url,
            title: String(payload.title || repoNameFromUrl(url)),
            subtitle: hostOf(url),
            badge: "GitHub",
            icon: "link",
        };
    }

    if (extensionType === "MUSIC") {
        const url = safeHttpUrl(payload.url ?? payload.link);
        if (!url) return null;
        return {
            type: "MUSIC",
            url,
            title: String(payload.title || "未知音乐"),
            subtitle: hostOf(url),
            badge: "音乐",
            icon: "music",
        };
    }

    return null;
}

function getMusicInfo(raw: UnknownRecord): MusicInfo | null {
    const payload = getExtensionPayload(raw);
    const server = String(payload.server ?? "").trim();
    const id = String(payload.id ?? "").trim();
    const type = String(payload.type ?? "song").trim() || "song";
    if (server && id) return { server, id, type };

    // 没有 server/id 时，尝试从网易云 / QQ 音乐链接里解析
    const link = String(payload.url ?? payload.link ?? "").trim();
    if (!link) return null;
    let derivedServer = "";
    if (link.includes("music.163.com")) derivedServer = "netease";
    if (link.includes("y.qq.com")) derivedServer = "tencent";
    const idMatch = link.match(/[?&]id=(\d+)/i) || link.match(/song\/(\d+)/i) || link.match(/songid=(\d+)/i);
    if (!derivedServer || !idMatch?.[1]) return null;
    return { server: derivedServer, id: idMatch[1], type };
}

function youtubeId(input: string): string {
    if (!input) return "";
    if (/^[a-zA-Z0-9_-]{11}$/.test(input)) return input;
    try {
        const url = new URL(input);
        if (url.hostname.includes("youtu.be")) return url.pathname.replace(/^\//, "");
        if (url.hostname.includes("youtube.com")) {
            return url.searchParams.get("v") || url.pathname.split("/").filter(Boolean).pop() || "";
        }
    } catch {
        return "";
    }
    return "";
}

function getVideoEmbedUrl(raw: UnknownRecord): string {
    const payload = getExtensionPayload(raw);
    const source = String(payload.videoId ?? payload.url ?? "").trim();
    if (!source) return "";
    const bvid = source.match(/(BV[0-9A-Za-z]+)/i);
    if (bvid?.[1]) {
        return `https://www.bilibili.com/blackboard/html5mobileplayer.html?bvid=${bvid[1]}&as_wide=1&high_quality=1&danmaku=0`;
    }
    const id = youtubeId(source);
    return id ? `https://www.youtube.com/embed/${id}` : "";
}

function normalizeTalk(raw: UnknownRecord, author: string, avatar: string): Talk {
    const createdAt = toNumber(raw.created_at);
    const content = String(raw.content ?? "");
    const extensionType = getExtensionType(raw);

    return {
        id: String(raw.id || `${createdAt}-${Math.random().toString(36).slice(2, 8)}`),
        author: String(raw.username || author || "站长"),
        avatar: safeHttpUrl(raw.avatar) || avatar,
        content,
        createdAt,
        dateText: formatDate(createdAt),
        isoText: toIsoString(createdAt),
        tags: getTags(raw),
        images: getImages(raw),
        videos: getVideos(raw),
        extensionType,
        linkPreview: getLinkPreview(raw),
        musicInfo: getMusicInfo(raw),
        videoEmbedUrl: extensionType === "VIDEO" ? getVideoEmbedUrl(raw) : "",
        tickerText: summarize(content),
        tickerIcons: deriveIcons(raw),
    };
}

function detailUrl(talk: Talk): string {
    return `${CONFIG.detailBase}${encodeURIComponent(talk.id)}`;
}

/**
 * 生成引用块，格式与常见 Markdown 引用一致。
 * 带附件时一并引用：图片用 Markdown 图片语法直接显示（最多 3 张，
 * 正文里已有的不重复），视频直链 Twikoo 无法内嵌播放，
 * 用可点击的「▶ 观看视频」链接代替（最多 3 个）。
 */
function quoteText(talk: Talk): string {
    const lines = talk.content
        .trim()
        .split("\n")
        .filter((line, index, all) => line.trim() || index < all.length - 1)
        .map((line) => `> ${line}`);

    const images = talk.images.filter((url) => url && !talk.content.includes(url));
    for (const url of images.slice(0, 3)) {
        lines.push(`> ![说说配图](<${url}>)`);
    }
    if (images.length > 3) {
        lines.push(`> （还有 ${images.length - 3} 张图片，见原说说）`);
    }

    for (const video of talk.videos.slice(0, 3)) {
        lines.push(`> [▶ 观看视频](<${video.url}>)`);
    }
    if (talk.videos.length > 3) {
        lines.push(`> （还有 ${talk.videos.length - 3} 个视频，见原说说）`);
    }

    lines.push(`> [查看原说说](${detailUrl(talk)})`);
    return `${lines.join("\n")}\n\n`;
}

/* ------------------------------------------------------------------ *
 * 4. 渲染
 * ------------------------------------------------------------------ */

/** 正文：纯文本 + `[文字](链接)` 形式的行内链接 */
function renderText(container: HTMLElement, content: string): void {
    const lines = content.replace(/- \[ \]/g, "[]").replace(/- \[x\]/gi, "[x]").split("\n");
    const pattern = /!\[([^\]]*)\]\(([^)]+)\)|\[([^\]]+)\]\(([^)]+)\)/g;

    lines.forEach((line, index) => {
        let cursor = 0;
        for (const match of line.matchAll(pattern)) {
            const start = match.index ?? 0;
            if (start > cursor) {
                container.append(document.createTextNode(line.slice(cursor, start)));
            }
            if (match[3] && match[4]) {
                const href = safeHttpUrl(match[4]);
                const label = match[3];
                if (href) {
                    const link = el("a", "shuoshuo-inline-link");
                    link.href = href;
                    link.target = "_blank";
                    link.rel = "nofollow noopener noreferrer";
                    link.textContent = label;
                    container.append(link);
                } else {
                    container.append(document.createTextNode(label));
                }
            }
            cursor = start + match[0].length;
        }
        if (cursor < line.length) {
            container.append(document.createTextNode(line.slice(cursor)));
        }
        if (index < lines.length - 1) {
            container.append(document.createElement("br"));
        }
    });
}

function renderPill(text: string, variant: "default" | "accent" = "default"): HTMLElement {
    const pill = el("span", variant === "accent" ? "shuoshuo-pill shuoshuo-pill-accent" : "shuoshuo-pill");
    pill.textContent = text;
    return pill;
}

function renderMedia(talk: Talk): HTMLElement {
    const grid = el("div", "shuoshuo-media-grid");
    const count = talk.images.length;
    grid.dataset.layout =
        count === 1 ? "single" : count === 2 ? "pair" : count === 3 ? "triple" : count === 4 ? "quad" : "lead-grid";

    talk.images.forEach((src, index) => {
        const link = el("a", "shuoshuo-media-link");
        link.href = src;
        link.dataset.shuoshuoImage = talk.id;
        link.dataset.layout = count === 1 ? "single" : count > 4 && index === 0 ? "lead" : "grid";
        link.setAttribute("aria-label", `${talk.author} 的说说配图，点击查看大图`);

        const image = el("img", "shuoshuo-media-image");
        image.src = src;
        image.alt = talk.content ? `${talk.author} 的说说配图` : `${talk.author} 的图片`;
        image.loading = "lazy";
        image.decoding = "async";

        link.append(image);
        grid.append(link);
    });

    return grid;
}

function renderExternalCard(preview: LinkPreview): HTMLElement {
    const card = el("a", "shuoshuo-external-card");
    card.href = preview.url;
    card.target = "_blank";
    card.rel = "nofollow noopener noreferrer";

    const header = el("div", "shuoshuo-external-header");
    const badge = el("span", "shuoshuo-external-badge");
    badge.textContent = preview.badge;
    header.append(badge);

    const main = el("div", "shuoshuo-external-main");
    const iconBox = el("span", "shuoshuo-external-icon");
    iconBox.append(icon(preview.icon));

    const body = el("span", "shuoshuo-external-body");
    const title = el("span", "shuoshuo-external-title");
    title.textContent = preview.title;
    const subtitle = el("span", "shuoshuo-external-subtitle");
    subtitle.textContent = preview.subtitle;
    body.append(title, subtitle);

    const arrow = el("span", "shuoshuo-external-arrow");
    arrow.append(icon("external"));

    main.append(iconBox, body, arrow);
    card.append(header, main);
    return card;
}

function renderMusic(talk: Talk): HTMLElement | null {
    if (!talk.musicInfo) {
        return talk.linkPreview?.type === "MUSIC" ? renderExternalCard(talk.linkPreview) : null;
    }
    const card = el("div", "shuoshuo-music-card");
    const meting = document.createElement("meting-js");
    meting.setAttribute("server", talk.musicInfo.server);
    meting.setAttribute("type", talk.musicInfo.type);
    meting.setAttribute("id", talk.musicInfo.id);
    meting.setAttribute("api", CONFIG.metingApi);
    card.append(meting);
    return card;
}

function renderVideo(url: string): HTMLElement {
    const wrapper = el("div", "shuoshuo-video-embed");
    const frame = el("iframe");
    frame.src = url;
    frame.loading = "lazy";
    frame.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
    frame.allowFullscreen = true;
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    frame.title = "说说中的视频";
    wrapper.append(frame);
    return wrapper;
}

/** Ech0 视频直链附件：原生 <video> 内嵌播放 */
function renderVideoFile(video: VideoFile): HTMLElement {
    const wrapper = el("div", "shuoshuo-video-file");
    const player = document.createElement("video");
    player.controls = true;
    player.preload = "metadata";
    player.playsInline = true;
    player.src = video.url;
    if (video.type) player.setAttribute("type", video.type);
    player.setAttribute("aria-label", "说说中的视频");
    wrapper.append(player);
    return wrapper;
}

function renderCard(talk: Talk): HTMLElement {
    const card = el("article", "shuoshuo-card card-glow");
    card.dataset.shuoshuoCard = talk.id;
    card.dataset.shuoshuoUrl = detailUrl(talk);

    const glow = el("div", "shuoshuo-card-glow card-glow-effect");
    glow.setAttribute("aria-hidden", "true");

    const inner = el("div", "shuoshuo-card-inner");

    // 头部：头像 + 昵称 + 时间
    const header = el("header", "shuoshuo-card-header");
    const avatar = el("img", "shuoshuo-avatar");
    avatar.src = talk.avatar;
    avatar.alt = `${talk.author} 的头像`;
    avatar.loading = "lazy";
    avatar.decoding = "async";
    avatar.width = 46;
    avatar.height = 46;

    const meta = el("div", "shuoshuo-meta");
    const author = el("div", "shuoshuo-author");
    author.textContent = talk.author;
    const date = el("time", "shuoshuo-date");
    date.textContent = talk.dateText;
    if (talk.isoText) date.dateTime = talk.isoText;
    meta.append(author, date);
    header.append(avatar, meta);
    inner.append(header);

    // 正文
    if (talk.content.trim()) {
        const text = el("div", "shuoshuo-text");
        renderText(text, talk.content.trim());
        inner.append(text);
    }

    // 图片
    if (talk.images.length) inner.append(renderMedia(talk));

    // 外链卡片
    if ((talk.extensionType === "WEBSITE" || talk.extensionType === "GITHUBPROJ") && talk.linkPreview) {
        inner.append(renderExternalCard(talk.linkPreview));
    }

    // 音乐
    if (talk.extensionType === "MUSIC") {
        const music = renderMusic(talk);
        if (music) inner.append(music);
    }

    // 视频：Ech0 直链附件用原生播放器；B站 / YouTube 扩展保留 iframe 嵌入
    talk.videos.forEach((video) => inner.append(renderVideoFile(video)));
    if (talk.extensionType === "VIDEO" && talk.videoEmbedUrl) {
        inner.append(renderVideo(talk.videoEmbedUrl));
    }

    // 底部：标签 + 操作按钮
    const footer = el("footer", "shuoshuo-card-footer");
    const tags = el("div", "shuoshuo-tags");
    const actions = el("div", "shuoshuo-card-actions");

    talk.tags.forEach((tag) => tags.append(renderPill(`# ${tag}`)));
    if (!talk.tags.length && !talk.extensionType && talk.videos.length) {
        tags.append(renderPill("视频", "accent"));
    }
    if (!talk.tags.length && talk.extensionType) {
        const label: Record<string, string> = {
            WEBSITE: "网站",
            GITHUBPROJ: "GitHub",
            MUSIC: "音乐",
            VIDEO: "视频",
        };
        const text = label[talk.extensionType];
        if (text) tags.append(renderPill(text, "accent"));
    }

    const detail = el("a", "shuoshuo-action-button shuoshuo-detail-button");
    detail.href = detailUrl(talk);
    detail.target = "_blank";
    detail.rel = "nofollow noopener noreferrer";
    detail.title = "查看详情";
    detail.setAttribute("aria-label", "查看这条说说的详情");
    detail.append(icon("external"));

    const reply = el("button", "shuoshuo-action-button shuoshuo-reply-button");
    reply.type = "button";
    reply.title = "回复这条说说";
    reply.dataset.shuoshuoId = talk.id;
    reply.setAttribute("aria-label", "回复这条说说");
    reply.append(icon("comment"));

    actions.append(detail, reply);
    footer.append(tags, actions);
    inner.append(footer);

    card.append(glow, inner);
    return card;
}

function createLoadingState(): HTMLElement {
    const state = el("div", "shuoshuo-feed-state shuoshuo-feed-loading");
    state.setAttribute("role", "status");

    const text = el("div", "shuoshuo-loading-text");
    text.textContent = "正在加载最新说说...";

    const list = el("div", "shuoshuo-skeleton-list");
    list.setAttribute("aria-hidden", "true");

    for (let index = 0; index < 3; index += 1) {
        const card = el("article", "shuoshuo-skeleton-card");
        card.style.setProperty("--shuoshuo-skeleton-index", String(index));

        const head = el("div", "shuoshuo-skeleton-head");
        const avatar = el("span", "shuoshuo-skeleton-avatar");
        const meta = el("span", "shuoshuo-skeleton-meta");
        meta.append(
            el("span", "shuoshuo-skeleton-line shuoshuo-skeleton-line-title"),
            el("span", "shuoshuo-skeleton-line shuoshuo-skeleton-line-date"),
        );
        head.append(avatar, meta);

        card.append(
            head,
            el("span", "shuoshuo-skeleton-line"),
            el("span", index === 1 ? "shuoshuo-skeleton-line shuoshuo-skeleton-line-mid" : "shuoshuo-skeleton-line shuoshuo-skeleton-line-short"),
        );

        if (index !== 1) {
            card.append(
                el(
                    "span",
                    index === 2
                        ? "shuoshuo-skeleton-media shuoshuo-skeleton-media-small"
                        : "shuoshuo-skeleton-media",
                ),
            );
        }

        list.append(card);
    }

    state.append(text, list);
    return state;
}

function createMessageState(message: string): HTMLElement {
    const state = el("div", "shuoshuo-feed-state");
    state.textContent = message;
    return state;
}

/* ------------------------------------------------------------------ *
 * 5. 瀑布流多列布局
 * ------------------------------------------------------------------ */

/** 容器宽度 → 列数（本项目主内容区最宽 56rem，所以桌面端基本是 2 列） */
function columnCount(width: number): number {
    if (width >= 1040) return 3;
    if (width >= 620) return 2;
    return 1;
}

/**
 * 把卡片按「轮询」顺序放进对应列。
 * 相比绝对定位的瀑布流，这种写法不需要在图片加载后反复测量高度，也不会出现卡片重叠。
 */
function applyLayout(list: HTMLElement, items: HTMLElement[], columns: number): void {
    list.replaceChildren();
    list.dataset.columns = String(columns);

    const columnNodes: HTMLElement[] = [];
    for (let index = 0; index < columns; index += 1) {
        const column = el("div", "shuoshuo-column");
        columnNodes.push(column);
        list.append(column);
    }

    items.forEach((item, index) => {
        columnNodes[index % columns]?.append(item);
    });
}

/* ------------------------------------------------------------------ *
 * 6. 图片灯箱
 * ------------------------------------------------------------------ */

interface Lightbox {
    open(images: string[], index: number): void;
}

function initLightbox(dialog: HTMLDialogElement): Lightbox {
    const imageEl = dialog.querySelector<HTMLImageElement>(".shuoshuo-lightbox-img");
    const counterEl = dialog.querySelector<HTMLElement>(".shuoshuo-lightbox-counter");
    const prevButton = dialog.querySelector<HTMLButtonElement>(".shuoshuo-lightbox-prev");
    const nextButton = dialog.querySelector<HTMLButtonElement>(".shuoshuo-lightbox-next");

    let images: string[] = [];
    let current = 0;

    const show = (index: number) => {
        if (!images.length || !imageEl) return;
        current = (index + images.length) % images.length;
        imageEl.src = images[current] ?? "";
        if (counterEl) counterEl.textContent = `${current + 1} / ${images.length}`;
        const multiple = images.length > 1;
        if (prevButton) prevButton.hidden = !multiple;
        if (nextButton) nextButton.hidden = !multiple;
    };

    const close = () => {
        if (typeof dialog.close === "function" && dialog.open) dialog.close();
        else dialog.removeAttribute("open");
    };

    prevButton?.addEventListener("click", () => show(current - 1));
    nextButton?.addEventListener("click", () => show(current + 1));

    dialog.addEventListener("click", (event) => {
        const target = event.target as Element | null;
        if (target?.closest(".shuoshuo-lightbox-close")) {
            close();
            return;
        }
        // 点遮罩（dialog 自身）关闭
        if (event.target === dialog) close();
    });

    dialog.addEventListener("keydown", (event) => {
        if (event.key === "ArrowLeft") show(current - 1);
        if (event.key === "ArrowRight") show(current + 1);
    });

    dialog.addEventListener("close", () => {
        if (imageEl) imageEl.removeAttribute("src");
        document.documentElement.classList.remove("shuoshuo-lightbox-open");
    });

    return {
        open(nextImages, index) {
            if (!imageEl || !nextImages.length) return;
            images = nextImages;
            show(index);
            document.documentElement.classList.add("shuoshuo-lightbox-open");
            if (typeof dialog.showModal === "function") dialog.showModal();
            else dialog.setAttribute("open", "");
        },
    };
}

/* ------------------------------------------------------------------ *
 * 7. 引用到评论区（Twikoo）
 * ------------------------------------------------------------------ */

// 注意：Twikoo 挂载后会把 #tcomment 容器替换成它自己的 #twikoo 根节点，
// 所以选择器不能只写 #tcomment，要同时覆盖 #twikoo / .twikoo
const COMMENT_EDITOR_SELECTORS = [
    "#twikoo .tk-input textarea",
    ".shuoshuo-comment .tk-input textarea",
    "#tcomment textarea",
    ".shuoshuo-comment [contenteditable='true']",
];

/** Twikoo 是懒加载的，这里轮询等待评论输入框出现 */
async function waitForCommentEditor(timeout = 5000): Promise<HTMLElement | null> {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        for (const selector of COMMENT_EDITOR_SELECTORS) {
            const node = document.querySelector<HTMLElement>(selector);
            if (node) return node;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 120));
    }
    return null;
}

function scrollToComments(): void {
    const target =
        document.getElementById("shuoshuo-comment") ??
        document.getElementById("twikoo") ??
        document.getElementById("tcomment");
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/**
 * 去掉输入框里已有的说说引用块（连续的 `>` 行且含「查看原说说」链接），
 * 保留用户自己输入的文字。连点多条说说时只保留最新一条引用，不堆叠；
 * 用户手写的普通引用（没有「查看原说说」）不受影响。
 */
function stripExistingQuotes(value: string): string {
    const lines = value.split("\n");
    const kept: string[] = [];
    let index = 0;
    while (index < lines.length) {
        if (/^>\s?/.test(lines[index])) {
            let end = index;
            while (end < lines.length && /^>\s?/.test(lines[end])) end += 1;
            const block = lines.slice(index, end).join("\n");
            if (block.includes("[查看原说说](")) {
                index = end;
                // 连同引用块后面跟着的空行一起去掉
                while (index < lines.length && !lines[index].trim()) index += 1;
                continue;
            }
            kept.push(...lines.slice(index, end));
            index = end;
        } else {
            kept.push(lines[index]);
            index += 1;
        }
    }
    return kept.join("\n").replace(/^\n+/, "");
}

async function quoteToComment(talk: Talk): Promise<void> {
    const text = quoteText(talk);
    // 先平滑滚动到评论区，再等 Twikoo 输入框（懒加载）出现并插入引用
    scrollToComments();
    const editor = await waitForCommentEditor(8000);

    if (!editor) {
        return;
    }

    if (editor instanceof HTMLTextAreaElement) {
        // 新引用替换旧引用：先剥掉已有引用块，用户自己写的内容保留在引用下方
        const rest = stripExistingQuotes(editor.value);
        editor.value = rest.trim() ? `${text}${rest}` : text;
        const caret = text.length;
        editor.focus({ preventScroll: true });
        editor.setSelectionRange(caret, caret);
        // Twikoo 用 Vue 绑定输入框，需要派发 input 事件才能同步到内部状态
        editor.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
        // 非 textarea 的编辑器（contenteditable）同样替换旧引用
        const rest = stripExistingQuotes(editor.textContent ?? "");
        editor.textContent = rest.trim() ? `${text}${rest}` : text;
        editor.focus({ preventScroll: true });
        editor.dispatchEvent(new Event("input", { bubbles: true }));
    }

    const flashTarget = editor.closest(".tk-input") ?? editor;
    flashTarget.classList.add("shuoshuo-quote-flash");
    window.setTimeout(() => {
        flashTarget.classList.remove("shuoshuo-quote-flash");
    }, 1200);
}

/* ------------------------------------------------------------------ *
 * 8. 音乐资源懒加载
 * ------------------------------------------------------------------ */

let musicAssetsPromise: Promise<void> | null = null;

function loadScript(src: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
        if (existing) {
            if (existing.dataset.loaded === "true") {
                resolve();
                return;
            }
            existing.addEventListener("load", () => resolve(), { once: true });
            existing.addEventListener("error", () => reject(new Error(`加载失败：${src}`)), { once: true });
            return;
        }
        const script = document.createElement("script");
        script.src = src;
        script.async = true;
        script.dataset.loaded = "false";
        script.addEventListener(
            "load",
            () => {
                script.dataset.loaded = "true";
                resolve();
            },
            { once: true },
        );
        script.addEventListener("error", () => reject(new Error(`加载失败：${src}`)), { once: true });
        document.head.append(script);
    });
}

function ensureStylesheet(href: string): void {
    const existing = document.querySelector<HTMLLinkElement>(`link[href="${href}"]`);
    if (existing) {
        existing.disabled = false;
        return;
    }
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    document.head.append(link);
}

function ensureMusicAssets(): Promise<void> {
    ensureStylesheet(CONFIG.aplayerCss);
    musicAssetsPromise ??= (async () => {
        await loadScript(CONFIG.aplayerScript);
        await loadScript(CONFIG.metingScript);
    })();
    return musicAssetsPromise;
}

/* ------------------------------------------------------------------ *
 * 9. 入口
 * ------------------------------------------------------------------ */

function init(): void {
    const root = document.getElementById("shuoshuo-feed");
    if (!root || root.dataset.initialized === "true") return;
    root.dataset.initialized = "true";

    const author = root.dataset.author ?? "";
    const avatar = root.dataset.avatar ?? "";
    const countTarget = document.querySelector<HTMLElement>("[data-shuoshuo-count]");
    const dialog = document.getElementById("shuoshuo-lightbox");
    const lightbox = dialog instanceof HTMLDialogElement ? initLightbox(dialog) : null;

    const talkMap = new Map<string, Talk>();
    const controller = new AbortController();

    const setState = (state: "loading" | "ready" | "empty" | "error") => {
        root.dataset.state = state;
    };

    const renderList = async () => {
        setState("loading");
        root.replaceChildren(createLoadingState());

        try {
            const rawItems = await loadTalks(controller.signal);
            const normalized = rawItems.map((item) => normalizeTalk(item, author, avatar));

            if (countTarget) countTarget.textContent = String(normalized.length);

            if (!normalized.length) {
                setState("empty");
                root.replaceChildren(createMessageState("此时还没有说说呢"));
                return;
            }

            talkMap.clear();
            for (const talk of normalized) talkMap.set(talk.id, talk);

            setState("ready");
            const list = el("div", "shuoshuo-feed-list");
            list.dataset.reveal = "pending";

            const items: HTMLElement[] = normalized.map((talk, index) => {
                const wrapper = el("div", "shuoshuo-feed-item shuoshuo-feed-item-reveal");
                wrapper.style.setProperty("--shuoshuo-reveal-index", String(Math.min(index, 12)));
                wrapper.append(renderCard(talk));
                return wrapper;
            });

            root.replaceChildren(list);

            let columns = 0;
            const relayout = () => {
                const next = columnCount(list.clientWidth || window.innerWidth);
                if (next === columns) return;
                columns = next;
                applyLayout(list, items, columns);
            };

            relayout();
            window.addEventListener("resize", debounce(relayout, 160), { passive: true });

            // 下一帧再切成 ready，保证入场动画能触发
            window.requestAnimationFrame(() => {
                list.dataset.reveal = "ready";
            });

            if (normalized.some((talk) => talk.extensionType === "MUSIC")) {
                void ensureMusicAssets().catch(() => {
                    /* 音乐资源加载失败不影响其余内容 */
                });
            }
        } catch (error) {
            if (controller.signal.aborted) return;
            console.error("[shuoshuo] 加载失败", error);
            setState("error");
            root.replaceChildren(createMessageState("说说暂时加载失败了，稍后再来看看吧。"));
            if (countTarget) countTarget.textContent = "0";
        }
    };

    // 卡片上的鼠标光晕（事件委托，避免给每张卡片单独绑定）
    root.addEventListener(
        "mousemove",
        (event) => {
            const target = event.target as Element | null;
            const card = target?.closest<HTMLElement>(".shuoshuo-card");
            if (!card) return;
            const rect = card.getBoundingClientRect();
            card.style.setProperty("--mouse-x", `${event.clientX - rect.left}px`);
            card.style.setProperty("--mouse-y", `${event.clientY - rect.top}px`);
        },
        { passive: true },
    );

    // 图片灯箱
    root.addEventListener("click", (event) => {
        const target = event.target as Element | null;
        const link = target?.closest<HTMLAnchorElement>(".shuoshuo-media-link");
        if (!link || !lightbox) return;
        const grid = link.closest(".shuoshuo-media-grid");
        if (!grid) return;
        const links = Array.from(grid.querySelectorAll<HTMLAnchorElement>(".shuoshuo-media-link"));
        const images = links.map((item) => item.href).filter(Boolean);
        const index = Math.max(0, links.indexOf(link));
        event.preventDefault();
        lightbox.open(images, index);
    });

    // 回复按钮 → 引用到评论区
    root.addEventListener("click", (event) => {
        const target = event.target as Element | null;
        const button = target?.closest<HTMLElement>(".shuoshuo-reply-button");
        if (!button) return;
        const id = button.dataset.shuoshuoId ?? "";
        const talk = talkMap.get(id);
        if (!talk) return;
        void quoteToComment(talk);
    });

    window.addEventListener("pagehide", () => controller.abort(), { once: true });

    void renderList();
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
    init();
}
