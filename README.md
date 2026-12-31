# Kindred Paths
A tool for managing a collection of custom Magic the Gathering cards. Created by [Simon Karman](https://simonkarman.nl).

## V2 editor

Use Node.js 22.22.1 or later in the 22.x series and npm from the repository root. The editor reads the local
`collection/` checkout. Set `KP_COLLECTION_PATH` to an absolute path for another checkout.
Use a copy when experimenting with saves. Drafts persist separately from saved cards.

```sh
npm ci
npm run build:packages
npm run setup:cardconjurer
npm run setup:chromium
```

Choose a local session from the repository root. Stop a server with Ctrl+C.

| npm command | Open | Data and AI |
| --- | --- | --- |
| `npm run demo` | [Guided tour](http://127.0.0.1:4210/tour) | Eight sample cards, scripted replies, no external AI requests |
| `npm run demo:live` | [Live tour](http://127.0.0.1:4211/tour) | Separate sample cards and chats, real Anthropic API |
| `npm run dev` | [Your collection](http://127.0.0.1:3000) | Your configured collection and live AI |

Both tours run the editor beside a collapsible guide. Select a chapter to jump ahead.
Each demo has its own Git snapshot for Recent changes. Cards, drafts and conversations
survive restarts under `.workspace/demo` and `.workspace/demo-live` respectively.
The optional example illustrations come from the local collection's GLD test artwork.
To start over, stop that demo and move its directory aside before restarting.

### AI and model selection

The launcher uses `ANTHROPIC_API_KEY` from the process environment first. If absent,
it reads a literal Anthropic key from the ignored root `.envrc` without executing shell
commands. Restart the server after changing the key. If a shell still exports an older
key, refresh or unset that variable before restarting. Keep credentials out of Git.
Live prompts use Anthropic API credits. Requests can include selected cards, chat
history, search results and design notes read by the assistant.

- Click **Select** in the gallery, then pick cards across searches. No conversation
  is created until you click **Start chat**. It opens full screen. Use **Change cards**
  to revise the selection and **Done** to confirm. Only selected cards can be edited.
- Open **Chats** to find previous conversations, filter by Card or Collection, or
  start a **New Chat** without choosing cards. New Chat is also available on the
  gallery. The list and the chat sidebar only show conversations with sent messages.
  Use Review and Apply to draft before Save.
- Each first live message starts a small parallel title request to Haiku using up
  to 600 characters from the prompt. Set `KP_TITLE_MODEL` to change the title model.
  The sample demo and failed title requests use an excerpt. Manual renames win.
- **Editor** has an independent model selector above the single-card prompt. Change
  applies a single small edit such as a rename with Undo. Redesigns and edits
  affecting multiple fields wait for approval. Options always lets you choose.
  Try “Redesign this card” in the sample app. Preview shows a render and the
  exact changes. Apply to draft accepts one suggestion. Save writes both faces.
- Both chats validate proposals and allow one correction attempt. A failed
  suggestion leaves the draft unchanged. Collection chat reviews each card
  separately, including small edits.
- The default is `claude-sonnet-4-6`. Set `KP_AI_MODEL` in the shell to change the
  server default. The live picker lists Haiku, Sonnet and Opus options from the
  account. The scripted tour uses fixed examples and has no model selector.

In both composers, Enter sends and Cmd/Ctrl+Enter or Shift+Enter adds a line.
Use the expand icon for full-screen card chat. Escape returns to the previous view. While a reply
is pending you can type and choose a model for the next turn. Send unlocks when
the current reply finishes.
Kindred can display mana like `{2}{W}`, link to local cards with `[demo0001|Beacon Keeper]`
and link to printed examples with `[scryfall|Serra Angel]`. Both live chats can
send search terms to Scryfall. Expand **Scryfall** beneath a reply to check the
query, retrieved Oracle text and source links. A standalone link can also be
a search shortcut. Only the source panel shows what Kindred actually fetched.

### How cards and chats fit together

- The **collection** contains all saved cards. A **set** groups cards by their set
  tag. Searches filter what you see. They never grant permission to edit extra cards.
- A **draft** is the shared working copy of a card. Its baseline is the version it
  started from, updated on Save. **Recent changes** compares saved files with Git HEAD.
- Starting a chat copies your **selection** into that chat. The chat uses saved cards
  unless you choose **Use current drafts**. It can research the rest of the collection.
- **Workspace** is the local record of drafts, conversations and recently open cards.
  Each browser tab remembers its own view. You can browse in one and edit in another.
  Both share the same drafts.
- A **card conversation** follows the current draft and its baseline. Each request
  includes up to 12 earlier exchanges. Switching editor tabs keeps completed turns.
  Reopen a completed thread from **Chats → Card → Continue in editor** after reloading.
  Old suggestions are read-only. Starting a new conversation keeps the old one.
  Local transcripts live under `.workspace/`, outside the collection Git repository.

**Create** opens a two-step wizard. Choose a layout, then a starting type and
optional name for each face. Human starts as a 2/2 Creature — Human. Equipment
starts as Artifact — Equipment. Create draft opens the editor. Save writes the file.

The home page shows your cards. Use Sets to narrow the results or search directly.
Click an image to open its editor with the index, live preview and fields. While
choosing cards for chat, a click toggles membership instead. Click the logo to return
to the gallery. Use the panel icon at the left of the editor to slide it away.
The right rail reopens the editor or jumps to a specific card. Its thumbnails
show saved images, with dots marking unsaved work. New cards use a draft icon.
Middle-click closes a single tab and asks before discarding changes. With multiple
tabs, **Close all** on the tab strip keeps unsaved cards available under **Drafts**.

- Use Cmd/Ctrl+K to search commands such as Clone, Refresh preview or Enlarge preview.
  Cmd/Ctrl+I switches faces. Cmd/Ctrl+J focuses the card chat. The **?** button beside Commands lists shortcuts. Drag a rule by its grip or focus it and press ↑ or ↓.
- Click the card ID to copy it. The link icon copies a URL for the active face of
  a saved card. A local URL requires access to the same server and collection.
- Under **Details → Browse**, search PNG and JPEG files in the collection’s `art/`
  folder. **Adjust framing** zooms, shifts or rotates the fitted image per face.
  Replacing the art clears that face’s adjustments. Reset restores the original fit,
  including legacy focus settings. The source file stays intact. The tags list
  displays `createdAt` and `art/*` as read-only metadata.

### Publishing collection changes

Save writes a local card. **Recent changes** lists changed files, including untracked
files Git sees. Click a changed card name for a field-by-field JSON comparison of
the last commit and the saved file. Escape returns to the list with your checkboxes
and message intact. Check one, several, or **Select all**, enter a message and review
the branch before **Commit and push**. A renamed card links both paths. Unrelated
staged files stay staged. Resolve partial staging or merge conflicts in Git first.
The push includes earlier unpushed commits on the branch. **Push pending** retries
a failed push. Without a configured upstream the action is **Commit locally**.
A clean checkout shows **No changes**. Uncommitted drafts remain outside Git.

### Use the V2 command line

After `npm ci` and `npm run build:packages`, start `npm run demo` in one terminal.
In another terminal at the repository root, try the sample collection.

```sh
export KP_SERVER_URL=http://127.0.0.1:4210
npm run --silent kp -- search 't:creature' --format table
npm run --silent kp -- collector-number next --set HAR --count 2
npm run --silent kp -- get demo0001 > /tmp/beacon.json
npm run --silent kp -- verify --file /tmp/beacon.json
npm run --silent kp -- image demo0002 --face 1 --output /tmp/leviathan.png
```

Without `KP_SERVER_URL` the client connects to the local editor on port 3000.
`--silent` keeps npm output out of JSON and PNG streams. The workspace also
installs the executable at `node_modules/.bin/kp`. Run it with `--help` for flags.
Collector numbers are suggestions based on visible saved cards and aren't reserved.

Writes go straight to the selected server’s collection. They leave Git commits
and open drafts to you. Review saved changes in **Recent changes**.

- To edit, change the nested `card` in the output of `get`, keep its original
  `version`, then use `update demo0001 --file /tmp/beacon.json`. A stale version
  fails. Fetch the latest card and reconcile your edits before trying again.
- `create` accepts one card object from stdin or `--file`. Omit the CID for a new ID.
- `delete <cid> --version <version>` sets the deleted tag. Fetch the card by
  ID and use `update` with that tag removed to restore it.

### Rendering

The initial Card Conjurer checkout takes several GB. Repeat setup after changing the pins.

The server uses pinned Playwright Chromium for saved renders, thumbnails and
static exports. The live preview runs in your browser. Use Chromium for close
visual comparison. Docker is only needed for V1.

Public CI compares a synthetic card in `fixtures/ci` with its reference image.
Reproduce that check with `KP_COLLECTION_PATH="$PWD/fixtures/ci" npm run test:golden`.
Run `npm run test:golden` with the collection and its golden images available for the full check.
Review `collection/goldens/report.html` before updating any reference images.
The test also checks text weight against independent V1 samples.

## V1 features
- **Card Management**: Add, edit, and delete Magic the Gathering cards from your collection.
- **View Rendered Cards**: View rendered Magic the Gathering cards in your collection with details like name, type, mana cost, artwork, and more.
- **Card AI Suggestions**: Get AI-generated text suggestions for things such as card names (via Anthropic).
- **Card AI Artwork**: Get AI-generated suggestions for card artwork (via LeonardoAI).
- **Set and Deck Management**: Create and manage sets and decks using the cards in your collection.
- **Printing**: Create a printable PDF of cards on A4 format suitable for easy cut out for play testing purposes.

![Kindred Paths](./kindred-paths.png)

## V1 prerequisites
Make sure you have the following tools installed on your system:
- **Git** — should be available by default, otherwise recommended to install from [git-scm](https://git-scm.com/downloads).
- **Node.js and npm** — Recommended to install from [nvm](https://github.com/nvm-sh/nvm) to install: `nvm install --lts` and `nvm use --lts`.
- **Docker** — Recommend to install [Docker Desktop](https://docs.docker.com/desktop/).
- Make sure no other applications are running on port `4100`, `4101`, or `4102`.

> Note: If you want to use AI suggestions, you will also need an API key for [Anthropic](https://www.anthropic.com/) and/or [Leonardo AI](https://leonardo.ai/). These require a paid subscription.

## Getting started with V1
You can start the server and client in development mode. Run these commands in your terminal in the **root directory** of the repository:

```bash
# (optional) Set the environment variables if you want to use AI suggestions
export ANTHROPIC_API_KEY="..."
export LEONARDO_API_KEY="..."

# Make sure you have Docker running...
docker ps

# (optional) Use an existing collection from a repository - If you skip this step, you will start with an empty collection
git clone https://github.com/simonkarman/kindred-paths-collection.git collection

# Install and start the application (port 4100)
npm install
npm run dev:v1
```

You can now open the application in your browser on https://localhost:4100.

> The server is available on `http://localhost:4101` and Card Conjurer is available on `http://localhost:4102`.

## Adding MCP to Claude Desktop
To use the provided MCP server with Claude Desktop, add it to your Claude configuration file. Follow the steps found in the [docs](https://modelcontextprotocol.io/docs/develop/build-server#testing-your-server-with-claude-for-desktop) or follow the steps below:

1. Open `~/Library/Application\ Support/Claude/claude_desktop_config.json`.
2. Add the `kindred-paths` entry to the `mcpServers` section:

    ```json
    {
      "mcpServers": {
        "kindred-paths": {
          "command": "node",
          "args": ["</absolute/path/to/kindred-paths>/mcp/build/index.js"]
        }
      }
    }
    ```

    Replace `/absolute/path/to/kindred-paths` with the actual path where you cloned this repository.

3. Restart Claude Desktop.

   > Note: You have to restart Claude Desktop every time you make changes to the MCP server code.

## Troubleshooting
If you run into issues, here are some common troubleshooting steps:

### Cannot connect to the Docker daemon
You can get this error when trying to run the application and Docker is not running or not properly configured.

> Error: `"Cannot connect to the Docker daemon at unix:///Users/username/.docker/run/docker.sock. Is the docker daemon running?"`

This error indicates that Docker is not running on your system. Make sure you have Docker Desktop running and try again.

### Could not resolve authentication
You can get this error when trying to request card name suggestions or card art setting or other text suggestion from Antropic.

> Error `"Error: Could not resolve authentication method. Expected either apiKey or authToken to be set. Or for one of the "X-Api-Key" or "Authorization" headers to be explicitly omitted"?`

This means that you have not set the environment variables for the Anthropic. Make sure you have set the `ANTHROPIC_API_KEY` environment variable in your terminal before starting the application. You can find [your keys in the Anthropic console](https://console.anthropic.com/settings/keys).

### Authentication hook unauthorized
You can get this error when trying to request art suggestions from Leonardo AI.

> Error: `"SDKError: Unexpected API response status or content-type: Status 401 Content-Type application/json; charset=utf-8 Body
{"error":"Authentication hook unauthorized this request","path":"$","code":"access-denied"}"`

This means that you have not set the environment variables for the Leonardo AI. Make sure you have set the `LEONARDO_API_KEY` environment variable in your terminal before starting the application. You can find [your keys in the Leonardo AI console](https://app.leonardo.ai/api-access).
