# Kutt MCP server

The MCP container serves Streamable HTTP at `/mcp` and a liveness probe at
`/healthz`. It talks to an existing deployment of this Kutt fork through the
Kutt API.

## Run the container

Create a private environment file outside the repository. Copy a Kutt API
key from **Settings → API access** and generate a separate MCP bearer token
with `openssl rand -hex 32`.

```dotenv
KUTT_BASE_URL=https://links.example.com
KUTT_API_KEY=replace-with-the-kutt-api-key
KUTT_MCP_TOKEN=replace-with-the-generated-token
```

Build and start from the repository root.

```sh
docker build -t kutt-mcp ./mcp
docker run --rm --env-file /absolute/path/to/kutt-mcp.env \
  -p 127.0.0.1:3001:3001 kutt-mcp
```

Point your MCP client's **Streamable HTTP** connection at
`http://127.0.0.1:3001/mcp`. Configure its custom HTTP header as
`Authorization: Bearer <KUTT_MCP_TOKEN>`. For network access, put the service
behind your HTTPS ingress and use that URL in the client. Keep both
credentials in secrets. The client needs only the MCP token. All clients that
share the token use the same Kutt account, so use a dedicated Kutt account if
you want to limit what they can see or change. This setup supports MCP clients
that can send a static Authorization header over HTTP.

The upstream Kutt origin uses HTTPS by default. For an internal HTTP upstream
on a trusted private network, set `KUTT_ALLOW_INSECURE_HTTP=true`.
Use the matching Kutt app revision so the folder API and invalid-key handling
are available.

## Tools

| Tool | What it does |
| --- | --- |
| `kutt_list_links` | List or search links with optional tag and folder-ID filters. Supports pages of up to 50 links. |
| `kutt_create_link` | Create a short link with an optional slug, custom domain, description, expiration, folder ID, and tags. |
| `kutt_list_folders` | List folder names and IDs. |
| `kutt_save_folder` | Create a folder. Supply an existing ID to rename it. |
| `kutt_delete_folder` | Delete a folder and leave its links unfiled. |
| `kutt_list_tags` | List saved and assigned tags. |
| `kutt_save_tag` | Create a reusable tag. Supply its old name to rename it across its link assignments. |
| `kutt_delete_tag` | Delete a tag and remove it from its assigned links. |
| `kutt_link_stats` | Get aggregate visit counts, time buckets, and attribution for a link ID. |
| `kutt_preview_csv` | Validate CSV text and identify duplicates and invalid rows before importing in Kutt. |

Stats omit individual click records and visitor IPs. Manage domains, delete
links, and complete bulk imports in the Kutt UI.

For development, run `npm ci --prefix mcp` and `npm test --prefix mcp`. The
integration test exercises the HTTP service with the official MCP client SDK.
