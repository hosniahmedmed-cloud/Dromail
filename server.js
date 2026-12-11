// Dromail — lancement en serveur classique (local, Render…). Le cœur du site est dans dromail.js.
const fs = require('fs');
const { app, loadFile, loadSponsors, SPONSORS_FILE } = require('./dromail');

loadFile();
fs.watchFile(SPONSORS_FILE, { interval: 5000 }, loadSponsors); // sponsors modifiables sans redémarrer

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Dromail : http://localhost:${PORT}`));
