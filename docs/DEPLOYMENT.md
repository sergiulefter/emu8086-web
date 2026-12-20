# Deployment

Provide the corresponding source for the code delivered to users. Cloudflare Workers
builds link to the build commit in the project repository. For a fork or a manual
release, set `VITE_SOURCE_URL` to the URL of the matching source tree or archive
before building. Check **Help → About** and keep the source available for as long
as the build is served. Review third-party terms before redistributing bundled files.

## Local checks

Run `npm run build:cloudflare` to test, type-check, build and validate the files in `dist/`.
Use `npm run preview` to inspect the result locally.

- `/` opens the emulator. The footer lives outside the React root so the guide and source
  links remain available while the application loads and when JavaScript is disabled.
- `/guide/` serves the standalone guide from `public/guide/index.html`.
- `/documentation/` serves the original EMU8086 manual. Vite adds attribution, links to
  current compatibility information and [selective indexing rules](SEARCH_ENGINE_SETUP.md)
  to the served copies. The original files stay unchanged.

The build uses relative asset paths. The development and preview servers support the same
directory indexes as production.

## Official site

Cloudflare Workers serves `dist/` at [emu8086.sergiulefter.com](https://emu8086.sergiulefter.com/).
The custom domain and asset directory are configured in [wrangler.jsonc](../wrangler.jsonc).

For an authorised manual release, sign in with `npx wrangler login`. Use `npm run deploy:check`
for validation and a Wrangler dry run. Run `npm run deploy` to repeat the checks and publish.

For automatic deployment, connect `sergiulefter/emu8086-web` to the `emu8086` Worker's Builds settings.

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Root directory | `/` |
| Build command | `npm run build:cloudflare` |
| Deploy command | `npx wrangler deploy` |
| Node.js version | [`.node-version`](../.node-version) |

Once connected, pushes and merged pull requests to `main` trigger deployment. GitHub CI runs
independent checks on pushes and pull requests.

## HTTPS redirect

The redirect is a separate Cloudflare zone setting. Browser storage is specific to the origin.
Anyone using HTTP or the old GitHub Pages site needs to export programs there before losing
access and reopen the saved files on HTTPS.

When enabling the redirect, scope it to HTTP requests for `emu8086.sergiulefter.com`.
Use a permanent 301 or 308 to the same hostname over HTTPS, preserving the path and query.
Check both the home page and a nested URL after the change.

```sh
curl -I http://emu8086.sergiulefter.com/
curl -I "http://emu8086.sergiulefter.com/guide/?example=1"
```

The second response should include `Location: https://emu8086.sergiulefter.com/guide/?example=1`.
