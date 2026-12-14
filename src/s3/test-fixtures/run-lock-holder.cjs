const { acquirePushRunLock } = require('../run-lock.ts');

// IPC barrier makes competing test children attempt the same lock together.
process.once('message', async () => {
  try {
    const release = await acquirePushRunLock(process.argv[2]);
    if (release) process.once('disconnect', release);
    process.send(release ? 'acquired' : 'busy', () => {
      if (!release) process.disconnect();
    });
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
    process.disconnect();
  }
});
process.send('ready');