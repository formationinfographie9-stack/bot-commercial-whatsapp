const express = require('express');
const path = require('path');
const { obtenirBoutique, demarrerBot, getEtat, setNumeroActif } = require('./bot');

process.on('unhandledRejection', () => {});
process.on('uncaughtException', () => {});

const app = express();
app.use(express.urlencoded({ extended: true, limit: '15mb' }));
app.use(express.json({ limit: '15mb' }));
const PORT = process.env.PORT || 3000;

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

app.get('/boutique/:numero', (req, res) => {
  obtenirBoutique(req.params.numero);
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/api/boutique/:numero', (req, res) => {
  res.json({ estConnecte: getEtat().estConnecte, boutique: obtenirBoutique(req.params.numero) });
});

app.post('/api/boutique/:numero/config', (req, res) => {
  const b = obtenirBoutique(req.params.numero);
  if (req.body.nomBoutique) b.nomBoutique = req.body.nomBoutique;
  if (req.body.logoBase64 !== undefined) b.logoBase64 = req.body.logoBase64;
  if (req.body.numeroVendeur) b.numeroVendeur = req.body.numeroVendeur.replace(/[^0-9]/g, '');
  if (req.body.zoneLivraison) b.zoneLivraison = req.body.zoneLivraison;
  res.json({ ok: true });
});

app.post('/api/boutique/:numero/ajouter', (req, res) => {
  const b = obtenirBoutique(req.params.numero);
  if (req.body.nom && req.body.prix) {
    b.catalogue.push({
      lot: (req.body.lot || 'Général').trim(),
      nom: req.body.nom.trim(),
      prix: req.body.prix.trim(),
      stock: parseInt(req.body.stock, 10) >= 0 ? parseInt(req.body.stock, 10) : 1,
      imageBase64: req.body.imageBase64 || "",
      lien: (req.body.lien || '').trim()
    });
  }
  res.json({ ok: true });
});

app.post('/api/boutique/:numero/stock', (req, res) => {
  const b = obtenirBoutique(req.params.numero);
  const idx = parseInt(req.body.index, 10);
  const qte = parseInt(req.body.stock, 10);
  if (!isNaN(idx) && b.catalogue[idx] && !isNaN(qte)) b.catalogue[idx].stock = Math.max(0, qte);
  res.json({ ok: true });
});

app.post('/api/boutique/:numero/supprimer', (req, res) => {
  const b = obtenirBoutique(req.params.numero);
  const idx = parseInt(req.body.index, 10);
  if (!isNaN(idx) && b.catalogue[idx]) b.catalogue.splice(idx, 1);
  res.json({ ok: true });
});

app.post('/api/boutique/:numero/commande', (req, res) => {
  const b = obtenirBoutique(req.params.numero);
  const cmd = b.commandes.find(c => c.id === req.body.id);
  if (cmd) {
    if (req.body.action === 'LIVRE') cmd.statut = 'LIVRE';
    if (req.body.action === 'ANNULE' && cmd.statut === 'EN_ATTENTE') {
      cmd.statut = 'ANNULE';
      if (b.catalogue[cmd.indexGlobal]) b.catalogue[cmd.indexGlobal].stock += 1;
    }
  }
  res.json({ ok: true });
});

app.get('/code', async (req, res) => {
  const numero = (req.query.numero || '').replace(/[^0-9]/g, '');
  const { sockGlobal } = getEtat();
  if (!numero) return res.json({ erreur: 'Numéro manquant' });
  if (!sockGlobal) return res.json({ erreur: 'Bot en cours de démarrage, réessayez dans 5s.' });
  try {
    setNumeroActif(numero);
    obtenirBoutique(numero);
    const code = await sockGlobal.requestPairingCode(numero);
    res.json({ code });
  } catch (err) {
    res.json({ erreur: err.message });
  }
});

app.listen(PORT, () => {
  console.log('Serveur actif sur le port ' + PORT);
  demarrerBot();
});
