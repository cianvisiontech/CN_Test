import http from 'node:http';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || 'dist');

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4'
};

const server = http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(
      new URL(req.url, 'http://localhost').pathname
    );

    const filePath = path.resolve(root, `.${pathname}`);

    if (
      filePath !== root &&
      !filePath.startsWith(root + path.sep)
    ) {
      res.writeHead(403).end('Forbidden');
      return;
    }

    let file = filePath;

    const info = await fs.stat(file).catch(() => null);
    const page = pathname.endsWith('/') ? null : await fs.stat(`${file}.html`).catch(() => null);

    // Clean addresses: /services shows services.html, as .htaccess does on the live server.
    if (page && !info?.isFile()) {
      file = `${file}.html`;
    } else if (info?.isDirectory()) {
      file = path.join(file, 'index.html');
    }

    const stat = await fs.stat(file);
    const size = stat.size;
    const contentType =
      mime[path.extname(file).toLowerCase()] ||
      'application/octet-stream';

    const headers = {
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Last-Modified': stat.mtime.toUTCString()
    };

    const range = req.headers.range;

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);

      if (!match || (!match[1] && !match[2])) {
        res.writeHead(416, {
          ...headers,
          'Content-Range': `bytes */${size}`
        }).end();
        return;
      }

      let start;
      let end;

      if (match[1] === '') {
        const suffixLength = Number(match[2]);
        start = Math.max(0, size - suffixLength);
        end = size - 1;
      } else {
        start = Number(match[1]);
        end = match[2] === ''
          ? size - 1
          : Math.min(Number(match[2]), size - 1);
      }

      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start < 0 ||
        start >= size ||
        end < start
      ) {
        res.writeHead(416, {
          ...headers,
          'Content-Range': `bytes */${size}`
        }).end();
        return;
      }

      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
      headers['Content-Length'] = end - start + 1;

      res.writeHead(206, headers);

      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      createReadStream(file, { start, end }).pipe(res);
      return;
    }

    headers['Content-Length'] = size;

    res.writeHead(200, headers);

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    createReadStream(file).pipe(res);

  } catch (error) {
    if (error.code === 'ENOENT') {
      res.writeHead(404, {
        'Content-Type': 'text/plain; charset=utf-8'
      }).end('Not found');
      return;
    }

    console.error(error);

    if (!res.headersSent) {
      res.writeHead(500).end('Server error');
    } else {
      res.destroy(error);
    }
  }
});

const port = Number(process.env.PORT || process.argv[3] || 4175);

server.listen(port, '127.0.0.1', () => {
  console.log(
    `Preview: http://127.0.0.1:${port}/ (serving ${root})`
  );
});
