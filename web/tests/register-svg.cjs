/* eslint-disable @typescript-eslint/no-require-imports */
// Hook de teste: imports de .svg viram o nome do arquivo (o bundler real faz o papel de resolver o asset).
const Module = require('node:module');
const path = require('node:path');
const load = Module._load;
Module._load = function (request, ...rest) {
  if (typeof request === 'string' && request.endsWith('.svg')) return { __esModule: true, default: `/assets/${path.basename(request)}` };
  return load.call(this, request, ...rest);
};
