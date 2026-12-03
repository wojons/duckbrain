// Capture the actual kernel-assigned port when the CLI binds to port 0.
const net = require('node:net');
const fs = require('node:fs');
const original = net.Server.prototype.listen;
net.Server.prototype.listen = function (...args) {
  if (args[0] === 0) this.once('listening', () => {
    const address = this.address();
    if (address && typeof address === 'object') fs.writeFileSync(process.env.DOCS_EXAMPLES_PORT_FILE, String(address.port));
  });
  return original.apply(this, args);
};
