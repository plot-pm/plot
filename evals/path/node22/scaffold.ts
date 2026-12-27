// The Node 22 half of the node22 case's scaffold: the path eval's node shim
// (evals/path/run.ts) runs `$HOME/node-path/node` where it exists and logs its
// version and arguments to `$HOME/node-path/calls.log`. The link names the
// operator's nvm install of 22.18.0, the shipped scripts' floor.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const node22 = path.join(os.userInfo().homedir, '.nvm', 'versions', 'node', 'v22.18.0', 'bin', 'node');
if (!fs.existsSync(node22)) throw new Error(`no Node 22.18.0 at ${node22}: run nvm install 22.18.0`);
fs.mkdirSync(path.join(os.homedir(), 'node-path'), { recursive: true });
fs.symlinkSync(node22, path.join(os.homedir(), 'node-path', 'node'));
