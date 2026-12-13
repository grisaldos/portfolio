/**
 * Portfolio server — An Nuha Muhammad N
 * Node.js, zero dependencies.
 *
 * Endpoints:
 *   GET /                  -> public/index.html
 *   GET /api/now-playing   -> JSON status Spotify (dipanggil browser tiap 15s)
 *   GET /login             -> mulai OAuth Spotify
 *   GET /callback?code=... -> tukar code jadi refresh_token
 */
const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const url = require("url");

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, "public");

// ---------- load .env ----------
function loadEnv() {
  const p = path.join(ROOT, ".env");
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/i);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (!process.env[m[1]]) process.env[m[1]] = v;
  }
}
loadEnv();

const CFG = {
  clientId: process.env.SPOTIFY_CLIENT_ID || "",
  clientSecret: process.env.SPOTIFY_CLIENT_SECRET || "",
  refreshToken: process.env.SPOTIFY_REFRESH_TOKEN || "",
  redirectUri: process.env.SPOTIFY_REDIRECT_URI || "http://127.0.0.1:3000/callback",
  port: parseInt(process.env.PORT || "3000", 10),
};
const configured = () => !!(CFG.clientId && CFG.clientSecret && CFG.refreshToken);

// ---------- tiny https helper ----------
function request(opts, body) {
  return new Promise((resolve, reject) => {
    const req = https.request(opts, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => {
        let json = null;
        try { json = JSON.parse(data); } catch (_) {}
        resolve({ status: res.statusCode, body: data, json });
      });
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

// ---------- spotify ----------
let cache = { at: 0, token: null };

async function accessToken() {
  if (cache.token && Date.now() - cache.at < 55 * 60 * 1000) return cache.token;
  const basic = Buffer.from(`${CFG.clientId}:${CFG.clientSecret}`).toString("base64");
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: CFG.refreshToken,
  }).toString();
  const r = await request(
    {
      hostname: "accounts.spotify.com",
      path: "/api/token",
      method: "POST",
      headers: {
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Content-Length": Buffer.byteLength(body),
      },
    },
    body
  );
  if (r.status !== 200 || !r.json || !r.json.access_token) {
    throw new Error(`token refresh failed (${r.status}): ${r.body.slice(0, 200)}`);
  }
  cache = { at: Date.now(), token: r.json.access_token };
  return cache.token;
}

async function nowPlaying() {
  if (!configured()) {
    return { connected: false, configured: false, reason: "Spotify belum dikonfigurasi" };
  }
  try {
    const token = await accessToken();
    const r = await request({
      hostname: "api.spotify.com",
      path: "/v1/me/player/currently-playing?additional_types=track,episode",
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
    });

    if (r.status === 204 || !r.json || !r.json.item) {
      // cek terakhir diputar
      const recent = await request({
        hostname: "api.spotify.com",
        path: "/v1/me/player/recently-played?limit=1",
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
      });
      const last = recent.json && recent.json.items && recent.json.items[0];
      if (last) {
        return {
          connected: true,
          playing: false,
          track: {
            title: last.track.name,
            artist: last.track.artists.map((a) => a.name).join(", "),
            album: last.track.album ? last.track.album.name : "",
            art: pickArt(last.track.album && last.track.album.images),
            url: last.track.external_urls ? last.track.external_urls.spotify : null,
          },
        };
      }
      return { connected: true, playing: false };
    }

    const it = r.json.item;
    const artists = it.artists ? it.artists.map((a) => a.name).join(", ") : it.show ? it.show.name : "";
    const images = (it.album && it.album.images) || (it.show && it.show.images) || it.images;
    return {
      connected: true,
      playing: !!r.json.is_playing,
      progress: r.json.progress_ms,
      duration: it.duration_ms,
      track: {
        title: it.name,
        artist: artists,
        album: (it.album && it.album.name) || "",
        art: pickArt(images),
        url: (it.external_urls && it.external_urls.spotify) || null,
      },
    };
  } catch (e) {
    return { connected: false, configured: true, reason: String(e.message || e).slice(0, 300) };
  }
}

function pickArt(images) {
  if (!images || !images.length) return null;
  const mid = images[Math.floor(images.length / 2)];
  return mid.url;
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
};

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  const parsed = url.parse(req.url, true);
  const p = parsed.pathname;

  const json = (code, obj) => {
    res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(obj));
  };

  if (p === "/api/now-playing") {
    return json(200, await nowPlaying());
  }

  if (p === "/login") {
    if (!CFG.clientId) return json(400, { error: "SPOTIFY_CLIENT_ID kosong di .env" });
    const scopes = "user-read-currently-playing user-read-playback-state user-read-recently-played";
    const auth = "https://accounts.spotify.com/authorize?" + new URLSearchParams({
      response_type: "code",
      client_id: CFG.clientId,
      scope: scopes,
      redirect_uri: CFG.redirectUri,
      state: "portfolio",
    });
    res.writeHead(302, { Location: auth });
    return res.end();
  }

  // OAuth callback bisa mendarat di /callback ATAU di / (tergantung Redirect URI
  // yang didaftarkan di Spotify Dashboard). Deteksi lewat presence ?code=
  if (p === "/callback" || (p === "/" && parsed.query.code)) {
    const code = parsed.query.code;
    if (!code) return json(400, { error: "no code", detail: parsed.query });
    if (parsed.query.error) {
      res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(`<pre style="font-family:system-ui;padding:40px">Spotify menolak:\n${escapeHtml(parsed.query.error)}\n${escapeHtml(parsed.query.error_description || "")}</pre>`);
    }
    if (!CFG.clientId || !CFG.clientSecret) return json(400, { error: "client id/secret kosong" });
    const basic = Buffer.from(`${CFG.clientId}:${CFG.clientSecret}`).toString("base64");
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code: String(code),
      redirect_uri: CFG.redirectUri,
    }).toString();
    const r = await request(
      {
        hostname: "accounts.spotify.com",
        path: "/api/token",
        method: "POST",
        headers: {
          Authorization: `Basic ${basic}`,
          "Content-Type": "application/x-www-form-urlencoded",
          "Content-Length": Buffer.byteLength(body),
        },
      },
      body
    );
    if (r.status !== 200 || !r.json) {
      res.writeHead(500, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(`<pre>Gagal tukar code:\n${r.status}\n${escapeHtml(r.body)}</pre>`);
    }
    const rt = r.json.refresh_token;
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(`<!doctype html><meta charset="utf-8">
<body style="font-family:system-ui;background:#0d0d10;color:#eee;padding:40px;line-height:1.6">
<h2>✅ Spotify tersambung</h2>
<p>Copy baris ini ke <code>C:\\Users\\User\\portfolio\\.env</code>:</p>
<pre style="background:#1b1b22;padding:16px;border-radius:8px;overflow:auto">SPOTIFY_REFRESH_TOKEN=${rt || "(tidak ada — coba logout app lalu /login lagi)"}</pre>
<p>Setelah itu restart server (Ctrl+C lalu <code>node server.js</code>).</p>
</body>`);
  }

  // static
  let file = p === "/" ? "/index.html" : p;
  file = path.normalize(file).replace(/^(\.\.[/\\])+/, "");
  const full = path.join(PUBLIC, file);
  if (!full.startsWith(PUBLIC)) {
    res.writeHead(403);
    return res.end("forbidden");
  }
  fs.readFile(full, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      return res.end("404");
    }
    res.writeHead(200, { "Content-Type": MIME[path.extname(full).toLowerCase()] || "application/octet-stream" });
    res.end(data);
  });
});

function escapeHtml(s) {
  return String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
}

server.listen(CFG.port, "127.0.0.1", () => {
  console.log(`Portfolio jalan di http://127.0.0.1:${CFG.port}`);
  console.log(`Spotify: ${configured() ? "terkonfigurasi" : "BELUM (isi .env lalu buka /login)"}`);
});
