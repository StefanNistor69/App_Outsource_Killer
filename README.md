# Patchbay (working name)

A home for small apps that work together. You describe an app to Claude in a normal chat, Claude builds it through this project's MCP server, and you try it and keep it in your home. Connected apps update each other.

## Put it online (about 10 minutes)

You need [Node.js](https://nodejs.org) 22 or newer and a free Cloudflare account. In a terminal, inside this folder:

```
npm install
npx wrangler login
npm run deploy
```

The first deploy creates the database for you and prints your address, such as `https://patchbay.<your-name>.workers.dev`.

Then, straight away:

1. Stop strangers from signing up: `npx wrangler secret put SIGNUP_CODE` and type any code. New homes now need it.
2. Open the address, choose **Create a new home** and sign up. You are the manager.
3. On your phone, open the same address and follow **Add to home screen**.

## Update

```
git pull
npm install
npm run deploy
```

Your apps, people and records stay, because they live in your Cloudflare database, not in this folder.

## Connect Claude

1. In Claude on the web or desktop, open the connector settings and add a custom connector.
2. Paste your address with `/mcp` at the end.
3. Choose Connect. Your home asks for permission; choose Allow.

Then ask, for example: *Using my Patchbay connector, build me an app to plan jobs.* Building uses your Claude plan, not API credits.

Claude connects from the internet, so this step needs the online version. It cannot reach a copy running only on your computer.

## Try it on your computer first

`npm run dev`, then open http://localhost:8787. `npm test` runs the whole loop in a real Chrome (set `CHROME` to its path if it is not at `/usr/bin/google-chrome`).

## How it fits together

| Part | Where | What it does |
| --- | --- | --- |
| Home | `home/` | Installable web app: board, preview, approvals, connections, activity, team |
| Runtime | `runtime/` | Runs inside each app's locked page; the components apps are built from |
| Gatekeeper | `worker/gate.ts` | Checks and logs every read and write; runs connections |
| Checks | `worker/check.ts` | Compiles code and compares it with its description file |
| MCP server | `worker/mcp.ts`, `worker/guide.ts` | What Claude can do, and the guide it follows |
| Icons and single apps | `worker/icons.ts`, `home/icons.ts` | Icon checks, icon files, and the page and manifest of each app |
| Services | `shared/service.ts`, `worker/services.ts` | Outside data: the description format, fetching, keys, shared answers, limits |
| Map and location | `runtime/map.tsx`, `home/Frame.tsx` | Building blocks for apps about places |
| Shared rules | `shared/model.ts` | Vocabulary, description file format, connection engine |
| Examples | `examples/` | Three apps used by the tests. They are not installed in your home |

- **No deploy per app.** App code is a database row. The home loads the kept version into a sandboxed frame.
- **Claude proposes, people approve.** The MCP server has no tool to approve an app, permission or connection, and none to read records.
- **Connections use no AI when they run.** Claude writes the mapping once. After approval, plain code runs it, once per event.
- **Every app can have its own home screen icon.** It is offered as soon as an app is kept, and from every app after that. On a computer, a QR code hands over to the phone. Claude draws the icon as simple shapes; a manager's browser turns it into the PNG phones need. The home lives under `/h` and each app under `/a/<id>`, so phones treat them as separate apps.
- **Services give apps data from the internet without giving them the internet.** Claude describes a source (address, requests, parameters, answer format) with `propose_service`. A manager sees where it reads from and what it sends, enters any key, and allows it. The gatekeeper then fetches, trims and shares the answers. A new source needs no code and no deploy.
- **People should rarely meet a key.** Sources without a key are tested the moment Claude suggests them and are allowed together with the app. A source you connected can be offered to every home (Menu, Connected software, Offer to every home), so your users never set it up. Only the first home made on an installation can offer sources; its managers run this Patchbay. When a key cannot be avoided, the person gets steps, a paste button and a link for a helper.
- **Large apps.** Claude writes an app as many files on a workbench (`write_files`, `edit_file`), and `save_app` checks them together: missing screens, dead links, unknown components, thin or unfinished apps go back to Claude. When you open the preview, every screen is also opened once in a hidden copy on your device, and `check_app` tells Claude which ones crashed, stayed empty or did not fit. The kit in `runtime/pro.tsx` supplies the app frame, tables, forms, boards, charts and maps. `examples/shop` and `examples/drive` are complete apps that Claude studies.
- **Connected software.** One general connector, with descriptions instead of code. Three ways in: sign in (OAuth, also with registration done by Patchbay itself), a key or client ID with steps, or nothing for open data. Software with an MCP address offers its own tools. `worker/directory.ts` lists software that is ready to pick; Claude can describe any other. Keys and passes are locked with AES-GCM in the database, and what unlocks them is in KV.
- **Changes need two yeses.** You allow which changes an app may make, and Patchbay asks again before serious ones (money, messages, deleting), on a question the app cannot touch. You can switch that second question off for one action in one app, and back on under Details.
- **Apps and software can set each other in motion.** An event in one app can run an action in another app or a change in connected software, approved once, without a new version of either.
- **Vendors that want a registration** (Google, HubSpot and others): connect it once with your own client ID and secret, then choose Offer to every home. Everyone else only signs in. The return address to register is `https://<your address>/oauth/back`.
- **Undo** switches back to a saved version. Records are not rolled back.

## Known limits of this version

- Cloudflare's free plan allows 10 ms of computing for each request. Saving the files of a large app can need more, which shows as error 1102. The paid Workers plan ($5 a month) removes this.
- Nothing runs while no app is open: no webhooks, no background sync, no notifications.
- Some vendors accept only software they have approved. Patchbay then says so, and a key or your own registration is the way in.

- Get an outside security review before real customer or staff data goes in, and check the privacy rules for staff data in your country.
- No password reset or email. If someone is locked out, invite them again with another email address.
- Open screens refresh every 3 seconds. Apps need a connection; only the home's own screens open offline.
- Actions make one change each: create a record, or update one. Lists hold up to 20,000 records of a type.
- Photos are stored in the database, shrunk to about 450 KB. Move them to file storage before heavy use.
- Password checks use more processor time than most requests. If sign-in fails on Cloudflare's free plan with error 1102, move to the paid Workers plan.
- On iPhone, each new icon signs in its owner once with a one-hour, single-use link. Icons already on a phone do not change when the drawing changes; remove them and add them again.
- Answers from other software can be up to 8 MB, as JSON, CSV, XML, feeds or text. No permanent streams and no zip files.
- Large answers use a lot of processor time. If a service fails with error 1102 on Cloudflare's free plan, ask for a smaller part or move to the paid plan.
- Check each source's terms before you offer an app to customers. Maps use OpenStreetMap's free pictures, which suit light use only; the address to change is in `home/Frame.tsx`.
- Keys are encrypted, with the unlocking part in a separate store. Both are in your Cloudflare account, so whoever controls that account can reach them.
- No payments, background work or public catalog.
