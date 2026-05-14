# IIS reverse proxy for Next.js (ARSO Standards)

The site uses **URL Rewrite + ARR** to forward all traffic to the Node process that runs `next start` (see `ecosystem.config.cjs`: **`arso-standards-web` on port `8010`**).

## “Refused to apply style … MIME type ('text/html')” / page loads without CSS

The browser asked for a **stylesheet** (`.css`) but the response body was **HTML** (often a Next.js 404 page, an IIS error page, or another app’s HTML). With `X-Content-Type-Options: nosniff`, the browser refuses to treat that HTML as CSS.

### 1. Confirm the proxy hits Next (not another port)

On the server:

```powershell
curl.exe -sI "http://127.0.0.1:8010/"
```

Expect **`HTTP/1.1 200`** (or 307/308 to a path). If **connection refused**, start or restart the app:

```powershell
cd C:\path\to\standards-tarrifs-db
pm2 restart arso-standards-web
pm2 logs arso-standards-web --lines 50
```

### 2. Confirm the exact CSS URL returns CSS, not HTML

Use the failing filename from the browser console (example hash):

```powershell
curl.exe -sI "http://127.0.0.1:8010/_next/static/css/538a5160ca1cefd1.css"
```

- **Good:** `Content-Type: text/css` (or similar) and **HTTP 200**.
- **Bad:** `Content-Type: text/html` → the file is missing or the request is not reaching this Next instance (see below).

### 3. Stale build (most common on deploy)

After **`next build`**, chunk **hashes** in `.next/static` change. If **HTML** is from a **new** build but **`frontend/.next`** on disk is **old** (or only partially copied), the CSS path in HTML will 404 and Next returns **HTML**.

**Fix:** deploy a **single** build output and restart:

```powershell
cd C:\path\to\standards-tarrifs-db
npm ci
npm run build
pm2 restart arso-standards-api
pm2 restart arso-standards-web
```

Always deploy **`frontend/.next`** from the **same** `npm run build` as the HTML you serve.

### 4. IIS site must proxy to port 8010

Copy `iis/web.config` into the **IIS site root** (or merge its rule). The rewrite target must be:

`http://127.0.0.1:8010/{R:1}`

If this still points at another app (e.g. **4000**), `/_next/static/...` will return **that** app’s HTML → same MIME error.

**ARR:** On the server node, **Application Request Routing → Server Proxy Settings → Enable proxy** must be on.

### 5. CDN / browser cache

Old **HTML** can reference **deleted** chunk names. Hard-refresh or purge CDN cache for the HTML document after deploy.

### 6. Automated check

From the repo root (optional):

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\verify-iis-next.ps1 -Port 8010
```

---

## 502 Bad Gateway

Usually nothing listening on **8010**, or IPv4/IPv6 mismatch. Next is started with `-H 0.0.0.0` in `ecosystem.config.cjs` so `127.0.0.1` should work.

## 400 Bad Request on `/_next/static/*` (including `.css`)

The browser gets **HTTP 400** before a useful body (not the usual “HTML instead of CSS” case). Common causes:

### 1. `web.config` ARR proxy + WebDAV (this repo)

`iis/web.config` now:

- Removes **WebDAVModule** (it can interfere with proxied static files).
- Sets **`<proxy preserveHostHeader="true" reverseRewriteHostInResponseHeaders="false" />`** so IIS forwards the real site **Host** to Node and avoids ARR host rewrite bugs on some URLs.

**If the site fails to start** with an error about `<proxy>` or **HTTP 500**, your server may not allow `<proxy>` at site scope. Remove the `<proxy … />` line and set the same flags in **IIS Manager → server node → Application Request Routing → Server Proxy Settings** (`Preserve host header`, turn **off** “Reverse rewrite host in response headers”).

### 2. http.sys URL segment length (registry)

If 400 remains, raise **UrlSegmentMaxLength** (default is often **260**), then reboot or restart **HTTP** service:

- Key: `HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Services\HTTP\Parameters`
- DWORD **`UrlSegmentMaxLength`** e.g. `32768` (or higher per your policy)

Microsoft guidance: [IIS Bad Request - Invalid URL / http.sys limits](https://learn.microsoft.com/en-us/troubleshoot/developer/webapps/iis/www-admin-service/invalid-url-error).

### 3. Still verify Node directly

```powershell
curl.exe -sI "http://127.0.0.1:8010/_next/static/css/<exact-filename-from-browser>.css"
```

Expect **200** and `Content-Type` containing **css**. If this fails, fix PM2 / build first (wrong port or missing `.next` files), not IIS.

See comments in `web.config` for URL length / encoding; `requestFiltering` there also raises `maxUrl` / `maxQueryString`.
