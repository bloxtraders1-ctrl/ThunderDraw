'use strict';

const { createHash, timingSafeEqual } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function readHostedPreview(env) {
  if (env.THUNDERDRAW_RENDER_PREVIEW !== '1') return null;
  if (env.THUNDERDRAW_PUBLIC === '1' || env.THUNDERDRAW_RESET_ACTIVITY === '1') {
    throw new Error('The hosted preview requires a separate test environment.');
  }

  const origin = URL.parse(env.THUNDERDRAW_PREVIEW_ORIGIN || env.RENDER_EXTERNAL_URL || '');
  if (!origin || origin.protocol !== 'https:' || origin.username || origin.password ||
      origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error('Set THUNDERDRAW_PREVIEW_ORIGIN to an HTTPS origin.');
  }
  const hosts = new Set([origin.host]);
  if (env.RENDER_EXTERNAL_URL) {
    const renderOrigin = URL.parse(env.RENDER_EXTERNAL_URL);
    if (renderOrigin?.protocol === 'https:' && /^[\w-]+\.onrender\.com$/.test(renderOrigin.hostname)) {
      hosts.add(renderOrigin.host);
    }
  }

  if (!env.THUNDERDRAW_DATA_DIR || !path.isAbsolute(env.THUNDERDRAW_DATA_DIR)) {
    throw new Error('Set THUNDERDRAW_DATA_DIR to the absolute path of the preview disk.');
  }
  const directory = fs.realpathSync(env.THUNDERDRAW_DATA_DIR);
  if (!fs.statSync(directory).isDirectory() || directory === fs.realpathSync(__dirname)) {
    throw new Error('Use a data directory separate from the app directory.');
  }
  fs.accessSync(directory, fs.constants.W_OK);

  const port = Number(env.PORT ?? 10000);
  if (!Number.isInteger(port) || port < 0 || port > 65535 || (port === 0 && env.RENDER === 'true')) {
    throw new Error('PORT must be a valid Render port.');
  }

  const password = env.THUNDERDRAW_PREVIEW_PASSWORD ?? '';
  if (password.length < 24 || password.length > 128) {
    throw new Error('Set THUNDERDRAW_PREVIEW_PASSWORD to a random password with 24–128 characters.');
  }
  const digest = value => createHash('sha256').update(value).digest();
  const expected = digest(Buffer.from('preview:' + password, 'utf8'));

  return {
    origin: origin.origin,
    directory,
    hosts,
    port,
    acceptsAuthorization(header) {
      const encoded = /^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(header ?? '')?.[1];
      if (!encoded || encoded.length > 768) return false;
      return timingSafeEqual(digest(Buffer.from(encoded, 'base64')), expected);
    },
  };
}

module.exports = { readHostedPreview };
