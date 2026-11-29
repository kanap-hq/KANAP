# Connected apps

The **Connected apps** tab lists the applications that can read your Kadratis data on your behalf, such as Claude, Claude Desktop, Claude Code, ChatGPT or Grok. It is where you see these accesses and cut them.

## Where to find it

- Path: click your avatar (top right), then **My account**, then the **Connected apps** tab
- Route: `/settings/connected-apps`
- Shown when MCP is switched on for your workspace and you have MCP access (the **AI MCP User** role, or a role that includes it)

## Connected applications

Each row shows:

- The name of the application and the host it returns to, for example *Claude · claude.ai*
- The date you connected it
- The date and time it last read your data

An application reads only what you can see in Kadratis, within your own access rights. It cannot change anything.

To cut an access, click **Disconnect** and confirm. The application loses access at once. To use it again, connect it again from the application. Disconnecting also forgets the **Remember this application** choice you made when you connected it.

When you have no connected application and no API key, the tab shows one line and a link to the instructions. To connect an application, see [Connecting an MCP client](ai-settings.md#connecting-an-mcp-client).

## API keys

Under the connections, the tab lists your own active MCP API keys, with their label, prefix, creation date, and the date and time of their last use.

To create a key, click **Create key** at the top of the tab, give it a label, then copy the key and the Claude Code command: the key is shown once. The button shows while MCP is switched on for your workspace. The list then shows the key's prefix only.

To stop a key, click **Revoke** and confirm. Every client that uses the key loses access at once, and this cannot be undone. Administrators also see and revoke keys on the [Kad Settings](ai-settings.md#mcp-keys-and-connections) page.
