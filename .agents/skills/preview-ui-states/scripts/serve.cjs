const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(process.argv[2]);
fs.accessSync(path.join(root, 'states.js'));
const types = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  png: 'image/png',
};
const server = http.createServer((req, res) => {
  const route = req.url === '/' ? '/index.html' : req.url;
  if (
    !['GET', 'HEAD'].includes(req.method) ||
    !/^\/(?:index\.html|gallery\.js|states\.js|shots\/[a-z0-9-]+\.png)$/.test(route)
  ) {
    res.writeHead(404).end();
    return;
  }
  fs.readFile(path.join(root, route), (err, data) => {
    if (err) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': types[route.split('.').pop()],
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; img-src 'self' data:; frame-ancestors 'none'",
    });
    res.end(data);
  });
});
server.listen(Number(process.argv[3] ?? 0), '127.0.0.1', () =>
  console.log('http://127.0.0.1:' + server.address().port + '/'),
);
