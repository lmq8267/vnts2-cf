import { Vnts2Room } from "./room.js";
import { isWebSocketUpgrade } from "./http.js";

export { Vnts2Room };

// DO 内无法稳定读取 request.cf，因此在 Worker 入口把客户端地区复制到自定义请求头。
// 先删除同名头防止客户端伪造；值用 encodeURIComponent 编码，避免城市名中的非 ASCII 字符写请求头时报错。
function withGeoHeaders(request) {
  const headers = new Headers(request.headers);
  const fields = {
    "x-cf-country": request.cf && request.cf.country,
    "x-cf-region": request.cf && request.cf.region,
    "x-cf-city": request.cf && request.cf.city,
    "x-cf-colo": request.cf && request.cf.colo
  };
  for (const [name, value] of Object.entries(fields)) {
    headers.delete(name);
    if (value) headers.set(name, encodeURIComponent(String(value)));
  }
  return new Request(request, { headers });
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      const options = env.LOCATION_HINT ? { locationHint: env.LOCATION_HINT } : undefined;
      const stub = env.VNTS2_ROOM.get(env.VNTS2_ROOM.idFromName("global"), options);

      if (url.pathname === "/peer" && env.SERVER_TOKEN) {
        return await stub.fetch(withGeoHeaders(request));
      }

      if (url.pathname.startsWith("/peer/")) {
        return await stub.fetch(withGeoHeaders(request));
      }

      if (url.pathname === "/") {
        if (!isWebSocketUpgrade(request)) return Response.redirect("https://github.com/lmq8267/vnts2-cf", 302);
        return await stub.fetch(withGeoHeaders(request));
      }

      if (url.pathname === "/test" || url.pathname === "/room") {
        return await stub.fetch(withGeoHeaders(request));
      }

      // 未配置 LOG_PASSWORD 时 /log 和 /log/clear 不路由到 Durable Object，直接跳转项目地址
      if (env.LOG_PASSWORD && (url.pathname === "/log" || url.pathname === "/log/clear")) {
        return await stub.fetch(withGeoHeaders(request));
      }

      // 302 跳转到项目地址
      return Response.redirect("https://github.com/lmq8267/vnts2-cf", 302);
    } catch (error) {
      console.error("[vnts2-cf] Worker 请求处理失败", error);
      return Response.json({ ok: false, error: "服务暂时不可用" }, { status: 503 });
    }
  }
};
