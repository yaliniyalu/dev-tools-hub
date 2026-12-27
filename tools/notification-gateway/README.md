# Fake Notification Gateway

Use the gateway as a local HTTP destination for apps that send SMS or push notifications. It captures requests for inspection and simulates acceptance without delivering them to devices or providers.

From the workspace root, run `pnpm notifications:fake` or start **Fake Notification Gateway** from Dev Terminal Hub. You can also run `node tools/notification-gateway/server.mjs` directly. Open <http://127.0.0.1:3006> to see captures, filter by channel, and expand a message to inspect its JSON payload. The browser inbox refreshes automatically.

The server listens on `127.0.0.1`. Use `--port 3010` to select another port. It keeps the latest 100 captures in memory and resets on restart.

## Send requests

Set `Content-Type: application/json` and send a JSON object to either endpoint. All listed fields are required non-empty strings. Additional fields are stored with the payload. The request limit is 16 KiB.

| Method and path | Fields |
| --- | --- |
| `POST /api/sms` | `to`, `body` |
| `POST /api/push` | `to`, `title`, `body` |

```js
const base = 'http://127.0.0.1:3006';

await fetch(`${base}/api/sms`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ to: '+1555010100', body: 'Your test code is 123456' }),
});

await fetch(`${base}/api/push`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    to: 'test-device',
    title: 'Build complete',
    body: 'Your preview is ready',
    data: { buildId: 'local-42' },
  }),
});
```

Accepted requests return `202 Accepted` with a capture ID, for example `{"id":1,"status":"captured"}`. Invalid requests return a JSON `error` with the relevant HTTP status. Send requests from your application server or a local HTTP client.
