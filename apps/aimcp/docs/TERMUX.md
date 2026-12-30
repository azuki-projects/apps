# Termux setup

Install the client after deploying the Render service:

```bash
pkg update -y
pkg install nodejs-lts curl -y
curl -fsSL https://raw.githubusercontent.com/azuki-projects/apps/main/apps/aimcp/termux/install.sh -o install-aimcp.sh
bash install-aimcp.sh
```

The installer asks for the Render HTTPS URL and the folder to expose. It installs the global `aimcp` command.

Start a session:

```bash
aimcp
```

The command prints an 8-digit code. Give that code to ChatGPT when it asks. Keep the process running while AI accesses files. Press Ctrl+C to disconnect.

The terminal prints every AI request, path, operation, completion, and error.
