// Vercel serverless entrypoint.
// Vercel's Node runtime treats the exported Express app as the request handler.
// All routes are funnelled here via the rewrite rule in vercel.json.
module.exports = require('../server.js');
