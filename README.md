<p align="center"><a href="https://kutt.to" title="kutt.to"><img src="https://raw.githubusercontent.com/thedevs-network/kutt/9d1c873897c3f5b9a1bd0c74dc5d23f2ed01f2ec/static/images/logo-github.png" alt="Kutt.to"></a></p>

# Kutt.to

This is a community fork of [Kutt](https://github.com/thedevs-network/kutt), the
MIT-licensed, self-hosted URL shortener. The fork adds tools for organizing
branded links, managing custom domains, and understanding click traffic.

The upstream project is available at [kutt.to](https://kutt.to). The upstream
maintainers warn that their former domain, `kutt.it`, is now owned by someone
else. See the [upstream notice](https://github.com/thedevs-network/kutt#kuttto).

[![docker-build-release](https://github.com/thedevs-network/kutt/actions/workflows/docker-build-release.yaml/badge.svg)](https://github.com/thedevs-network/kutt/actions/workflows/docker-build-release.yaml)
[![Uptime Status](https://uptime.betterstack.com/status-badges/v2/monitor/1ogaa.svg)](https://status.kutt.to)
[![Contributions](https://img.shields.io/badge/contributions-welcome-brightgreen.svg)](https://github.com/thedevs-network/kutt/#contributing)
[![GitHub license](https://img.shields.io/github/license/thedevs-network/kutt.svg)](https://github.com/thedevs-network/kutt/blob/develop/LICENSE)

## Table of contents

- [What's new in this fork](#whats-new-in-this-fork)
- [Key features](#key-features)
- [Donations and sponsors](#donations-and-sponsors)
- [Setup](#setup)
- [Docker](#docker)
- [API](#api)
- [MCP server](#mcp-server)
- [Configuration](#configuration)
- [Themes and customizations](#themes-and-customizations)
- [Browser extensions](#browser-extensions)
- [Videos](#videos)
- [Integrations](#integrations)
- [Contributing](#contributing)

## What's new in this fork

- **Redesigned interface.** A shared sidebar and updated layouts for the Dashboard, Links, link statistics, Settings, sign-in, and Admin.
- **Link organization and bulk import.** Organize links with folders and reusable tags, choose a default short-link domain, duplicate links, preview CSV imports, and export links to CSV.
- **Click and conversion analytics.** Filter traffic by date, domain, folder, or tag. Explore referrers and UTM attribution, view approximate city and region activity on an interactive map, and browse paginated click history.
- **Custom domain management.** Add and edit domains on dedicated pages, configure homepage and missing-link redirects, and use optional Domain Connect where supported. A sample CNAME template is included. [Domain Connect template](./docs/domain-connect/example.com.cname.json)
- **Sign-in.** Better Auth adds passkeys, authenticator codes (TOTP) for password sign-in, recovery codes, and configurable Google and OpenID Connect sign-in.

## Key features

- Created with self-host in mind:
  - Zero configuration needed
  - Easy setup with no build step
  - PostgreSQL and SQLite support
  - Ability to disable registration and anonymous links
  - Better Auth sessions, authenticator codes for password sign-in, passkeys, Google sign-in, and OpenID Connect
- Custom domain support
- Set custom URLs, password, description, and expiration time for links
- View, edit, delete and manage your links
- Private statistics for shortened URLs
- Admin page to manage users and links
- Customizability and themes
- RESTful API

## Donations and sponsors

Support the development of Kutt by making a donation or becoming an sponsor.

[Donate or sponsor →](https://btcpay.kutt.to/apps/L9Gc7PrnLykeRHkhsH2jHivBeEh/crowdfund)

## Setup

The only prerequisite is [Node.js](https://nodejs.org/) (version 22 or above). SQLite is the default. PostgreSQL is supported for deployments that use a separate database. Redis is optional for caching.

**Database support for this fork:** PostgreSQL and SQLite (`better-sqlite3`) are
verified with the fork's schema migrations, link organization, click reports,
CSV exports, and conversion tracking. MySQL and MariaDB configuration are
retained from upstream for reference and are outside this fork's support scope.

When you first start the app, you're prompted to create an admin account.

1. Clone this fork or download a ZIP of the branch you want to run from its GitHub **Code** menu.
2. Install dependencies: `npm install`
3. Initialize database: `npm run migrate`
4. Build the browser authentication bundle: `npm run build:auth-client`
5. Start the app for development `npm run dev` or production `npm start`

## Docker

Make sure Docker is installed, then you can start the app from the root directory:

```sh
docker compose up
```

Various docker-compose configurations are available. Use `docker compose -f <file_name> up` to start the one you want:

- [`docker-compose.yml`](./docker-compose.yml): Default Kutt setup. Uses SQLite for the database.
- [`docker-compose.sqlite-redis.yml`](./docker-compose.sqlite-redis.yml): Starts Kutt with SQLite and Redis.
  - Required environment variable: `REDIS_ENABLED`
- [`docker-compose.postgres.yml`](./docker-compose.postgres.yml): Starts Kutt with Postgres and Redis.
  - Required environment variables: `REDIS_ENABLED`, `DB_PASSWORD`, `DB_NAME`, `DB_USER`
- [`docker-compose.mariadb.yml`](./docker-compose.mariadb.yml): Retained upstream MariaDB configuration. Outside this fork's support scope.
  - Required environment variables: `REDIS_ENABLED`, `DB_PASSWORD`, `DB_NAME`, `DB_USER`, `DB_PORT`

Official Kutt Docker image is available on [Docker Hub](https://hub.docker.com/r/kutt/kutt).

## API

[View API documentation →](https://docs.kutt.to)

## MCP server

The optional MCP container serves Streamable HTTP. Compatible clients can
search and create links, manage folders and tags, read aggregate link stats,
and preview CSV imports. [MCP setup and tool reference](./mcp/README.md)

## Configuration

The app is configured via environment variables. You can pass environment variables directly or create a `.env` file. View [`.example.env`](./.example.env) file for the list of configurations.

In production, supply `BETTER_AUTH_SECRET` or retain the previous `JWT_SECRET`.

You can use files for each of the variables by appending `_FILE` to the name of the variable. Example: `BETTER_AUTH_SECRET_FILE=/path/to/secret_file`.

| Variable | Description | Default | Example |
| -------- | ----------- | ------- | ------- |
| `BETTER_AUTH_SECRET` | Random secret of at least 32 characters for Better Auth. Keep it stable across replicas. | - | - |
| `BETTER_AUTH_URL` | Canonical sign-in origin. Defaults to the site URL derived from `DEFAULT_DOMAIN`. | Site URL | `https://links.example.com` |
| `JWT_SECRET` | Previous Kutt secret. Used only as the fallback source for deriving a Better Auth secret. | - | - |
| `PORT` |  The port to start the app on | `3000` | `8888` |
| `SITE_NAME` |  Name of the website | `Kutt` | `Your Site` |
| `DEFAULT_DOMAIN` |  The domain address that this app runs on | `localhost:3000` | `yoursite.com` |
| `LINK_LENGTH` | The length of of shortened address | `6` | `5` |
| `LINK_CUSTOM_ALPHABET` | Alphabet used to generate custom addresses. Default value omits o, O, 0, i, I, l, 1, and j to avoid confusion when reading the URL. | (abcd..789) | `abcABC^&*()@` |
| `DISALLOW_REGISTRATION` | Disable registration. Note that if `MAIL_ENABLED` is set to false, then the registration would still be disabled since it relies on emails to sign up users. | `true` | `false` |
| `DISALLOW_LOGIN_FORM` | Disable email and password login after setting up a passkey or identity provider. | `false` | `true` |
| `DISALLOW_ANONYMOUS_LINKS` | Disable anonymous link creation | `true` | `false` |
| `TRUST_PROXY` | If the app is running behind a proxy server like NGINX or Cloudflare and that it should get the IP address from that proxy server. If you're not using a proxy server then set this to false, otherwise users can override their IP address. | `true` | `false` |
| `DB_CLIENT` |  Which database client to use. This fork verifies `pg` for PostgreSQL and `better-sqlite3` for SQLite. | `better-sqlite3` | `pg` |
| `DB_FILENAME` |  File path for the SQLite database. Only if you use SQLite. | `db/data` | `/var/lib/data` |
| `DB_HOST` | Database connection host. Used with PostgreSQL. | `localhost` | `your-db-host.com` |
| `DB_PORT` | Database port. Used with PostgreSQL. | `5432` | `5432` |
| `DB_NAME` | Database name. Used with PostgreSQL. | `kutt` | `mydb` |
| `DB_USER` | Database user. Used with PostgreSQL. | `postgres` | `myuser` |
| `DB_PASSWORD` | Database password. Used with PostgreSQL. | - | `mypassword` |
| `DB_SSL` | Whether use SSL for the database connection. Used with PostgreSQL. | `false` | `true` |
| `DB_POOL_MIN` | Minimum number of database connection pools. Used with PostgreSQL. | `0` | `2` |
| `DB_POOL_MAX` | Maximum number of database connection pools. Used with PostgreSQL. | `10` | `5` |
| `REDIS_ENABLED` | Whether to use Redis for cache | `false` | `true` |
| `REDIS_HOST` | Redis connection host | `127.0.0.1` | `your-redis-host.com` |
| `REDIS_PORT` | Redis port | `6379` | `6379` |
| `REDIS_PASSWORD` | Redis password | - | `mypassword` |
| `REDIS_DB` | Redis database number, between 0 and 15. | `0` | `1` |
| `SERVER_IP_ADDRESS` | The IP address shown to the user on the setting's page. It's only for display purposes and has no other use. | - | `1.2.3.4` |
| `SERVER_CNAME_ADDRESS` | The subdomain shown to the user on the setting's page. It's only for display purposes and has no other use. | - | `custom.yoursite.com` |
| `CUSTOM_DOMAIN_USE_HTTPS` | Use https for links with custom domain. It's on you to generate SSL certificates for those domains manually—at least on this version for now. | `false` | `true` |
| `ENABLE_RATE_LIMIT` | Enable rate limiting for some API routes. If Redis is enabled uses Redis, otherwise, uses memory. | `false` | `true` |
| `MAIL_ENABLED` | Enable emails, which are used for signup, verifying or changing email address, resetting password, and sending reports. If is disabled, all these functionalities will be disabled too. | `false` | `true` | 
| `MAIL_HOST` | Email server host | - | `your-mail-server.com` |
| `MAIL_PORT` | Email server port | `587` | `465` (SSL) | 
| `MAIL_USER` | Email server user | - | `myuser` | 
| `MAIL_PASSWORD` | Email server password for the user | - | `mypassword` | 
| `MAIL_FROM` | Email address to send the user from | - | `example@yoursite.com` | 
| `MAIL_SECURE` | Whether use SSL for the email server connection | `false` | `true` | 
| `OIDC_ENABLED` | Enable OpenID Connect | `false` | `true` | 
| `OIDC_ISSUER` | OIDC issuer URL | - | `https://example.com/some/path` | 
| `OIDC_POMPT` | OIDC prompt | - | `login` | 
| `OIDC_CLIENT_ID` | OIDC client id | - | `example-app` | 
| `OIDC_CLIENT_SECRET` | OIDC client secret | - | `some-secret` | 
| `GOOGLE_CLIENT_ID` | Google OAuth web client ID. Enables Google sign-in with the client secret. | - | - |
| `GOOGLE_CLIENT_SECRET` | Google OAuth web client secret. | - | - |
| `OIDC_SCOPE` | OIDC Scope | `openid profile email` | `openid email` | 
| `OIDC_EMAIL_CLAIM` | Name of the field to get user's email from | `email` | `userEmail` | 
| `OIDC_BUTTON_TEXT` | OIDC login button text | `Log in with OIDC` | `Log in via Example` | 
| `REPORT_EMAIL` | The email address that will receive submitted reports | - | `example@yoursite.com` | 
| `CONTACT_EMAIL` | The support email address to show on the app | - | `example@yoursite.com` | 

## Themes and customizations

You can add styles, change images, or render custom HTML. Place your content inside the [`/custom`](./custom) folder according to below instructions.

#### How it works:

The structure of the custom folder is like this:

```
custom/
├─ css/
│  ├─ custom1.css
│  ├─ custom2.css
│  ├─ ...
├─ images/
│  ├─ logo.png
│  ├─ favicon.ico
│  ├─ ...
├─ views/
│  ├─ partials/
│  │  ├─ footer.hbs
│  ├─ 404.hbs
│  ├─ ...
```

- **css**: Put your CSS style files here. ([View example →](https://github.com/thedevs-network/kutt-customizations/tree/main/themes/crimson/css))
  - You can put as many style files as you want: `custom1.css`, `custom2.css`, etc.
  - If you name your style file `styles.css`, it will replace Kutt's original `styles.css` file.
  - Each file will be accessible by `<your-site.com>/css/<file>.css`
- **images**: Put your images here. ([View example →](https://github.com/thedevs-network/kutt-customizations/tree/main/themes/crimson/images))
  - Name them just like the files inside the [`/static/images/`](./static/images) folder to replace Kutt's original images.
  - Each image will be accessible by `<your-site.com>/images/<image>.<image-format>`
- **views**: Custom HTML templates to render. ([View example →](https://github.com/thedevs-network/kutt-customizations/tree/main/themes/crimson/views))
  - It should follow the same file naming and folder structure as [`/server/views`](./server/views)
  - Although we try to keep the original file names unchanged, be aware that new changes on Kutt might break your custom views.
 
#### Example theme: Crimson

This is an example and official theme. Crimson includes custom styles, images, and views.

[Get Crimson theme →](https://github.com/thedevs-network/kutt-customizations/tree/main/themes/crimson)

[View list of themes and customizations →](https://github.com/thedevs-network/kutt-customizations)


| Homepage | Admin page | Login/signup |
| -------- | ---------- | ------------ |
| ![crimson-homepage](https://github.com/user-attachments/assets/b74fab78-5e80-4f57-8425-f0cc73e9c68d) | ![crimson-admin](https://github.com/user-attachments/assets/a75d2430-8074-4ce4-93ec-d8bdfd75d917) | ![crimson-login-signup ](https://github.com/user-attachments/assets/b915eb77-3d66-4407-8e5d-b556f80ff453)

#### Usage with Docker:

If you're building the image locally, then the `/custom` folder should already be included in your app.

If you're pulling the official image, make sure `/kutt/custom` volume is mounted or you have access to it. [View Docker compose example →](https://github.com/thedevs-network/kutt/blob/main/docker-compose.yml#L7)

Then, move your files to that volume. You can do it with this Docker command:

```sh
docker cp <path-to-custom-folder> <kutt-container-name>:/kutt
```

For example:

```sh
docker cp custom kutt-server-1:/kutt
```

Make sure to restart the kutt server container after copying files or making changes.

## Browser extensions

Download Kutt's extension for web browsers via below links.

- [Chrome](https://chrome.google.com/webstore/detail/kutt/pklakpjfiegjacoppcodencchehlfnpd)
- [Firefox](https://addons.mozilla.org/en-US/firefox/addon/kutt/)

## Videos

**Official videos**

- [Next.js to htmx – A Real World Example](https://www.youtube.com/watch?v=8RL4NvYZDT4)

## Integrations

- **ShareX** – You can use Kutt as your default URL shortener in [ShareX](https://getsharex.com/). If you host your custom instance of Kutt, refer to [ShareX wiki](https://github.com/thedevs-network/kutt/wiki/ShareX) on how to setup.
- **Alfred workflow** – Download Kutt's official workflow for [Alfred](https://www.alfredapp.com/) app from [alfred-kutt](https://github.com/thedevs-network/alfred-kutt) repository.
- **iOS shortcut** – [Kutt shortcut](https://www.icloud.com/shortcuts/a829856aea2c420e97c53437e68b752b) for your apple device which works from the iOS sharing context menu or on standalone mode. A courtesy of [@caneeeeee](https://github.com/caneeeeee).

**Third-party packages**


| Language        | Link                                                                              | Description                                          |
| --------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------- |
| C# (.NET)       | [KuttSharp](https://github.com/0xaryan/KuttSharp)                                 | .NET package for Kutt.to url shortener               |
| C# (.NET)       | [Kutt.NET](https://github.com/AlphaNecron/Kutt.NET)                               | C# API Wrapper for Kutt                              |
| Python          | [kutt-cli](https://github.com/RealAmirali/kutt-cli)                               | Command-line client for Kutt written in Python       |
| Ruby            | [kutt.rb](https://github.com/RealAmirali/kutt.rb)                                 | Kutt library written in Ruby                         |
| Rust            | [urlshortener](https://github.com/vityafx/urlshortener-rs)                        | URL shortener library written in Rust                |
| Rust            | [kutt-rs](https://github.com/robatipoor/kutt-rs)                                  | Command line tool written in Rust                    |
| Node.js         | [node-kutt](https://github.com/ardalanamini/node-kutt)                            | Node.js client for Kutt.to url shortener             |
| JavaScript      | [kutt-vscode](https://github.com/mehrad77/kutt-vscode)                            | Visual Studio Code extension for Kutt                |
| Java            | [kutt-desktop](https://github.com/cipher812/kutt-desktop)                         | A Cross platform Java desktop application for Kutt   |
| Go              | [kutt-go](https://github.com/raahii/kutt-go)                                      | Go client for Kutt.to url shortener                  |
| BASH            | [GitHub Gist](https://gist.github.com/hashworks/6d6e4eae8984a5018f7692a796d570b4) | Simple BASH function to access the API               |
| BASH            | [url-shortener](https://git.tim-peters.org/Tim/url-shortener)                     | Simple BASH script with GUI                          |
| Kubernetes/Helm | [ArtifactHub](https://artifacthub.io/packages/helm/christianhuth/kutt)            | A Helm Chart to install Kutt on a Kubernetes cluster |

## Contributing

Pull requests are welcome. Open a discussion for feedback, requesting features, or discussing ideas.

Special thanks to [Thomas](https://github.com/trgwii) and [Muthu](https://github.com/MKRhere). Logo design by [Muthu](https://github.com/MKRhere).


## CSV import and recent clicks

Use **Import links from CSV** on the signed-in homepage. Preview a Short.io
export or a CSV with an `Original URL` (or `Destination URL`) column and either
`Short URL` or `Link slug`. Full short URLs select the matching domain, which
must be assigned to your account. Slug-only rows use the default domain unless
a `Domain` column is supplied. Optional titles and tags go into the link
description. Existing slugs are skipped, including conflicts. Destinations keep
their query strings, including UTMs. The import accepts up to 250 links or 64
KiB per file and does not transfer historical click counts.

A link's stats page shows its owner up to 100 recent successful redirects.
That view displays the last 30 days. The stream includes suspected bots while
the existing aggregate counters keep their existing behavior. The stats page
ranks referring sites, social platforms, UTM sources, UTM mediums, and UTM
campaigns for that link from the last 30 days of non-bot click records. Select
a value to drill down. **Dashboard** in the navigation shows recent click
volume, likely human and suspected bot counts, top links, and attribution for
all owned links or a selected custom domain. Open **Click stream** for all owned
links, including suspected bots. UTM dimensions reflect the destination URL
at the time of the redirect; they are distinct from the incoming referrer.
Referrer query
strings and fragments are discarded. Aggregate history predating this feature
stays in the charts.

The Dashboard and individual link reports show the top states or regions and
cities when available. Click stream and its CSV export include those fields.
The interactive map shows the top 200 mappable cities or regions for the report.
A marker uses a city or region reference point from GeoNames or Natural Earth.
Clicks that have country data alone remain in the country breakdown. Kutt
derives location without enabling IP storage.
For an origin that only accepts traffic from a trusted Cloudflare path, enable
Cloudflare's **Add visitor location headers** managed transform and set
`CLICK_LOG_TRUST_CLOUDFLARE_LOCATION=true` to prefer its location fields.
If local traffic can reach the origin directly, set
`CLICK_LOG_CLOUDFLARE_PROXY_IP` to the trusted upstream address that the ingress
appends to the forwarded chain. Kutt checks the upstream and visitor IP before
using Cloudflare's headers.

Dashboard and Click stream open on the last 30 days. Choose a calendar
range, enter a day count or custom dates, or select All available in either
view. Dates use UTC. Set `CLICK_LOG_RETENTION_DAYS` to a positive integer to
expire individual click records after that many days. The default of `0`
keeps all future click records. Aggregate visit counts are kept separately.

Set `CLICK_LOG_ENABLED=false` to stop collecting new click details. IP storage
is off by default. If you enable `CLICK_LOG_STORE_IP=true`, configure
`TRUST_PROXY` for your network and ensure the app is reachable only through a
trusted proxy before relying on recorded client addresses.

Run the normal `npm run migrate` before starting the updated app. Build the local
map assets with `npm run build:geography` when running outside Docker. The map
uses self-hosted MapLibre with the [OpenFreeMap Positron basemap](https://openfreemap.org/quick_start/).
Only basemap requests go to OpenFreeMap, and the city click overlay stays on Kutt.
Natural Earth country outlines remain available if the basemap is unavailable. City coordinates
are provided by GeoNames via `cities.json` (CC BY 4.0). Region reference points
are derived from Natural Earth Admin 1 v5.1.2 (public domain). To run the
CSV and click-stream integration test, use `node --test test/short-links.test.js`.

## Organizing links and comparing traffic

- Use **Link organization** to create one folder per app or project. Assign a link
  to one folder and add tags as removable pills from its create or edit form.
  Enter or comma commits a tag, and the saved-tag picker adds a tag you used
  before. **Link organization → Tags** shows usage counts and lets you create,
  rename, or remove saved tags across your links. Tags stay available when
  unused and can filter Links, Dashboard, and Click stream. Removing a
  folder leaves its links unfiled.
- Saved UTM presets fill the selected parameters into the destination URL.
  Unrelated query parameters and UTM fields left blank in the preset are retained.
- **Export links** respects the active search, folder, and tag. The CSV includes
  the destination, short URL, description, folder, tags, and conversion setting.
  If importing that CSV into a different account, create the named folders first.
- **Export clicks** uses the Click stream filters, including dates, link, domain,
  folder, tag, visitor type, and attribution. The export does not include IP
  addresses. Dashboard compares logged redirects with the immediately
  preceding equal-length UTC date range. All available history has no prior range.
- Click Stream distinguishes recognized previews or prefetches, suspected bots,
  browser-like clients, and unclassified requests. Browser-like is based on
  request metadata. Older click rows use their saved bot flag and browser family.

## Conversion tracking

Enable conversion tracking on individual short links. Eligible browser-like
redirects to HTTP or HTTPS destinations gain a `kutt_click` query parameter.
Retain the value in the destination application's session. On a completed action,
report a conversion from your application server using the owning Kutt account's
API key. Keep the key on the server.

```sh
curl -X POST https://your-kutt-host.example/api/v2/conversions \
  -H "X-API-Key: ${KUTT_API_KEY}" \
  -H 'Content-Type: application/json' \
  --data '{"click_id":"9dd85074-afd9-40e5-94c5-b2341a391cff","event":"sign_up","event_id":"signup-125"}'
```

Use the recorded click ID and a stable event ID unique per link. An identical
retry returns the original result. Reusing its event ID for a different click
or event returns a conflict. Reports use the time the event was received.

## Custom domain setup

Open **Admin → Domains** to add a host or select an existing host for its
redirect and DNS settings. Existing domains inherit the homepage redirect
for missing links until you save a separate setting.

Manual DNS setup uses the configured `SERVER_CNAME_ADDRESS` or
`SERVER_IP_ADDRESS`. Configure the hostname and HTTPS certificate at your
ingress separately. A proxied or flattened record may resolve even when a
CNAME query does not expose the upstream target.

Optional [Domain Connect](https://developers.cloudflare.com/dns/reference/domain-connect/)
uses the provider's approval page to apply a CNAME for a short-link subdomain.
Use the [example CNAME template](docs/domain-connect/example.com.cname.json)
for provider onboarding. Replace the example provider ID, provider name, and
public-key domain with values you control before submitting it.
Alternatively, set `DOMAIN_CONNECT_PROVIDER_ID`, `DOMAIN_CONNECT_PROVIDER_NAME`,
`DOMAIN_CONNECT_PUBLIC_KEY_DOMAIN`, and optionally `DOMAIN_CONNECT_SERVICE_ID`
in your environment or local `.env`. Run
`npm run --silent domain-connect:template > /tmp/domain-connect-template.json`
to generate your provider-specific JSON outside the repository. It creates a single CNAME on the chosen subdomain.
Kutt supplies the target from `SERVER_CNAME_ADDRESS` as a signed parameter.
The example uses service ID `cname`. Publish the RSA public key under the
`syncPubKeyDomain` chosen for your template. Configure `DOMAIN_CONNECT_SYNC_URL` with the
approved provider's synchronous UI base URL, `DOMAIN_CONNECT_PROVIDER_ID` and
`DOMAIN_CONNECT_SERVICE_ID` with the template IDs, `DOMAIN_CONNECT_KEY` with
the public key's DNS label, and `DOMAIN_CONNECT_PRIVATE_KEY_FILE` with the
private PEM file path. The button appears only with a complete configuration.
Use the DNS check after authorization. Returning from a provider is not used
as proof of DNS ownership or HTTPS readiness.

## Better Auth sign-in

An upgrade preserves existing users, password hashes, roles, link ownership, and
API keys. Sign in again once after upgrading because browser sessions from the
previous authentication system expire at cutover.

Password sign-in requires a time-based code from an authenticator app.
Set it up under **Settings → Two-factor authentication**, or follow the setup
prompt the next time you sign in with your password. Save the single-use
recovery codes after verification. Passkeys and provider sign-in use their own
verification flows.

Add or remove passkeys from **Settings → Passkeys**. Passkeys use the canonical
sign-in hostname on HTTPS. HTTP on localhost works for development. Keep the
sign-in hostname stable to keep enrolled passkeys usable.

To enable a provider, register the callback URL with that provider and configure
its client ID and secret on the Kutt server:

| Provider | Callback on the canonical sign-in origin |
| --- | --- |
| Google | `/api/session/callback/google` |
| Configured OIDC issuer | `/api/session/callback/oidc` |

For generic OIDC, set `OIDC_ENABLED=true`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, and
`OIDC_CLIENT_SECRET`. Google uses `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
Only existing verified Kutt accounts can link a provider identity, using a
matching email address marked verified by the provider. Create and verify any
new Kutt account before signing in with its external provider.

Use `X-API-Key` for automated requests. JSON password login returns
`twoFactorRequired` and `setupRequired`. After enrolling an authenticator in
the browser, preserve the challenge cookie from password login and POST the
authenticator code as `{"code":"123456"}` to
`/api/session/two-factor/verify-totp`. Successful verification returns a session
token for `Authorization: Bearer <token>` or the existing `token` cookie format.
