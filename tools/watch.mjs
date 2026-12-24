import chokidar from 'chokidar';
import { spawn } from 'node:child_process';

let building = false;
let pending = false;

function build() {
  if (building) {
    pending = true;
    return;
  }

  building = true;
  console.log('\nBuilding website...\n');

  const child = spawn('node', ['src/build.mjs'], {
    stdio: 'inherit',
    shell: process.platform === 'win32'
  });

  child.on('close', (code) => {
    building = false;

    if (code === 0) {
      console.log('\nBuild successful. Website updated.\n');
    } else {
      console.log('\nBuild failed. Check the error above.\n');
    }

    if (pending) {
      pending = false;
      build();
    }
  });
}

console.log('Watching source files for changes...');

const watcher = chokidar.watch(
  ['src', 'assets', 'content'],
  {
    ignoreInitial: true,
    ignored: ['**/node_modules/**', '**/dist/**'],
    awaitWriteFinish: {
      stabilityThreshold: 300,
      pollInterval: 100
    }
  }
);

watcher.on('all', (event, path) => {
  console.log(`${event}: ${path}`);
  build();
});