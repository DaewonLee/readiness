# Readiness app

A phone, tablet and desktop app for the lab's **Readiness** Google Sheet. It shows the
`samples`, `series` and `knives` tabs as compact, searchable lists. People can open a row to
see every field, edit it, add new rows, and attach photos from the phone camera.

All data stays in the Google Sheet. Team members never get access to the sheet or to Google
Drive. Only the admin does.

## How it works

```
 Phone / desktop browser                 Google (runs as the admin)
┌──────────────────────┐   HTTPS    ┌───────────────────────────────┐
│ web/  (the app)      │ ─────────▶ │ apps-script/Code.gs           │
│ hosted on GitHub     │            │  • checks who is signed in     │
│ Pages, installable   │ ◀───────── │  • checks their access per tab │
│ on the home screen   │    JSON    │  • reads/writes the sheet      │
└──────────────────────┘            │  • saves photos in Drive       │
          │                         └───────────────────────────────┘
          └── "Sign in with Google" (identity only: name and email)
```

- **`apps-script/Code.gs`** is the server. It lives inside the Google Sheet (Extensions →
  Apps Script) and runs under the admin's account. It is the only thing that touches the sheet
  and the photo folder.
- **`web/`** is the app: one web app for iPhone, Android and desktop. It can be added to the
  home screen like a regular app.
- **`test/`** holds the server tests and a local fake server for trying the app without Google.

## What the app adds to the sheet

This is done by `setup` (step 2 below), or automatically on first use:

| Change | Why |
|---|---|
| A hidden **`app_id`** column at the end of `samples`, `series` and `knives` | Gives each row a permanent ID, so edits and photos land on the right row even after sorting or inserting rows. Don't edit or delete it. |
| A **`photos`** tab | One row per photo: which item it belongs to, its caption, who added it and when, and a Drive link you can click. |
| A **`changelog`** tab | One row per change made in the app: when, who, which row and column, and the old and new values. App edits are saved under the admin's account, so this is where you see who changed what. |
| A **"Readiness app photos"** folder in the admin's Drive | Holds the photos, plus small copies in a `thumbnails` subfolder. Photos are shrunk to 1600 px before upload, usually to a few hundred KB each. |

Changes made in the app and directly in the sheet mix safely:
- **Rows added directly in the sheet** get an ID the next time the app reads that tab.
- **Simultaneous edits to the same field** don't overwrite each other. The second person is told
  and shown the latest values first.
- **Cells calculated by a formula** can't be edited from the app.
- **Text that starts with `=`** is stored as plain text, never run as a formula.

## One-time setup

You need:
- the admin's Google account (the one that owns the sheet)
- a Google Cloud project, for the "Sign in with Google" button
- this repository on GitHub, for hosting the app

### 1. Google Cloud: create the sign-in client

1. Go to <https://console.cloud.google.com/>. Create a project, for example "Readiness app".
2. Open **Google Auth Platform**, also listed as "APIs & Services → OAuth consent screen", and
   click **Get started**.
   - App name: `Readiness`. Use the admin's email for the support and contact emails.
   - Audience: **External**.
3. Under **Audience**, click **Publish app** so any Google account can try to sign in.
   - The app only asks for name and email, so Google doesn't need to review it.
   - The access list in the sheet still decides who actually gets in.
   - Alternatively, leave it in "Testing" and add each person as a test user (100 at most).
4. Under **Clients**, click **Create client** and choose **Web application**.
   - **Authorized JavaScript origins:** `https://<github-user>.github.io`
   - **Authorized redirect URIs:** `https://<github-user>.github.io/<repo-name>/`
     (with the trailing slash)
5. Copy the **Client ID**. It ends in `.apps.googleusercontent.com`.

### 2. The server, in the Google Sheet

1. Open the Readiness sheet and choose **Extensions → Apps Script**.
2. Replace everything in `Code.gs` with the contents of [`apps-script/Code.gs`](apps-script/Code.gs),
   then save.
3. Click **Project Settings** (gear icon). Under **Script properties**, add:
   - `GOOGLE_CLIENT_ID`: the Client ID from step 1.
   - `ADMIN_EMAILS`: your email. Separate several with commas. Admins can view and edit every tab.
4. Go back to **Editor**, choose `setup` in the function menu next to **Debug**, and click **Run**.
   - Google asks you to authorize the script.
   - If it says "Google hasn't verified this app", click **Advanced → Go to … (unsafe)**. It's
     your own script.
   - When it finishes, the execution log shows the photo folder's link.
5. Click **Deploy → New deployment**. Choose the gear icon, then **Web app**.
   - **Execute as:** Me
   - **Who has access:** Anyone
   - Click **Deploy** and copy the **Web app URL**. It ends in `/exec`.

"Anyone" only means the address can be reached. The script still refuses anyone who isn't
signed in with Google and on the access list.

### 3. The app, on GitHub Pages

