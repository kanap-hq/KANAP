# Kad Settings

This page controls the [Kad chat assistant](ai-assistant.md): which AI model it talks to, whether chat and the MCP API are switched on, how long conversations are kept, and which keys and connections let external MCP clients reach your data. Each field saves as soon as you change it (see [Saving](#saving)). It is a chat-focused screen. The models themselves (providers, keys, prices) are defined once on the [AI models](ai-models.md) page, and each [AI agent](agents-workspace.md) picks its own model on its Settings tab, so nothing you change here alters how the agents run.

## Where to find it

- Module: **Administration**
- Path: **Administration → Artificial intelligence → Kad**
- Route: `/admin/ai`
- Permission: `ai_settings:admin`
- Feature flag: requires the AI settings surface to be enabled. When it is off, the page shows a notice ("AI settings are disabled for this instance") and no controls are available.

---

## Model

### Model used by Kad

A single selector decides which model answers chat questions:

- **Default model (*name*)**: the organization default from the [AI models](ai-models.md) page, named so you can see what you are getting. This is the first option and the usual answer: leave it here and Kad follows the default wherever you move it.
- **Kadratis included model**: shown in place of the above when no default is set, on the hosted service. Kad then runs on the model included in your subscription, within its monthly message allowance. An administrator first confirms the provider and where it processes data: see [Confirming the Kadratis included model](#confirming-the-kanap-included-model).
- **No model configured**: shown when there is no default *and* no included model, which is the on-premise case. Note that this option keeps saying *No model configured* until some model is starred as the organization default, even if you have already registered several. It describes the fallback, not your registry.
- **Any active model by name**: pin Kad to one specific model, independent of the default. Archived models are not offered.

On the hosted service, a line under the selector says *Kad does not use the Kadratis included model.* when the option shown runs Kad on a model of your own: the default model, or a model chosen by name. It follows the selector. On the [AI models](ai-models.md) page, the included model then reads **Not used** when no agent runs on it either.

So there are two ways to get chat working: star a default on the [AI models](ai-models.md) page and leave this selector on the first option, or pick a model here by name. Pinning one here works whether or not a default exists.

The help icon next to the label names the **AI models** page, which is where every option in the list comes from. There is no provider, endpoint, or API key to fill in here any more, and no separate multimodal switch: whether the model can read images is a property of the model, set once in its editor.

### Confirming the Kadratis included model { #confirming-the-kanap-included-model }

On the hosted service, an administrator confirms which provider receives your data before Kad or an agent uses the included model. Until then, they wait.

When Kad, or an agent without a model of its own, would run on the included model, a status line appears in the **Model** section. It names the provider and the place where it processes data, for example *Kadratis included model: Anthropic (processing location: United States)*. **Needs confirmation** or **Confirmed** sits beside it. Under the line you see who confirmed and when. If Kad and all your agents use models you added, the line is not shown and there is nothing to confirm.

A confirmation covers what these features send to the provider: the questions people ask Kad, the questions agents work on, and the Kadratis data they read to answer.

- **Confirm** records your confirmation. It does not switch Kad on.
- **Enable chat** asks for the confirmation when it is still missing. Switch it on: a window shows the provider and the processing location before anything is saved. **Confirm and turn on** records the confirmation and turns chat on. If you close the window, nothing is saved and chat stays off. The window also links to the [AI models](ai-models.md) page, in case you prefer to use your own model.
- While the confirmation is missing, Kad's page shows a box in place of the message field. Ticking it, as an administrator of the Kad settings, records the confirmation and turns Kad on. See [Kad](ai-assistant.md#included-model-acceptance).
- **Withdraw** removes the confirmation, after a second confirmation. AI features that use the included model stop until an administrator confirms again. Kad stays switched on and shows a notice to its users.
- You are asked again when the provider, its connection address, the name shown or the processing location changes. A new model from the same provider does not ask again. If the provider changes while your window is open, the window shows the new one and asks you to review it.
- Kad and agents that run on a model you added need no confirmation. External assistants connected over MCP do not depend on it either, because MCP sends nothing to the included model.

On an on-premise installation there is no included model, so this section does not apply.

### Built-in usage

When Kad is running on the Kadratis included model (no explicit choice, no organization default), a **Built-in usage** block appears in the **Model** section, with:

- How many **messages used this month** against the limit, with a progress bar that turns amber past three-quarters and red near the top
- The date the allowance **resets**
- In the help icon next to **Built-in usage**, a reminder that using your own API keys removes the cap

Chat and the agents of this workspace share the allowance. One message is one chat question or one ticket reviewed by an agent. Requests from external assistants over MCP do not count. A busy agent fleet consumes it faster, so if you are watching this bar, watch the [Usage & costs](ai-usage.md) page too.

### Provider status

Under the selector, **Provider ready** or **Provider incomplete** says whether the model Kad resolves to is actually usable. While the only thing missing is the confirmation of the included model, this line is hidden and the status line above stands in for it.

When something is missing, a list under it gives the causes: an incomplete model, or no model at all. The fix is normally on the [AI models](ai-models.md) page rather than here.

---

## Features

The **Features** section toggles the optional AI surfaces:

- **Enable chat**: turns the in-app chat workspace on or off for end users. It cannot be switched on while the **Model** section says **Provider incomplete**: the change is refused, the refusal shows under the switch, and you fix the causes on the [AI models](ai-models.md) page first. A missing confirmation of the included model is the exception: switching chat on opens the confirmation window instead. While the provider is incomplete, only two changes are refused: switching chat on, and choosing a model that is not usable. Every other field still saves.
- **Enable MCP**: turns the MCP API on or off for external clients. It does not wait for the confirmation of the included model. MCP requests do not count against the included monthly allowance.
- **Web search**: lets the Kad chat assistant search the web. It needs a web search key on the installation; without one, the switch is greyed out and its info icon says that web search is not available on this installation. Switching it on saves at once, with no test of the key. This toggle applies to the **chat assistant** and to **Complete with Kad** on a [technology](technologies.md). AI agents have their own, independent web-search setting on each agent's [Settings tab](agents-workspace.md), which relies on the same instance-level configuration.

---

## Conversation retention

- **Duration (days)**: chat conversations and their messages older than this value become eligible for automatic cleanup. Leave it empty to keep them indefinitely.

## Saving { #saving }

There is no save button on this page. A switch or a choice saves as soon as you change it. A number saves a moment after you stop typing, or when you leave the field. The header of the page says when a change is being saved and when it is saved.

When Kadratis refuses a change, the field shows the stored value again and the reason under it. Fix the cause and change the field again.

---

## Web search key and limits { #web-search-key-and-limits }

On an on-premise installation, an Administrator whose access is not limited to part of the data also sees two blocks marked *installation*. They apply to the whole installation, every organization included. On the hosted service, the platform administrator sets them for all organizations on the AI page of the platform.

### Web search key

The **Web search key** card, in the **Features** section, holds the Brave Search API key that web search uses. You find it in the Brave Search API dashboard, on the **API Keys** page.

- **Test** runs one search with the key you typed, or with the saved key when the field is empty, and shows the result.
- **Save** stores the key. Once a key is saved, the **Web search** switch can be turned on.
- To remove a saved key, click **Replace**, leave the field empty and click **Save**.
- When the key comes from `BRAVE_SEARCH_API_KEY` in the configuration file, the field is locked and only **Test** remains. To set the key here, remove that line from the file and restart Kadratis.
- Without `SETTINGS_ENCRYPTION_SECRET` (see [AI features](on-premise/configuration.md#optional-ai-features)), Kadratis cannot store a key and the card says so.

### Answers and ticket images

The **Answers and ticket images** section sets three values:

| Field | Range | Default |
|---|---|---|
| **Maximum length of a Kad answer (tokens)** | 1,024 to 128,000 | 16,384 |
| **Images analysed per ticket** | 1 to 10 | 5 |
| **Maximum size of a ticket image (MB)** | 1 to 50 | 20 |

An answer that reaches the maximum length stops there, and Kad says so after what it wrote. The model's reasoning counts in that length, so a low value can leave no room for the answer itself.

An empty field uses the default, shown in grey. A value outside its range is not saved: the range shows under the field. A value set in the configuration file (`AI_CHAT_MAX_TOKENS`, `AI_AGENT_VISION_MAX_IMAGES`, `AI_AGENT_VISION_MAX_IMAGE_BYTES`) is shown locked, with *Set in the configuration file* under it.

### What web search sends to Brave

Each web search calls `https://api.search.brave.com/res/v1/web/search` with the key and the words of the search, and nothing else from Kadratis. Before the words leave:

- they are cut to 256 characters;
- internal identifiers are removed: record identifiers, business references such as `PRJ-3`, `REQ-1`, `DOC-12` or `T-4`, e-mail addresses, and host or asset names such as `srv-paris-01`;
- a search left with no words once they are removed is not sent.

A search stops after 5 seconds. The key is never written to a log.

---

## MCP keys and connections

External assistants and IDEs reach Kadratis through the Model Context Protocol (MCP), with the same data Kad sees. They connect in one of two ways:

- **Connection** (OAuth): Claude, Claude Desktop, Claude Code, ChatGPT and Grok sign in to Kadratis with the user's own account. Nobody creates or copies a key. See [Connecting an MCP client](#connecting-an-mcp-client).
- **API key**: a long-lived key for Cursor, scripts and any other MCP client that can send a header.

### Connection or API key { #connection-or-api-key }

| | Connection (OAuth) | API key |
|---|---|---|
| For | Each person who uses an AI assistant with their own Kadratis account | A script, a shared tool, or a client that cannot sign in |
| Clients | Claude (claude.ai), Claude Desktop, Claude Code, ChatGPT, Grok | Claude Code, Cursor, scripts, any MCP client that can send an `Authorization` or `X-API-Key` header |
| Setup | Paste the server address in the client, sign in to Kadratis, click **Allow** | Someone who can open this page creates a key; the secret is pasted into the client |
| Reads with | The access of the person who signed in | The access of the person who created the key |
| Lifetime | Renewed silently for 90 days, or less when **Key max lifetime (days)** is shorter. Then the user connects again | Until revoked, or until **Key max lifetime (days)** |
| Network | HTTPS. Claude, Claude Desktop, ChatGPT and Grok: Kadratis reachable from the internet. Every client: Kadratis reaches the client's host over HTTPS (`claude.ai`, `chatgpt.com` or `grok.com`) | The client reaches Kadratis. Works inside a private network, over plain HTTP too |
| Limits | Clients that publish a client metadata document only: Claude, ChatGPT and Grok | Not accepted by custom connectors in Claude and Claude Desktop. A secret to store safely, rotate and revoke |

On the hosted service, Kadratis is already reachable from the internet over HTTPS: connections work with nothing to set up. On an on-premise installation, see [Connecting AI assistants over MCP](on-premise/configuration.md#connecting-ai-assistants-over-mcp) for what to open.

Both ways share the rest:

- **Enable MCP** must be on (see **Features** above).
- The same read-only [tools](#available-tools), within the access rights of the person behind the key or the connection.
- A limit of 60 MCP requests a minute for each key and each connection. Past it, requests are refused with a `Retry-After` header that gives the number of seconds to wait.
- The same [MCP journal](#mcp-journal).

The **MCP keys and connections** section shows a **Create key** button (while MCP is on, for people with MCP access, see below), the **Server address** that clients connect to (with a copy button), the **Key max lifetime (days)** cap, and a table with **Label**, **Type**, **Person**, **Created**, **Expires**, **Last used** and **Status** (**Active** or **Revoked**).

The **Type** column says **API key** or **Connection**. A connection row shows the name of the application and the host it returns to, for example *Claude · claude.ai*. An API key shows its prefix next to its label, for example *Laptop · abcd1234*. **Person** names who created the key or approved the connection.

### Creating a key

Keys are created on this page by people who can open it and also have MCP access (`ai_mcp:reader`, or Administrator): **Create key** appears for them only, and only while **Enable MCP** is on. When MCP is off, a line in the section says that no key can be created; existing keys stay listed and can still be revoked. A key reads with the access of the person who created it: a key created by an administrator reads everything an administrator sees. Treat it like that person's password, and prefer a connection when each user can sign in. A person with MCP access also creates their own keys in **My account** → [Connected apps](connected-apps.md#api-keys).

1. Click **Create key**.
2. Enter a descriptive **Label** (for example, "Cursor on my laptop"). **Create** stays disabled until a label is entered.
3. Click **Create**. Kadratis generates a one-time secret that starts with `kanap_mcp_`. A refusal shows in the dialog.
4. Copy the secret immediately. It is shown once and cannot be retrieved later.
5. Copy the **Claude Code command** shown under the key if you use Claude Code with a key. It already contains the server address and the key.
6. Click **Done**. Closing the dialog, with **Done** or Escape, drops the secret from the screen: the next **Create key** starts a new key.

The **Key max lifetime (days)** field caps how long any newly issued key can live, regardless of what the request asks for. It also caps how long a connection lasts. Leave it empty for no expiration limit. It saves by itself, like the other fields of the page.

### Revoking a key or a connection

Click the **Revoke** button (a crossed-out key, or a broken link for a connection) at the end of an active row, then confirm. The dialog names the key or the application. A revoked key stops working at once. A revoked connection cuts the application off at once, and the user has to connect it again. Revoked rows stay in the table for audit purposes. Revoking a row that is already revoked changes nothing: it keeps its first revocation date.

Users can also revoke their own keys and disconnect their own applications on their [Connected apps](connected-apps.md) tab.

### Who can connect

- **Enable MCP** must be on (see **Features** above).
- The user needs the **AI MCP User** role, or any role that gives read access to MCP.
- Access is read only. A client sees exactly what the user sees in Kadratis, and nothing more. For a key, that user is the person who created it.

### Connecting an MCP client { #connecting-an-mcp-client }

Every client needs the **Server address**: your Kadratis address followed by `/api/ai/mcp`, for example `https://acme.kadratis.com/api/ai/mcp`. The **MCP keys and connections** section on this page shows it, with a copy button. Users who cannot open this page take the address of Kadratis in their browser and add `/api/ai/mcp`.

Each key or connected application accepts up to 60 requests a minute. Past that, the server refuses the request and the client can retry a minute later.

#### Claude and Claude Desktop { #connecting-claude }

1. Add Kadratis as a custom connector: in Claude, open **Settings > Connectors** and click **Add custom connector**.
2. Paste the server address. If Claude asks how to sign in, choose **Sign in now** and **Use Claude's published identity**. **Register automatically** does not work with Kadratis, and no client ID or secret is needed.
3. Confirm. Claude opens the Kadratis sign-in page. Sign in with your password or with single sign-on.
4. Kadratis shows *Claude wants to read your Kadratis data*. The screen lists what Claude can do (read what you can see, within your own access rights), the host it returns to, and the account and workspace you are signed in with. If the account is not yours, click **Not you?** to sign in with another one.
5. Click **Allow**. Claude is connected. **Refuse** closes the request and nothing is connected.

Claude Desktop uses the same connectors as claude.ai: add the connector in either one.

On a self-hosted installation, an administrator can share a link that opens the **Add custom connector** dialog with the name and address already filled in. Replace the end with your own server address, URL-encoded (`:` becomes `%3A`, `/` becomes `%2F`):

```text
https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Kadratis&connectorUrl=https%3A%2F%2Fkadratis.example.com%2Fapi%2Fai%2Fmcp
```

Claude calls Kadratis from Anthropic's servers, so the server address must be reachable from the internet over HTTPS.

#### Claude Team and Enterprise

An organization Owner adds the custom connector once, with the server address, for the whole Claude organization. Each member then clicks **Connect** on the connector and signs in with their own Kadratis account. Every member sees only their own Kadratis data.

#### Claude Code

Add the server without a key:

```bash
claude mcp add --transport http kadratis https://acme.kadratis.com/api/ai/mcp
```

Then run `claude mcp login kanap`, or just use the server: Claude Code opens your browser on the Kadratis sign-in page, then on the same screen as above. The browser returns to your own computer, so Kadratis does not need to be reachable from the internet: your computer reaches Kadratis over HTTPS, and Kadratis reaches `claude.ai` over HTTPS.

#### ChatGPT and Grok { #connecting-chatgpt-grok }

ChatGPT and Grok connect the same way as Claude.

1. Add Kadratis as a custom MCP server with the server address:
    - **ChatGPT**: add a custom MCP server or custom app. The menu depends on your plan and workspace, and a workspace administrator may have to allow it first. See [Developer mode and MCP apps in ChatGPT](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt).
    - **Grok**: open `grok.com/connectors`, click **New Connector**, then **Custom**. On Grok Business and Enterprise, a team administrator adds the connector first in the xAI console. See [Grok connectors](https://docs.x.ai/grok/connectors).
2. Sign in to Kadratis with your password or with single sign-on.
3. Kadratis shows the same screen as for Claude, with the name of the application and the host it returns to (`chatgpt.com`, `grok.com` or `console.x.ai`).
4. Click **Allow**.

ChatGPT and Grok call Kadratis from their own servers, so the server address must be reachable from the internet over HTTPS. Kadratis also reads each application's public description from `chatgpt.com` or `grok.com` over HTTPS.

#### Remember this application

The **Remember this application** box is ticked by default. When it stays ticked, the next connection of the same application by the same user is quicker:

- Claude Code, which returns to your own computer, is approved without any screen.
- Claude, Claude Desktop, ChatGPT and Grok show a short screen with a single **Continue** button.

Untick the box to see the full screen every time. Disconnecting the application forgets the choice.

A connection stays signed in by itself for up to 90 days, or less when **Key max lifetime (days)** is shorter. After that, the user connects again.

#### Cursor, scripts and other clients

These clients use an API key (see [Creating a key](#creating-a-key)). The key goes in the header `Authorization: Bearer kanap_mcp_...` of every request. Clients that cannot set this header can use `X-API-Key: kanap_mcp_...` instead. The key must be active and not expired.

In Cursor, add a remote (HTTP) server in `mcp.json`:

```json
{
  "mcpServers": {
    "kanap": {
      "url": "https://acme.kadratis.com/api/ai/mcp",
      "headers": { "Authorization": "Bearer kanap_mcp_..." }
    }
  }
}
```

Claude Code also accepts a key, for example on a machine with no browser, or when Kadratis cannot reach `claude.ai`:

```bash
claude mcp add --transport http kadratis https://acme.kadratis.com/api/ai/mcp --header "Authorization: Bearer kanap_mcp_..."
```

### Available tools

The MCP server is read only. A client can search and read your data but cannot change anything. A key or a connection gets the nineteen tools below, and twenty when web search is switched on for your organization. A person sees only the tools their role lets them read with.

| Tool | What it does |
|---|---|
| `search_all` | Searches every kind of record by keyword |
| `describe_entity_filters` | Lists the filters available for a kind of record |
| `query_entities` | Lists records that match filters |
| `aggregate_entities` | Counts or totals records, grouped by a field |
| `get_filter_values` | Lists the possible values of a filter |
| `get_application_classification_catalog` | Reads the application classification levels: criticality, maximum tolerable downtime, recovery waves |
| `get_entity_detail` | Reads one record in full |
| `get_entity_context` | Reads the records linked to one record |
| `get_entity_comments` | Reads the comments of one project or task |
| `get_record_history` | Reads the history of one record, as its History tab shows it |
| `get_roadmap` | Reads the portfolio roadmap: forecast finishes and planned workload |
| `search_knowledge` | Searches the knowledge base |
| `get_document` | Reads one knowledge document, with its unpublished changes for a person who can edit it |
| `list_help_topics` | Lists the pages and sections of the user manual |
| `read_help_section` | Reads one page or section of the user manual, with its link |
| `find_setting` | Finds the settings pages most likely to hold a setting, with their menu path, the words of the question each one does not mention, whether the person can open and change it, and the right they need |
| `search_cve_names` | Finds the products published on CVE.org by name or publisher, with the matching entries of the technology catalog and the technologies that already follow them |
| `get_software_inventory` | Reads the software inventory: what was found on the servers, what waits for a decision and what applying it would write. For people who administer the infrastructure |
| `get_vulnerability_updates` | Lists the updates to make against the vulnerabilities, the first to make first: the version to move to, what it closes, what stays to confirm or open, the servers and the applications. Available when vulnerabilities are followed |
| `web_search` | Searches the web, when web search is switched on for your organization |

When a client connects, the server tells it which workspace it reads, that it only reads, that it reads with the rights of the person behind the key or the connection, how to search (cost centers, calendars, dimensions and contributors included), where to read the exchange rates, and which data it does not read (the audit log and AI agents). It reads roles and data access settings only for a person who administers users with access to all data. It also tells the client to look up where a setting is set with `find_setting`, and to answer questions on how to use Kadratis from the user manual.

A call the server refuses comes back with its cause, so that the assistant can explain it: an unknown tool, a tool that would change data, a tool the key does not allow, or data the person cannot read.

## MCP journal { #mcp-journal }

The **MCP journal**, folded at the bottom of the page, lists every tool call made by MCP clients in your organization, newest first:

- **Date**
- **Person**: the owner of the key or the connection
- **Key or connection**: the key's label, or the application and its domain for a connection (*Claude · claude.ai*). *Deleted key* when the key no longer exists
- **Tool**
- **Result**: **Completed**, **Refused** or **Failed**, with the cause next to a refusal or a failure (for example *The server only reads*, *The key does not allow this tool*, *Revoked key*)
- **Duration**: a dash when it is unknown

Filter the list by **Person**, **Key or connection** and **Result**, each with one or more values ticked, and by **Period** (last 24 hours, last 7 days, last 30 days, or all time). It shows 25 calls a page; use **Previous** and **Next** to move between pages.

Click a line to see the arguments the call sent, shortened. For a refusal or a failure, the line shows its reason; its full cause is shown to the person who made the call and to an Administrator. Secret values show as *Hidden*.

The journal also records calls made with a key or a connection that was revoked or has expired, or whose owner can no longer connect. It never keeps a key or a token.

---

## Tips

- **Leave Kad on the default model unless you have a reason not to.** Pinning chat to a specific model means it stops following the organization default. That is useful when chat and agents genuinely need different models, a nuisance otherwise.
- **Chat volume is cheap to underestimate.** The [Usage & costs](ai-usage.md) page prices each chat message at the rates recorded with it; a busy assistant on an expensive model shows up there long before it shows up on an invoice.
- **A vision model is an agent requirement, not a chat one.** If your triage agents need to read ticket screenshots, that belongs on *their* model: see **Understands images** on the [AI models](ai-models.md) page.
- **Prefer connections for Claude.** Each person signs in with their own account and reads with their own access, so nobody shares a key. Keep keys for clients that need one, rotate them, and use **Key max lifetime (days)** to set a ceiling no request can exceed.
- **Set a retention window.** Keeping conversations forever is convenient until the database grows large or a compliance review asks how long chat content is kept. A value of 90 or 180 days is a common starting point.
- **GLPI lives elsewhere.** The ticketing connection your agents work against is configured under **Administration → Integrations**, not here (see [Integrations](integrations.md)).
