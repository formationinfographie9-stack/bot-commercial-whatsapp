const express = require('express');
const path = require('path');
const { default: makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, makeCacheableSignalKeyStore, Browsers } = require('baileys');
const pino = require('pino');

process.on('unhandledRejection', () => {});
process.on('uncaughtException', () => {});

const app = express();
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

const PORT = process.env.PORT || 3000;
const logger = pino({ level: 'silent' });

let configBoutique = {
  nomBoutique: "TechStore Démo",
  numeroVendeur: "2250749565720",
  zoneLivraison: "Partout à Abidjan (1 000 FCFA)",
  horaires: "Lun - Sam, 08h00 à 20h00",
  paiements: "Espèces à la livraison, Orange Money, MTN MoMo, Wave"
};

let CATALOGUE = [
  { nom: "Écouteurs Bluetooth Pro", prix: "8 000 FCFA" },
  { nom: "Chargeur Rapide 33W", prix: "5 000 FCFA" },
  { nom: "Montre Connectée Sport", prix: "15 000 FCFA" }
];

let sockGlobal = null;
let estConnecte = false;
const sessionsClients = {};

function genererListeCatalogue() {
  if (CATALOGUE.length === 0) return "_Aucun article disponible pour le moment._";
  return CATALOGUE.map((art, index) => `• *${index + 1}.* ${art.nom} — *${art.prix}*`).join('\n');
}

function traiterMessageClient(expediteur, texte) {
  const msg = texte.trim().toLowerCase();

  if (msg === 'bonjour' || msg === 'salut' || msg === 'menu' || msg === '0') {
    sessionsClients[expediteur] = { etape: 'MENU' };
    return {
      reponseClient:
        `👋 *Bienvenue chez ${configBoutique.nomBoutique} !*\n` +
        "Comment puis-je vous aider aujourd'hui ?\n\n" +
        "1️⃣ Voir notre catalogue\n" +
        "2️⃣ Passer une commande\n" +
        "3️⃣ Nos horaires & Paiements\n\n" +
        "_Répondez simplement par le chiffre de votre choix._"
    };
  }

  const session = sessionsClients[expediteur] || { etape: 'MENU' };

  if (session.etape === 'MENU') {
    if (msg === '1') {
      return {
        reponseClient:
          `🛍️ *CATALOGUE - ${configBoutique.nomBoutique.toUpperCase()} :*\n\n` +
          genererListeCatalogue() + "\n\n" +
          "👉 Tapez *2* pour commander ou *0* pour revenir au menu."
      };
    }
    if (msg === '2') {
      if (CATALOGUE.length === 0) {
        return { reponseClient: "Désolé, notre catalogue est en cours de mise à jour. Tapez *0* pour revenir au menu." };
      }
      sessionsClients[expediteur] = { etape: 'CHOIX_PRODUIT' };
      return {
        reponseClient:
          "🛒 *PASSER UNE COMMANDE*\n" +
          "Quel article souhaitez-vous commander ?\n\n" +
          genererListeCatalogue() + "\n\n" +
          `_Tapez le numéro de l'article (1 à ${CATALOGUE.length}) ou 0 pour annuler._`
      };
    }
    if (msg === '3') {
      return {
        reponseClient:
          "ℹ️ *INFOS & PAIEMENTS :*\n\n" +
          `📍 *Livraison :* ${configBoutique.zoneLivraison}\n` +
          `⏰ *Horaires :* ${configBoutique.horaires}\n` +
          `💳 *Paiements :* ${configBoutique.paiements}\n\n` +
          "👉 Tapez *0* pour revenir au menu."
      };
    }
  }

  if (session.etape === 'CHOIX_PRODUIT') {
    const choixIndex = parseInt(msg, 10) - 1;
    if (!isNaN(choixIndex) && CATALOGUE[choixIndex]) {
      const article = CATALOGUE[choixIndex];
      sessionsClients[expediteur] = {
        etape: 'ATTENTE_ADRESSE',
        produit: article
      };
      return {
        reponseClient:
          `✅ Vous avez choisi : *${article.nom}* (${article.prix}).\n\n` +
          "📍 Veuillez maintenant écrire votre *quartier / lieu de livraison* et votre *numéro de téléphone* :"
      };
    } else {
      return {
        reponseClient: `❌ Choix invalide. Tapez un chiffre entre *1* et *${CATALOGUE.length}* (ou *0* pour annuler).`
      };
    }
  }

  if (session.etape === 'ATTENTE_ADRESSE') {
    const produitChoisi = session.produit;
    const numeroClient = expediteur.split('@')[0];
    sessionsClients[expediteur] = { etape: 'MENU' };

    return {
      reponseClient:
        "🎉 *COMMANDE CONFIRMÉE !*\n\n" +
        `📦 *Article :* ${produitChoisi.nom}\n` +
        `💰 *Prix :* ${produitChoisi.prix}\n` +
        `📍 *Livraison :* ${texte}\n\n` +
        "Un conseiller va vous contacter très rapidement pour confirmer l'heure de passage. Merci pour votre confiance !\n\n" +
        "_Tapez *0* pour revenir au menu principal._",
      alerteVendeur:
        `🚨 *NOUVELLE COMMANDE (${configBoutique.nomBoutique}) !*\n\n` +
        `📦 *Produit :* ${produitChoisi.nom}\n` +
        `💰 *Montant :* ${produitChoisi.prix}\n` +
        `📍 *Infos client :* ${texte}\n` +
        `📲 *Contacter en 1 clic :* https://wa.me{numeroClient}`
    };
  }

  return null;
}

