// ProxyServlet：把 /api/* 与 /uploads/* 反向代理到本地 Node 后端（默认 127.0.0.1:3000）
// 使用 JDK 11+ 的 java.net.http.HttpClient：它支持 PATCH 等任意方法
// （HttpURLConnection 会抛 "Invalid HTTP method: PATCH"，导致状态流转、管理端修改等接口 500）
package local;

import javax.servlet.http.HttpServlet;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;

public class ProxyServlet extends HttpServlet {

    private static final long serialVersionUID = 1L;

    // 复用连接池，避免每次请求都握一次 TCP
    private static final HttpClient CLIENT = HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    private String backend() {
        return System.getProperty("backend.url", "http://127.0.0.1:3000");
    }

    @Override
    protected void service(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        String path = req.getRequestURI();
        String query = req.getQueryString();
        String target = backend() + path + (query == null ? "" : "?" + query);

        byte[] body = req.getInputStream().readAllBytes();
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(target))
                .timeout(Duration.ofSeconds(120))
                .method(req.getMethod(), body.length == 0
                        ? HttpRequest.BodyPublishers.noBody()
                        : HttpRequest.BodyPublishers.ofByteArray(body));

        // 透传关键请求头（含 Cookie 与登录令牌）
        for (String h : new String[]{"Content-Type", "Authorization", "Cookie", "Accept", "Accept-Language"}) {
            String v = req.getHeader(h);
            if (v != null) builder.header(h, v);
        }

        HttpResponse<byte[]> upstream;
        try {
            upstream = CLIENT.send(builder.build(), HttpResponse.BodyHandlers.ofByteArray());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            resp.sendError(HttpServletResponse.SC_BAD_GATEWAY, "后端请求被中断");
            return;
        } catch (IOException e) {
            resp.sendError(HttpServletResponse.SC_BAD_GATEWAY, "后端不可达：" + e.getMessage());
            return;
        }

        resp.setStatus(upstream.statusCode());
        upstream.headers().map().forEach((k, values) -> {
            String lk = k.toLowerCase();
            // 跳过逐跳头与长度：长度由 Tomcat 依据实际写出字节计算
            if (lk.equals("transfer-encoding") || lk.equals("content-length") || lk.equals("connection")) return;
            for (String v : values) resp.addHeader(k, v);
        });
        byte[] out = upstream.body();
        resp.setContentLength(out.length);
        try (OutputStream os = resp.getOutputStream()) {
            os.write(out);
        }
    }
}
