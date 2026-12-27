// probe: confirms Vercel still builds new commits on this repo.
module.exports = async function handler(req, res) { res.status(200).json({ ok: true, probe: true }); };