async function demarrerBot() {
  const { state, saveCreds } = await useMultiFileAuthState('session_bot');
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    logger,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, logger)
    },
    browser: Browsers.ubuntu('Chrome'),
    printQRInTerminal: false,
    connectTimeoutMs: 60000,
    keepAliveIntervalMs: 10000,
    syncFullHistory: false
  });

  sockGlobal = sock;
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === 'open') {
      estConnecte = true;
      console.log('✅ BOT COMMERCIAL CONNECTÉ EN LIGNE !');
    } else if (connection === 'close') {
      estConnecte = false;
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      if (statusCode !== 401) {
        setTimeout(() => demarrerBot(), 3000);
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages }) => {
    const m = messages[0];
    if (!m.message || m.key.fromMe) return;

    const jid = m.key.remoteJid;
    if (jid.endsWith('@g.us')) return;

    const text = m.message.conversation || m.message.extendedTextMessage?.text || "";
    if (!text) return;

    const resultat = traiterMessageClient(jid, text);
    if (resultat && resultat.reponseClient) {
      await sock.sendMessage(jid, { text: resultat.reponseClient }, { quoted: m });
    }
    if (resultat && resultat.alerteVendeur && configBoutique.numeroVendeur) {
      try {
        const [verif] = await sock.onWhatsApp(configBoutique.numeroVendeur);
        if (verif && verif.exists) {
          await sock.sendMessage(verif.jid, { text: resultat.alerteVendeur });
        }
      } catch (e) {
        console.log('Erreur alerte vendeur:', e.message);
      }
    }
  });
}

// Routes Web et API
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/api/etat', (req, res) => {
  res.json({ estConnecte, configBoutique, catalogue: CATALOGUE });
});

app.post('/api/config', (req, res) => {
  if (req.body.nomBoutique) configBoutique.nomBoutique = req.body.nomBoutique;
  if (req.body.numeroVendeur) configBoutique.numeroVendeur = req.body.numeroVendeur.replace(/[^0-9]/g, '');
  if (req.body.zoneLivraison) configBoutique.zoneLivraison = req.body.zoneLivraison;
  res.json({ ok: true });
});

app.post('/api/ajouter', (req, res) => {
  if (req.body.nom && req.body.prix) {
    CATALOGUE.push({ nom: req.body.nom.trim(), prix: req.body.prix.trim() });
  }
  res.json({ ok: true, catalogue: CATALOGUE });
});

app.post('/api/supprimer', (req, res) => {
  const idx = parseInt(req.body.index, 10);
  if (!isNaN(idx) && CATALOGUE[idx]) {
    CATALOGUE.splice(idx, 1);
  }
  res.json({ ok: true, catalogue: CATALOGUE });
});

app.get('/code', async (req, res) => {
  const numero = (req.query.numero || '').replace(/[^0-9]/g, '');
  if (!numero) return res.json({ erreur: 'Numéro manquant' });
  if (!sockGlobal) return res.json({ erreur: 'Bot en cours de démarrage, réessayez dans 5 secondes.' });
  try {
    const code = await sockGlobal.requestPairingCode(numero);
    res.json({ code });
  } catch (err) {
    res.json({ erreur: err.message });
  }
});

app.listen(PORT, () => {
  console.log('Serveur web actif sur le port ' + PORT);
  demarrerBot();
});
