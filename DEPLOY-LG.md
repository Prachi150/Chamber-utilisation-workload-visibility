# Chamber Utilisation dashboard: deploying inside LG's network

The dashboard is a folder of static web files. A small web server inside LG sends those files to each user's browser. The browser then reads chamber data directly from IOsense, using that user's own IOsense sign-in.

```
LG user's browser ── loads the page ──▶ dashboard server, port 8424         (this package)
        │
        └────────── reads chamber data ─▶ IOsense API, http://10.102.120.46:3002   (read-only)
```

The server stores no data, passwords or tokens, and never connects to IOsense itself.

## What you need

- **A machine inside LG's network** that LG users' PCs can reach. The IOsense server (10.102.120.46) works.
- **Node.js 18 or newer** on that machine (check with `node -v`). There is nothing to install with npm and no internet access is needed. If the machine has no Node.js, see [Without Node.js](#without-nodejs).
- **TCP port 8424** open from users' PCs to that machine.
- **Access to IOsense from users' PCs.** If IOsense opens for a user at http://10.102.120.46, the dashboard can read its data on that PC.

## Install

The package is `chamber-utilisation-lg.tar.gz`. It contains `site/` (the dashboard), `serve.mjs` (the web server), this guide and `BUILD.txt` (the build date).

1. **Copy it to the server.** Run this on the PC you use to SSH into LG; Windows 10 and later include `scp` and `tar`:
   ```sh
   scp chamber-utilisation-lg.tar.gz <user>@<server>:~
   ```
2. **Unpack it and start it** on the server:
   ```sh
   tar -xzf ~/chamber-utilisation-lg.tar.gz -C ~
   node ~/chamber-utilisation-lg/serve.mjs
   ```
   It prints the address, for example `http://10.102.120.46:8424/`. Press Ctrl+C to stop it.
3. **Check it from an LG PC.** Open `http://<server>:8424/`. Without a token in the address, it should say **Open this dashboard from IOsense**. To see the dashboard itself, follow the steps under [Signing in](#signing-in).
4. **Keep it running** after you log out and after a reboot, with one of these:
   - **pm2** (if `pm2 -v` works):
     ```sh
     pm2 start ~/chamber-utilisation-lg/serve.mjs --name chamber-utilisation
     pm2 save
     ```
     Run `pm2 startup` once and follow the command it prints, so that pm2 starts again at boot.
   - **systemd** (needs sudo). Create `/etc/systemd/system/chamber-utilisation.service`, using the path that `which node` prints:
     ```ini
     [Unit]
     Description=Chamber Utilisation dashboard
     After=network.target

     [Service]
     User=<user>
     ExecStart=/usr/bin/node /home/<user>/chamber-utilisation-lg/serve.mjs
     Restart=always

     [Install]
     WantedBy=multi-user.target
     ```
     Then run `sudo systemctl daemon-reload && sudo systemctl enable --now chamber-utilisation`.
   - **A Windows server**: create a Task Scheduler task that runs `node C:\chamber-utilisation-lg\serve.mjs` at startup.
5. **Open the port** if PCs can't connect:
   - Ubuntu: `sudo ufw allow 8424/tcp`
   - RHEL or CentOS: `sudo firewall-cmd --permanent --add-port=8424/tcp && sudo firewall-cmd --reload`
   - Windows: `netsh advfirewall firewall add rule name="Chamber Utilisation" dir=in action=allow protocol=TCP localport=8424`
   - Any firewall between the offices and the server is managed by LG IT.

To use a different port, start the server with `PORT=<port> node serve.mjs`.

## Signing in

The dashboard has no sign-in form. It signs in **only from the token in its address**:

```
http://<server>:8424/?token=<SSO token>
```

- **When IOsense opens the dashboard,** it adds the token itself, so users go straight to the dashboard.
- **To open it by hand** (for example to test it): in IOsense, go to **Profile → Generate Token**, copy the **SSO token**, and open the address above with it.

After sign-in, the page shows all 12 chambers and each chamber's runtime and downtime.

- **The token is removed from the address bar** as soon as it is read; any other part of the address stays.
- **An SSO token works only once.** Reloading the page keeps the session, but a new link needs a new token.
- **The session belongs to one browser tab** and ends when the tab is closed. There is no Sign out button; signing out belongs to IOsense.
- **Without a valid token**, the page says **Open this dashboard from IOsense**, with the reason underneath. The reason is one of: no token in the link, the token was not accepted, or the session has expired.
- **Use only the one-time SSO token in links,** never a session token (the long one starting `eyJ`). The address can stay in the browser's history, and a session token would remain usable from there until it expires.

## Settings (no rebuild needed)

The settings are in `site/dashboard-config.json`:

```json
{
  "iosenseApiUrl": "http://10.102.120.46:3002",
  "iosenseOrganisation": "http://10.102.120.46",
  "chamberPageUrl": "http://10.102.120.46/devices/lg_env_chmbr_tst?devID={devID}"
}
```

| Key | Meaning |
|---|---|
| `iosenseApiUrl` | The IOsense API address, as users' browsers reach it. |
| `iosenseOrganisation` | The IOsense web address. It is sent as the `organisation` header, and the **Open IOsense** link points to it. |
| `chamberPageUrl` | A chamber's own IOsense page. `{devID}` becomes the chamber's device ID; `{from}` and `{to}` (ISO dates) or `{fromMs}` and `{toMs}` become the selected range, if the page ever takes them. Each chamber then gets a ↗ link by its name and an **Open Chamber …** button in its panel, both opening a new tab. Remove the line to hide the links. |

To change a setting, edit the file, save it and reload the page; no restart is needed. Every browser downloads this file, so **never put a password or token in it**.

## Use http, not https

The IOsense API runs on plain http, and browsers block an https page from calling an http API ("mixed content"). Serve the dashboard over http, the same way IOsense itself is served. If IOsense moves to https, serve the dashboard over https too and update `iosenseApiUrl`.

The dashboard must sit at the root of its address, for example `http://<server>:8424/`. A sub-path such as `http://10.102.120.46/chamber/` needs a different build.

## Without Node.js

Any web server can host the `site` folder:

- **nginx**:
  ```nginx
  server {
    listen 8424;
    root /home/<user>/chamber-utilisation-lg/site;
    location /_next/static/ { add_header Cache-Control "public, max-age=31536000, immutable"; }
    location / { add_header Cache-Control "no-cache"; try_files $uri $uri.html $uri/ =404; }
    error_page 404 /404.html;
  }
  ```
- **Python 3**, for a quick trial: `python3 -m http.server 8424 --directory ~/chamber-utilisation-lg/site`
- **Node.js without installing it**: on your PC, download the "Linux x64 binary" from nodejs.org, copy it over with `scp` and unpack it. Then run `<unpacked folder>/bin/node ~/chamber-utilisation-lg/serve.mjs`.

## Updating to a new version

Copy the new `chamber-utilisation-lg.tar.gz` to the server as in step 1, then run:

```sh
cp ~/chamber-utilisation-lg/site/dashboard-config.json ~/dashboard-config.backup.json
rm -rf ~/chamber-utilisation-lg/site
tar -xzf ~/chamber-utilisation-lg.tar.gz -C ~
# Only if you had changed the settings:
# cp ~/dashboard-config.backup.json ~/chamber-utilisation-lg/site/dashboard-config.json
pm2 restart chamber-utilisation        # or: sudo systemctl restart chamber-utilisation
```

Users see the new version the next time they reload the page.

## Troubleshooting

| What you see | What to do |
|---|---|
| The page doesn't open | On the server, run `curl -I http://localhost:8424/`. If it shows `200 OK`, a firewall is blocking port 8424 between the PC and the server. If not, the server isn't running: check `pm2 logs chamber-utilisation` or `journalctl -u chamber-utilisation`. |
| `Port 8424 is already in use` | Another program is using the port. Start on another one with `PORT=<port> node serve.mjs` and use that port in links. |
| "Could not reach IOsense at http://10.102.120.46:3002" | This PC can't reach the IOsense API. Check that IOsense opens on this PC, and that the dashboard address starts with `http://`, not `https://`. |
| "The link's sign-in token was not accepted" | The token has already been used or has expired. Open the dashboard from IOsense again, or use a newly generated SSO token. |
| "Open this dashboard from IOsense" after a while | The IOsense session has expired. Open the dashboard from IOsense again. |
| "This page was opened without an IOsense sign-in token" | The address has no `?token=`. Open the dashboard from IOsense, or add a token as shown under [Signing in](#signing-in). |
| A chamber shows "No data for this range" | IOsense didn't answer for that chamber. A note at the top of the page names the chamber and gives the reason. |
| `Runtime —` under a chamber | IOsense returned no runtime or downtime for that chamber in the selected range. |
| The old version still shows after an update | Reload with Ctrl+F5. |

## What the dashboard calls in IOsense

All three calls are read-only. The dashboard never writes to IOsense.

| Call | Purpose |
|---|---|
| `GET /api/retrieve-sso-token/{ssoToken}` | Sign-in: exchanges the SSO token for a session |
| `PUT /api/account/LGEC/testLogs/{page}/{limit}` | Each chamber's test logs for the selected range |
| `PUT /api/account/LGEC/runTimeDownTime` | Each chamber's runtime and downtime for the selected range |

## Installing from git instead

If the server can reach GitHub, the npm registry and Google Fonts (the build downloads the dashboard's font), it can build the dashboard itself. This needs **Node.js 20.9 or newer**.

Clone with a read-only credential for this server, such as a GitHub deploy key. Don't reuse a personal access token. Then run:

```sh
git clone <repository> ~/chamber-utilisation
cd ~/chamber-utilisation/frontend
npm ci
npm run package:lg
pm2 start release/chamber-utilisation-lg/serve.mjs --name chamber-utilisation
pm2 save
```

To update to a new version:

```sh
cd ~/chamber-utilisation && git pull && cd frontend && npm ci && npm run package:lg && pm2 restart chamber-utilisation
```

Use `npm run package:lg`, not `npm run build` on its own: it puts the site, the server and this guide where pm2 expects them. To change a setting, edit `release/chamber-utilisation-lg/site/dashboard-config.json`, or change `frontend/public/dashboard-config.json` in the repository so that the change survives the next update.

## Building the package (Faclon)

In `frontend/`, run `npm run package:lg`. It builds the site, then writes `release/chamber-utilisation-lg/` and `release/chamber-utilisation-lg.tar.gz`.
