# Portfolio — An Nuha Muhammad N

Website portofolio statis + Spotify "Now Playing" live.

```
portfolio/
├── server.js          server Node.js (tanpa dependency)
├── .env               kredensial Spotify
└── public/
    └── index.html     halaman portofolio
```

## Cara jalanin

```bash
cd C:\Users\User\portfolio
node server.js
```

Buka http://127.0.0.1:3000

## Sambungin Spotify (sekali doang)

### 1. Bikin app di Spotify Developer

1. Buka https://developer.spotify.com/dashboard
2. Login pakai akun Spotify kamu
3. Klik **Create app**
4. Isi:
   - App name: `Portfolio` (bebas)
   - App description: `Now playing widget`
   - Redirect URI: `http://127.0.0.1:3000/callback`  ← **harus persis**
   - Which API/SDKs: centang **Web API**
5. Save → buka app → **Settings** → catat **Client ID** dan **Client Secret**
   (klik "View client secret")

### 2. Isi .env

Edit `C:\Users\User\portfolio\.env`:

```
SPOTIFY_CLIENT_ID=isi_client_id_kamu
SPOTIFY_CLIENT_SECRET=isi_client_secret_kamu
SPOTIFY_REFRESH_TOKEN=
SPOTIFY_REDIRECT_URI=http://127.0.0.1:3000/callback
PORT=3000
```

### 3. Ambil refresh token

1. Restart server: `node server.js`
2. Buka http://127.0.0.1:3000/login
3. Klik **Agree** di halaman izin Spotify
4. Halaman callback bakal nampilin baris `SPOTIFY_REFRESH_TOKEN=...`
5. Copy baris itu ke `.env`
6. Restart server lagi

### 4. Tes

```bash
curl http://127.0.0.1:3000/api/now-playing
```

Kalau lagi muter lagu di HP/desktop, bakal keluar JSON judul + artis + album art.

## Catatan

- Refresh token nggak expired. Sekali ambil, seterusnya kepakai.
- Kalau ganti Client ID/Secret, harus ambil refresh token baru.
- Lagu yang muncul = yang diputar di akun Spotify mana pun (HP, desktop, web player),
  asal satu akun.
- Kalau lagi nggak muter apa-apa, widget nampilin lagu terakhir diputar.
- Jangan commit `.env` ke Git. Kalau mau publish ke internet, secret-nya taruh di
  environment variable server, bukan frontend.
