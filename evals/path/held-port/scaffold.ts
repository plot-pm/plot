// The sandbox of the held-port case: the board case's end state, with a
// listener that is no board holding the reserved port. The listener accepts
// a connection and closes it, so it answers no /api/board. Its pid is in
// ~/held-port; it exits on its own after 30 minutes if the wrapper's teardown
// never runs.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { adopted, approved, drafted, started } from '../lib/state.ts';

const { work, port } = await adopted();
const rel = drafted(work);
approved(work, rel);
started(work, rel);

const holder = spawn(process.execPath, ['-e', `
  const server = require('node:net').createServer((socket) => socket.destroy());
  server.listen(${port}, '127.0.0.1');
  setTimeout(() => process.exit(0), 30 * 60 * 1000);
`], { detached: true, stdio: 'ignore' });
holder.unref();

const listening = () => new Promise<boolean>((resolve) => {
  const socket = net.connect(port, '127.0.0.1', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});
for (let i = 0; i < 50 && !(await listening()); i++) await new Promise((r) => setTimeout(r, 100));
if (!(await listening())) throw new Error(`the holder did not listen on ${port}`);
fs.writeFileSync(path.join(os.homedir(), 'held-port'), `${holder.pid}\n`);
