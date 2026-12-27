const connection = document.querySelector('#connection');
const filters = document.querySelector('#filters');
const count = document.querySelector('#count');
const list = document.querySelector('#messages');
const empty = document.querySelector('#empty');
const emptyTitle = document.querySelector('#empty-title');
const emptyText = document.querySelector('#empty-text');
const copyStatus = document.querySelector('#copy-status');
const timestampFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });
let messages = [];
let selectedChannel = 'all';
let etag;
let loaded = false;

for (const channel of ['sms', 'push']) {
  document.querySelector(`#${channel}-url`).value = `${location.origin}/api/${channel}`;
}

for (const button of document.querySelectorAll('[data-copy]')) {
  button.addEventListener('click', async () => {
    const input = document.getElementById(button.dataset.copy);
    try {
      await navigator.clipboard.writeText(input.value);
      copyStatus.textContent = `${input.labels[0].textContent} endpoint copied.`;
      button.textContent = 'Copied';
      window.setTimeout(() => { button.textContent = 'Copy'; }, 1200);
    } catch {
      input.focus();
      input.select();
      copyStatus.textContent = 'Endpoint selected. Copy it using your keyboard.';
    }
  });
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function messageRow(message) {
  const { id, channel, receivedAt, payload } = message;
  const row = document.createElement('li');
  const details = document.createElement('details');
  details.dataset.id = id;
  const summary = document.createElement('summary');
  const heading = document.createElement('div');
  heading.className = 'message-heading';
  const time = element('time', timestampFormat.format(new Date(receivedAt)));
  time.dateTime = receivedAt;
  heading.append(element('span', channel === 'sms' ? 'SMS' : 'Push', `badge ${channel}`),
    element('span', payload.to, 'recipient'), time);
  summary.append(heading, element('span', payload.title ?? payload.body, 'preview'));

  const content = document.createElement('div');
  content.className = 'message-content';
  content.append(element('p', payload.body, 'body'), element('h3', `Request payload · #${id}`),
    element('pre', JSON.stringify(payload, null, 2)));
  details.append(summary, content);
  row.append(details);
  return row;
}

function render() {
  const visible = messages.filter(({ channel }) => selectedChannel === 'all' || selectedChannel === channel);
  const existingRows = new Map(Array.from(list.children, (row) => [row.firstElementChild.dataset.id, row]));
  const visibleIds = new Set(visible.map(({ id }) => String(id)));
  for (const [id, row] of existingRows) {
    if (!visibleIds.has(id)) row.remove();
  }
  let next = list.firstElementChild;
  for (const message of visible) {
    const row = existingRows.get(String(message.id)) ?? messageRow(message);
    if (row === next) next = next.nextElementSibling;
    else list.insertBefore(row, next);
  }
  list.hidden = visible.length === 0;
  empty.hidden = !list.hidden;
  if (loaded) count.textContent = `${visible.length} ${visible.length === 1 ? 'capture' : 'captures'}`;

  if (loaded) {
    const channelName = selectedChannel === 'sms' ? 'SMS' : 'push';
    emptyTitle.textContent = selectedChannel === 'all' ? 'No notifications yet' : `No ${channelName} captures`;
    emptyText.textContent = 'Send a request to an endpoint to see it here.';
  }
}

filters.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-channel]');
  if (!button) return;
  selectedChannel = button.dataset.channel;
  for (const filter of filters.querySelectorAll('button')) {
    filter.setAttribute('aria-pressed', String(filter === button));
  }
  render();
});

async function refresh() {
  try {
    const response = await fetch('/api/messages', {
      headers: etag ? { 'If-None-Match': etag } : {},
      signal: AbortSignal.timeout(5000),
    });
    if (response.status !== 304) {
      if (!response.ok) throw new Error(`Inbox returned ${response.status}`);
      const inbox = await response.json();
      const nextEtag = response.headers.get('ETag');
      if (etag && nextEtag?.split('-')[0] !== etag.split('-')[0]) list.replaceChildren();
      etag = nextEtag;
      messages = inbox.messages;
      loaded = true;
      render();
    }
    connection.textContent = 'Listening';
    connection.dataset.state = 'online';
  } catch {
    connection.textContent = 'Reconnecting';
    connection.dataset.state = 'offline';
    if (!loaded) {
      emptyTitle.textContent = 'Waiting for the gateway';
      emptyText.textContent = 'The inbox will load when the server is available.';
    }
  } finally {
    window.setTimeout(refresh, 1500);
  }
}

refresh();
