# Ashbrook Studios

This folder is the full website. The HTML lives in public/index.html. The server handles sign-in, private downloads, release history, and cloud saves. Keep the whole folder together.

## Publish from GitHub

1. Create a blank private repository named ashbrook-studios at https://github.com/new. Choose uploading an existing file. Drag the contents of this folder into the upload area. Commit the files. Confirm that render.yaml, server.js, package.json and the public folder are at the repository root. Never upload the ZIP itself, Unity project, builds, accounts, admin key or .env.
2. Open https://dashboard.render.com and select New → Blueprint. Connect only this repository. Review the Starter web service and 5 GB persistent disk charges before deploying. Use one instance. Render installs production dependencies, starts the server and supplies its own HTTPS address.
3. Open the service URL. Check the game library. In the service Settings, add your custom domain. At your registrar, enter the exact DNS records Render provides. Keep existing mail records. Verify in Render and wait for HTTPS. Follow https://render.com/docs/custom-domains.
4. Once HTTPS works, add ORIGIN in the service Environment with your exact preferred URL, for example https://example.com with no trailing slash. Save and redeploy. Use that same address for all logins. The built-in Render URL redirects to it.
5. In the private Render service Shell run `cat /var/data/ashbrook/admin-key.txt` privately and keep the key in your password manager. Never share it. Open /#admin on your domain and sign in. The hosted database starts fresh, separate from your PC.
6. Create a player email login. Sign out, sign in as admin and grant that email Still Open alpha access, then sign out again. Email registration does not yet verify inbox ownership. Only invite trusted testers. Google and payments stay disabled until configured.
7. On your development PC, open %LOCALAPPDATA%\AshbrookTools and create origin.txt containing the same HTTPS origin on one line. Rebuild in Unity with Ashbrook → Build Still Open Installer. The old 0.1.0 build uses localhost. Do not distribute that version. Upload the NEW Setup.exe using Studio admin, with version and notes. Confirm downloads and pairing from another PC. This publishes the release to authorized accounts.
8. Keep builds out of GitHub. Code pushes can redeploy the site. Game updates use the admin dashboard. Back up the persistent disk before upgrades. Check size and bandwidth regularly. At 125 MB per release, five uploads daily use about 625 MB/day. Hide and delete old releases or increase the disk. Deleting the service or disk can lose your database and saves.

## Budget

The supplied configuration uses paid hosting. Estimate $7/month for Starter plus $1.25/month for 5 GB of disk. Hobby includes 5 GB/month outbound, about 40 downloads at 125 MB before other traffic. Additional public outbound traffic costs $0.15/GB. Domain registration, renewals, taxes, backups and other usage are separate. Verify current rates at https://render.com/pricing and https://render.com/docs/outbound-bandwidth.

## Local preview and testing

Use Node 26.13.1. Run npm ci, npm test and npm start. Visit http://localhost:3211. On Windows you can double-click Start Store.cmd. Local data is stored under %LOCALAPPDATA%\AshbrookStore. Avoid running two local copies simultaneously.

For optional Google login set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET privately on the server and register your HTTPS origin followed by /auth/google/callback. Do not commit credentials. Email and Google profiles are separate. The Stripe integration accepts test credentials only. Before real sales implement email verification, recovery, refund handling and production payment checks. Do not put saleable builds behind sandbox checkout.
