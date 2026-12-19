// 引入的图片对象，用于 Astro 的 <Image> 组件
// 详见 https://docs.astro.build/en/guides/images/#image--astroassets
import authorAvatarImage from "./assets/avatar.webp";
import headerImageDay from "./assets/header.webp";
import headerImageNight from "./assets/header-night.webp";

// 网站的 <html> 语言标签
export const SITE_LANGUAGE = "en";

// 网站名称
export const SITE_TITLE = 'LineXic\'s website';

// 网站的副标题
export const SITE_DESCRIPTION = '具体问题，具体分析。';

// 博主的昵称
export const SITE_AUTHOR_NAME = "LineXic";

// 博主的头像
export const SITE_AUTHOR_AVATAR = authorAvatarImage;

// 网站版权起始年份
export const SITE_COPYRIGHT_YEAR_START = "2023";

// 网站头部导航菜单
// 注意：这里必须写绝对路径（不能写成 "./" 这种相对路径）。
// 页面不再使用 <base>，相对路径会按当前目录解析，在 /blog/、/page/archive/ 等
// 子目录页面上会跑到 /blog/page/links/ 之类的错误地址。
const BASE_URL = import.meta.env.BASE_URL;
export const SITE_MENU: { title: string, href: string, target: string }[] = [
    { title: "首页", href: BASE_URL, target: "" },
    { title: "友链", href: `${BASE_URL}page/links/`, target: "" },
    { title: "归档", href: `${BASE_URL}page/archive/`, target: "" },
    { title: "留言", href: `${BASE_URL}page/guestbook/`, target: "" },
    { title: "关于", href: `${BASE_URL}page/about/`, target: "" },
    { title: "说说", href: `${BASE_URL}page/shuoshuo/`, target: "" },
]

// 网站横幅背景图片（明亮主题）
export const SITE_HEAD_IMAGE_DAY = headerImageDay;

// 网站横幅背景图片（暗黑主题）
export const SITE_HEAD_IMAGE_NIGHT = headerImageNight;

// 一页展示的博文数量
export const BLOG_PAGINATION_SIZE = 6;
