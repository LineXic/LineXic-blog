/**
 * 说说（Echo）数据源与第三方资源的配置。
 *
 * 只需要改这里即可切换自建的 Echo 后端 / 图床 / 音乐接口。
 */
export const SHUOSHUO_CONFIG = {
    /** Echo 说说列表接口（POST { page, pageSize, search }） */
    api: "https://echo.linexic.top/api/echo/page",
    /** 说说前端站点地址，用于拼出详情页 https://echo.linexic.top/echo/{id} */
    detailBase: "https://echo.linexic.top/echo/",
    /** 相对路径的图片/附件补全前缀 */
    mediaOrigin: "https://echo.linexic.top",
    /** 前端展示的说说条数上限 */
    fetchLimit: 30,
    /** 本地缓存（localStorage）键名与有效期 */
    cacheKey: "linexic-shuoshuo-cache-v2",
    cacheDuration: 30 * 60 * 1000,
    /** Meting 音乐接口（仅当说说带 MUSIC 类型扩展时才会用到） */
    metingApi:
        "https://met.liiiu.cn/meting/api?server=:server&type=:type&id=:id&auth=:auth&r=:r",
    /** APlayer / Meting 资源（按需懒加载） */
    aplayerCss: "https://cdn.linexic.top/npm/aplayer@1.10.1/dist/APlayer.min.css",
    aplayerScript: "https://cdn.linexic.top/npm/aplayer@1.10.1/dist/APlayer.min.js",
    metingScript: "https://cdn.linexic.top/npm/meting@2.0.1/dist/Meting.min.js",
} as const;

export type ShuoshuoConfig = typeof SHUOSHUO_CONFIG;
