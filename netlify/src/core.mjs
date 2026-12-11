// Cœur de la fonction Netlify : empaqueté avec toutes ses dépendances par « npm run build:netlify »
// vers netlify/functions/api/core.mjs (non versionné). Le point d'entrée est netlify/functions/api/api.mjs.
// Dromail sur Netlify : toutes les routes dynamiques (/api, /go, /og, /l) passent par cette fonction.
// Les lettres sont stockées dans Netlify Blobs (gratuit, rien à configurer), en lecture « forte »
// pour que chaque visiteur voie toujours les dernières lettres.
import { getStore } from '@netlify/blobs';
import serverless from 'serverless-http';
import dromail from '../../dromail.js';
const { app, useBlobStore } = dromail;

const run = serverless(app, { binary: ['image/png'] });
let ready = false;

export async function handle(req, context) {
  if (!ready) { useBlobStore(getStore('dromail')); ready = true; }
  const url = new URL(req.url);
  const headers = Object.fromEntries(req.headers);
  // Pays et IP fournis par Netlify (on écrase toute valeur envoyée par le navigateur)
  delete headers['x-test-country'];
  headers.host = url.host;
  headers['x-forwarded-proto'] = url.protocol.replace(':', '');
  headers['x-country'] = context?.geo?.country?.code || '';
  headers['x-nf-client-connection-ip'] = context?.ip || headers['x-nf-client-connection-ip'] || '';
  const raw = ['GET', 'HEAD'].includes(req.method) ? null : Buffer.from(await req.arrayBuffer());
  const event = {
    httpMethod: req.method, path: url.pathname, headers,
    queryStringParameters: Object.fromEntries(url.searchParams),
    multiValueQueryStringParameters: [...url.searchParams.keys()].reduce((o, k) => (o[k] = url.searchParams.getAll(k), o), {}),
    body: raw ? raw.toString('base64') : null, isBase64Encoded: !!raw,
  };
  const r = await run(event, {});
  const out = new Headers();
  for (const [k, v] of Object.entries(r.headers || {})) out.set(k, String(v));
  for (const [k, vs] of Object.entries(r.multiValueHeaders || {})) for (const v of vs) out.append(k, String(v));
  const body = r.body == null || r.statusCode === 204 || r.statusCode === 304 ? null : Buffer.from(r.body, r.isBase64Encoded ? 'base64' : 'utf8');
  return new Response(body, { status: r.statusCode, headers: out });
}