1. Put the two values in [`web/.env.production`](web/.env.production):
   ```
   VITE_API_URL=https://script.google.com/macros/s/…/exec
   VITE_GOOGLE_CLIENT_ID=….apps.googleusercontent.com
   ```
2. On GitHub, go to **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Push to `main`. The **Publish app** workflow runs the tests, builds the app and publishes it
   at `https://<github-user>.github.io/<repo-name>/`.

GitHub Pages on a private repository needs a paid GitHub plan. Use a public repository, or
host `web/dist` elsewhere. Nothing secret is in this repository: the client ID and the web app
URL are safe to publish.

### 4. Install it on phones and computers

- **iPhone or iPad:** open the address in Safari, tap **Share**, then **Add to Home Screen**.
- **Android:** open it in Chrome, tap **⋮**, then **Add to Home screen** or **Install app**.
- **Mac or PC:** open it in Chrome or Edge and click the install icon in the address bar, or
  just bookmark it.

## Giving the team access

Until there is an `access` tab, only the people in `ADMIN_EMAILS` can sign in. To let others
in, add a tab named **`access`** to the sheet:

| email | name | samples | series | knives |
|---|---|---|---|---|
| alex@gmail.com | Alex | edit | view | view |
| jordan@university.edu | Jordan | view | | |

- Each tab column holds `edit`, `view`, or nothing (no access).
- People only see the tabs they have access to.
- Changes apply on their next action. Removing someone's row cuts them off right away.
- The `name` column is just for you.

## Editing the sheet directly

The admin can keep working in the sheet as usual. The app picks up changes the next time it
loads a tab: when it's opened, when someone returns to it after a minute, or when they tap ↻.

| In the sheet you… | What happens in the app |
|---|---|
| Change a value | The new value shows up. If someone was editing that same field in the app, their save is stopped and they're shown your value first. |
| Add rows, anywhere | They show up and get an ID automatically. Blank spacer rows are ignored. |
| Delete a row | It disappears. Its photos stay in the `photos` tab and in Drive but no longer show. |
| Add, delete or move columns | The app follows: new columns appear in the details and the form under their header. If someone is mid-edit, nothing is saved into the wrong column; their form refreshes and keeps what they typed. |
| Rename a column | Fine, with one catch: the columns named in `TABS` in `Code.gs` (such as `Sample ID` and `Current location`) set each list row's name, badge and second line. Rename one of those and update `TABS` too. |
| Rename a tab, or add a new one | Needs a change to `TABS` in `Code.gs`, plus a new column in the `access` tab for a new tab. |
| Use a formula | The value shows in the app, but only the sheet can change it. |
| Put links in a column whose name contains "link" or "url" (such as `viewer links` in series) | Each line of the cell shows as a button that opens the link. To name a link, type the name before it on the same line: `aligned stack https://…`. In a sheet cell, Ctrl+Enter (⌘+Enter on a Mac) starts a new line. Web addresses in other columns are clickable too. |

Two things to avoid:
- **Sorting only part of the columns.** Use **Sort sheet** from a column letter's ▾ menu, or a
  filter. **Sort range** on a selection that leaves out the hidden `app_id` column would
  scramble which ID belongs to which row.
- **Editing or deleting the hidden `app_id` column.** If it's deleted, the app makes new IDs
  and existing photos lose their link to their rows.

To remove a photo, delete its row in the `photos` tab and, if you like, trash the file in Drive.
The `changelog` tab only records changes made in the app. For changes made in the sheet, use
**File → Version history**.

## Changing things later

- **Server code:** paste the new `Code.gs` into Apps Script and save. Then go to
  **Deploy → Manage deployments**, click ✏️, set Version to **New version**, and click
  **Deploy**. The web app URL stays the same.
- **Which tabs are shown, and how each list row looks:** edit `TABS` at the top of `Code.gs`.
  That sets the row name, the badge on the right, and the second line. Then deploy a new version.
- **Sign everyone out:** delete the `SESSION_SECRET` script property. Sign-ins otherwise last
  30 days.
- **App:** change files in `web/` and push to `main`. Phones pick up the new version when the
  app is next opened. It can take a few minutes, because GitHub caches pages briefly.

## Local development

Requires Node.js 22 or later.

```bash
npm test                      # server tests, against a fake Google Sheet and Drive
node test/dev-server.mjs      # fake server on http://localhost:8787 with made-up data
cd web && npm install && npm run dev   # the app on http://localhost:5173
```

In development the app shows an email box instead of Google sign-in. Use `admin@example.com`
(admin), `editor@example.com` or `viewer@example.com`; the fake access tab is in
`test/dev-server.mjs`.

## Limits worth knowing

- **Speed:** Apps Script typically takes 1–3 seconds per request. The app keeps a copy of each
  tab, so lists open instantly and refresh in the background.
- **Usage:** a lab's use stays well within Apps Script's free daily quotas.
- **Storage:** photos count against the admin's Drive storage.
- **Offline:** the app needs a connection to load fresh data or save changes.
