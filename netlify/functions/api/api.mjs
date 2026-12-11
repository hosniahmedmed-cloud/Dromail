// Point d'entrée Netlify de Dromail. Le code est dans core.mjs, fabriqué au déploiement (npm run build:netlify).
import { handle } from './core.mjs';

export default handle;

export const config = { path: ['/api/*', '/go/*', '/og/*', '/l/*'] };
