const rateLimit = require('express-rate-limit');

// Partages par heure et par IP : 10 pour un navigateur.
// Le serveur MCP (mcp.flashmap.app) partage pour tous ses utilisateurs à la fois, donc
// toutes ses requêtes arrivent avec la même IP, la sienne : avec la limite habituelle, un
// seul utilisateur épuiserait le quota de tous les autres. Les IP listées dans
// MCP_SHARE_IPS (séparées par des virgules) ont donc droit à MCP_SHARE_MAX partages.
// Sans cette variable, rien ne change : une installation qui n'héberge pas de serveur MCP
// garde la limite de 10 pour tout le monde.
const SHARE_MAX = 10;
const MCP_SHARE_IPS = (process.env.MCP_SHARE_IPS || '')
  .split(',')
  .map(ip => ip.trim())
  .filter(Boolean);
const MCP_SHARE_MAX = Number(process.env.MCP_SHARE_MAX) || 300;

const shareLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 heure
  max: (req) => (MCP_SHARE_IPS.includes(req.ip) ? MCP_SHARE_MAX : SHARE_MAX),
  message: {
    error: 'Trop de partages effectués. Veuillez réessayer dans une heure.',
    retryAfter: 3600
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Rate limiter pour la récupération de leçons
const retrieveLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 30, // Maximum 30 récupérations par 15 minutes par IP
  message: {
    error: 'Trop de récupérations effectuées. Veuillez réessayer dans 15 minutes.',
    retryAfter: 900
  },
  standardHeaders: true,
  legacyHeaders: false,
});

module.exports = {
  shareLimiter,
  retrieveLimiter
};
